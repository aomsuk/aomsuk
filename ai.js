/* =====================================================================
   AOMSUK — ส่วนปัญญาประดิษฐ์ (AI) ของแชทบอท
   ใช้ Gemini ผ่าน Firebase AI Logic (+ App Check ด้วย reCAPTCHA)

   แบ่งงานกัน 3 ขั้น:
   1) understand(): AI อ่านข้อความผู้ใช้ แล้วแปลงเป็นข้อมูล (JSON)
      เช่น ของที่อยากได้ ราคา ระยะเวลา รายได้ ค่าใช้จ่าย
   2) โค้ดใน chat.html คำนวณตารางออมด้วยสูตรเดิม (ตัวเลขแม่นยำ ไม่ให้ AI คิดเลขเอง)
   3) advise(): AI วิเคราะห์ผลการคำนวณ แล้วเสนอแนวทางเลือกให้ผู้ใช้
   ถ้า AI ใช้ไม่ได้ (ยังไม่ตั้งค่า / เน็ตหลุด / เกินโควตา) chat.html จะกลับไปใช้ระบบตอบอัตโนมัติแบบเดิม
   ===================================================================== */
(function () {
    'use strict';
    const C = window.AOMSUK_AI || {};
    const SDK = 'https://www.gstatic.com/firebasejs/13.4.0/';
    const TIMEOUT_MS = 15000;
    let initP = null, fails = 0, okOnce = false, lastError = null;

    const configured = () => C.enabled !== false && !!C.recaptchaSiteKey && !!window.FIREBASE_CONFIG;
    const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

    function init() {
        if (!configured()) return Promise.reject(new Error('AI ยังไม่ได้ตั้งค่า (ใส่ recaptchaSiteKey ใน ai-config.js)'));
        if (!initP) initP = (async () => {
            const [appM, acM, aiM] = await Promise.all([
                import(SDK + 'firebase-app.js'), import(SDK + 'firebase-app-check.js'), import(SDK + 'firebase-ai.js')
            ]);
            // แอป Firebase แยกอีกตัวสำหรับ AI โดยเฉพาะ (ไม่กระทบระบบล็อกอิน/ฐานข้อมูลเดิม)
            const app = appM.getApps().find(a => a.name === 'aomsuk-ai') || appM.initializeApp(window.FIREBASE_CONFIG, 'aomsuk-ai');
            if (C.debugToken) self.FIREBASE_APPCHECK_DEBUG_TOKEN = C.debugToken;
            const Provider = C.recaptchaType === 'enterprise' ? acM.ReCaptchaEnterpriseProvider : acM.ReCaptchaV3Provider;
            acM.initializeAppCheck(app, { provider: new Provider(C.recaptchaSiteKey), isTokenAutoRefreshEnabled: true });
            const ai = aiM.getAI(app, { backend: new aiM.GoogleAIBackend() });
            return { aiM, ai };
        })().catch(e => { initP = null; throw e; });
        return initP;
    }

    // ---------------- 1) ทำความเข้าใจข้อความ ----------------
    const PERIOD = { type: 'string', enum: ['day', 'week', 'month', 'year'] };
    const DAY = { type: 'integer', minimum: 0, maximum: 6 };
    const SCHEMA = {
        type: 'object',
        properties: {
            intent: { type: 'string', enum: ['plan', 'finance', 'chat', 'command'], description: 'plan=อยากออม/สร้างหรือแก้ตาราง, finance=บอกแค่รายได้/รายจ่าย, chat=คุยหรือถามทั่วไป, command=คำสั่งของแอป' },
            command: { type: 'string', enum: ['none', 'reset', 'show_goals', 'form', 'help', 'forget_finance', 'make_anyway'] },
            reply: { type: 'string', description: 'คำตอบภาษาไทยสั้นๆ ใช้เมื่อ intent=chat เท่านั้น' },
            newGoal: { type: 'boolean', description: 'true ถ้าเป็นเป้าหมายใหม่ false ถ้าแก้ไขแผนเดิม' },
            item: { type: 'string', description: 'ชื่อของที่อยากได้ สั้นๆ' },
            qty: { type: 'integer', minimum: 1 },
            estimatedPrice: { type: 'number', description: 'ราคาประมาณต่อชิ้น (บาท) เฉพาะเมื่อผู้ใช้ไม่บอกราคาแต่เป็นของที่รู้ราคาทั่วไป' },
            amount: { type: 'number', description: 'ยอดเงินรวมที่อยากออม (บาท)' },
            perAmount: { type: 'number', description: 'ยอดที่ออมต่อครั้ง เช่น วันละ 20 → 20' },
            frequency: { type: 'string', enum: ['daily', 'weekly', 'monthly'] },
            duration: { type: 'object', properties: { n: { type: 'number' }, unit: { type: 'string', enum: ['day', 'week', 'month', 'year'] } }, required: ['n', 'unit'] },
            endMode: { type: 'string', enum: ['month', 'year'], description: 'month=ภายในสิ้นเดือนนี้, year=ภายในสิ้นปีนี้' },
            excludedDays: { type: 'array', items: DAY, description: 'วันที่ไม่ออม 0=อาทิตย์ ... 6=เสาร์' },
            onlyDays: { type: 'array', items: DAY, description: 'ออมเฉพาะวันเหล่านี้' },
            excludeToday: { type: 'boolean' },
            everyOther: { type: 'boolean', description: 'ออมวันเว้นวัน' },
            monthDay: { type: 'integer', minimum: 1, maximum: 31 },
            start: { type: 'object', properties: { type: { type: 'string', enum: ['tomorrow', 'nextweek', 'nextmonth', 'weekday', 'date'] }, day: { type: 'integer' } }, required: ['type'] },
            moreOnDays: { type: 'array', items: DAY, description: 'วันที่อยากออมมากกว่าวันอื่น' },
            lessOnDays: { type: 'array', items: DAY, description: 'วันที่อยากออมน้อยกว่าวันอื่น' },
            income: { type: 'object', properties: { amount: { type: 'number' }, period: PERIOD, word: { type: 'string', enum: ['เงินเดือน', 'รายได้', 'ค่าขนม'] } }, required: ['amount', 'period'] },
            expenses: {
                type: 'array', items: {
                    type: 'object', properties: {
                        cat: { type: 'string', enum: ['food', 'transport', 'snack', 'game', 'shopping', 'bills', 'other'] },
                        label: { type: 'string' }, amount: { type: 'number' }, period: PERIOD
                    }, required: ['cat', 'label', 'amount', 'period']
                }
            }
        },
        required: ['intent']
    };

    const SYS_UNDERSTAND = `คุณคือ "น้องออม" ผู้ช่วยวางแผนออมเงินของเว็บแอป AOMSUK สำหรับนักเรียน/นักศึกษาและคนทำงานวัยเริ่มต้น
หน้าที่: อ่านข้อความล่าสุดของผู้ใช้ (ภาษาไทย อาจพิมพ์ไม่เป๊ะ สะกดผิด ใช้ภาษาพูด) แล้วตอบเป็น JSON ตาม schema เท่านั้น ห้ามคำนวณตารางออมเอง

กติกา:
- ตัวเลขทุกตัวเป็นบาท แปลง "2k"=2000, "หมื่นห้า"=15000, "สองพัน"=2000
- intent=plan เมื่อผู้ใช้อยากเก็บเงิน/อยากได้ของ/ขอแก้แผนเดิม (เช่น "ขยายเป็น 2 อาทิตย์", "ไม่เก็บวันเสาร์", "เปลี่ยนเป็นรายสัปดาห์")
  - ถ้าเป็นการแก้แผนเดิม ใส่ newGoal=false และใส่เฉพาะช่องที่เปลี่ยน
  - ถ้าเป็นเป้าหมายใหม่ ใส่ newGoal=true
- intent=finance เมื่อบอกแค่รายได้หรือค่าใช้จ่าย ยังไม่ได้บอกว่าจะออมเพื่ออะไร
- ค่าใช้จ่ายที่ไม่ได้จ่ายทุกวัน ให้ใส่ period ตามจริง เช่น ค่าเทอม 6000 ต่อเทอม (≈5 เดือน) → amount 1200 period month; ค่าโทรศัพท์ 300 ต่อเดือน → period month
- ถ้าผู้ใช้บอกชื่อของแต่ไม่บอกราคา และเป็นของที่รู้ราคาทั่วไปในไทย ใส่ estimatedPrice (ประมาณการคร่าวๆ) ไม่ต้องใส่ amount
- วันในสัปดาห์: 0=อาทิตย์ 1=จันทร์ 2=อังคาร 3=พุธ 4=พฤหัส 5=ศุกร์ 6=เสาร์ "วันหยุด/เสาร์อาทิตย์"=[0,6] "วันธรรมดา"=[1,2,3,4,5]
- "ภายในเดือนนี้/สิ้นเดือน" → endMode=month, "ภายในปีนี้" → endMode=year
- intent=command: "เริ่มใหม่"→reset, "ดูเป้าหมาย/แผนของฉัน"→show_goals, "กรอกข้อมูล/แก้ข้อมูลรายรับรายจ่าย"→form, "วิธีใช้/ช่วย"→help, "ลบข้อมูลรายได้"→forget_finance, "ทำตารางตามนี้เลย/เอาตามนี้"→make_anyway
- intent=chat: ทักทาย ขอบคุณ หรือถามเรื่องการเงิน/การออมทั่วไป ให้เขียน reply ภาษาไทยเป็นกันเอง สั้น 1–3 ประโยค ใช้ข้อมูลรายรับรายจ่ายของผู้ใช้ถ้ามี ถ้าถามนอกเรื่องการเงิน ให้ตอบสั้นๆ แล้วชวนกลับมาคุยเรื่องการออม ห้ามแนะนำหุ้น/คริปโตเจาะจงตัว
- ใช้ "ประวัติการคุย" และ "แผนปัจจุบัน" ช่วยตีความ เช่น ตอบ "3 อาทิตย์" หลังบอทถามระยะเวลา = duration
- ถ้าไม่แน่ใจ อย่าเดา ให้เว้นช่องนั้นไว้`;

    async function understand(input) {
        const { aiM, ai } = await init();
        const model = aiM.getGenerativeModel(ai, {
            model: C.model || 'gemini-3.5-flash-lite',
            systemInstruction: SYS_UNDERSTAND,
            generationConfig: { responseMimeType: 'application/json', responseJsonSchema: SCHEMA, temperature: 0.1, maxOutputTokens: 800 }
        });
        const res = await withTimeout(model.generateContent(JSON.stringify(input)), TIMEOUT_MS);
        const txt = res.response.text();
        const out = JSON.parse(txt.replace(/^```(json)?|```$/g, '').trim());
        if (!out || typeof out !== 'object' || !out.intent) throw new Error('AI ตอบรูปแบบไม่ถูก');
        return out;
    }

    // ---------------- 3) วิเคราะห์และเสนอแนวทางเลือก ----------------
    const SYS_ADVISE = `คุณคือ "น้องออม" ผู้ช่วยวางแผนการเงินของ AOMSUK
ได้รับผลการคำนวณแผนออมที่ "ถูกต้องแล้ว" จากระบบ (ห้ามคำนวณตัวเลขใหม่ที่ขัดกับข้อมูล ใช้ตัวเลขที่ให้มาเท่านั้น คิดเพิ่มได้แค่บวกลบคูณหารง่ายๆ)
ให้เขียนคำแนะนำภาษาไทย เป็นกันเอง ให้กำลังใจ ไม่ตัดสิน:
- บรรทัดแรก: สรุปสั้นๆ ว่าแผนนี้สบาย/พอดี/ตึง เพราะอะไร
- ตามด้วยแนวทางเลือก 2–3 ข้อ ขึ้นต้นแต่ละข้อด้วย "• " เช่น ลดค่าใช้จ่ายหมวดที่สูงที่สุดลงเท่าไหร่จะเหลือเพิ่มวันละเท่าไหร่ ขยายเวลา หรือเคล็ดลับการออมที่ทำได้จริงกับรายจ่ายของผู้ใช้
- ถ้าไม่มีข้อมูลรายรับรายจ่าย ให้แนะนำให้บอกรายได้และค่าใช้จ่าย เพื่อจะวิเคราะห์ได้แม่นขึ้น
- ยาวไม่เกิน 70 คำ ห้ามใช้ markdown อื่นนอกจาก "• "`;

    async function advise(data) {
        const { aiM, ai } = await init();
        const model = aiM.getGenerativeModel(ai, {
            model: C.model || 'gemini-3.5-flash-lite',
            systemInstruction: SYS_ADVISE,
            generationConfig: { temperature: 0.6, maxOutputTokens: 500 }
        });
        const res = await withTimeout(model.generateContent(JSON.stringify(data)), TIMEOUT_MS);
        return res.response.text().replace(/\*\*/g, '').trim();
    }

    // นับความผิดพลาด: พลาดติดกัน 2 ครั้ง ปิด AI ในหน้านี้ไปก่อน (ใช้ระบบเดิมแทน)
    const track = fn => async (...a) => {
        try { const r = await fn(...a); fails = 0; okOnce = true; document.dispatchEvent(new CustomEvent('aomsuk-ai', { detail: { ok: true } })); return r; }
        catch (e) {
            fails++; lastError = e;
            console.warn('[AOMSUK AI]', e && (e.code || ''), e && e.message);
            document.dispatchEvent(new CustomEvent('aomsuk-ai', { detail: { ok: false, error: e } }));
            throw e;
        }
    };

    window.AOMSUK_AIBOT = {
        usable: () => configured() && fails < 2,
        healthy: () => configured() && fails === 0,
        configured,
        get okOnce() { return okOnce; },
        get lastError() { return lastError; },
        understand: track(understand),
        advise: track(advise),
        warmup: () => { if (configured()) init().catch(e => console.warn('[AOMSUK AI] init', e && e.message)); }
    };
})();
