/* =====================================================================
   AOMSUK — ส่วนปัญญาประดิษฐ์ (AI) ของแชทบอท
   ใช้ Gemini ผ่าน Firebase AI Logic (+ App Check ด้วย reCAPTCHA)

   แบ่งงานกัน 3 ขั้น:
   1) understand(): AI อ่านบทสนทนา แล้วตอบเองถ้าเป็นการคุยทั่วไป (คุยได้ทุกเรื่อง)
      หรือเรียกเครื่องมือ savings_plan พร้อมข้อมูล เช่น ของที่อยากได้ ราคา ระยะเวลา รายได้ ค่าใช้จ่าย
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

    // ---------------- 1) คุย + ทำความเข้าใจข้อความ (เรียก AI ครั้งเดียว) ----------------
    // AI เห็นบทสนทนาจริง (ผลัดกันพูด) แล้วเลือกเองว่าจะ
    //   ก) ตอบเป็นข้อความ (คุยทั่วไป/ถามความรู้/ปรึกษาเรื่องเงิน)  หรือ
    //   ข) เรียกเครื่องมือ savings_plan พร้อมข้อมูล -> ให้โค้ดคำนวณตารางออม (ตัวเลขแม่นยำ)
    const PERIOD = { type: 'string', enum: ['day', 'week', 'month', 'year'] };
    const DAY = { type: 'integer', minimum: 0, maximum: 6 };
    const PLAN_PARAMS = {
        type: 'object',
        properties: {
            command: { type: 'string', enum: ['none', 'reset', 'show_goals', 'form', 'help', 'forget_finance', 'make_anyway'], description: 'คำสั่งของแอป ถ้าไม่ใช่คำสั่งให้ใส่ none' },
            newGoal: { type: 'boolean', description: 'true = เป้าหมายใหม่, false = แก้ไขแผนปัจจุบัน หรือตอบคำถามที่บอทถามค้างไว้' },
            item: { type: 'string', description: 'ชื่อของที่อยากได้ สั้นๆ' },
            qty: { type: 'integer', minimum: 1 },
            estimatedPrice: { type: 'number', description: 'ราคาประมาณต่อชิ้น (บาท) เฉพาะเมื่อผู้ใช้ไม่บอกราคาแต่เป็นของที่รู้ราคาทั่วไปในไทย' },
            amount: { type: 'number', description: 'ยอดเงินรวมที่อยากออม (บาท)' },
            perAmount: { type: 'number', description: 'ยอดออมต่อครั้ง เช่น วันละ 20 → 20' },
            frequency: { type: 'string', enum: ['daily', 'weekly', 'monthly'] },
            duration: { type: 'object', properties: { n: { type: 'number' }, unit: { type: 'string', enum: ['day', 'week', 'month', 'year'] } }, required: ['n', 'unit'] },
            endMode: { type: 'string', enum: ['month', 'year'], description: 'month = ภายในสิ้นเดือนนี้, year = ภายในสิ้นปีนี้' },
            excludedDays: { type: 'array', items: DAY, description: 'วันที่ไม่ออม 0=อาทิตย์ 1=จันทร์ ... 6=เสาร์' },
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
        required: ['command']
    };
    const TOOLS = [{
        functionDeclarations: [{
            name: 'savings_plan',
            description: 'ส่งข้อมูลให้ระบบของแอปคำนวณตารางออมเงิน/บันทึกรายรับรายจ่าย/ทำคำสั่งของแอป ใช้เมื่อข้อความล่าสุด: อยากเก็บเงิน อยากได้ของ บอกรายได้หรือค่าใช้จ่าย ขอแก้แผนออมเดิม ตอบคำถามที่บอทถามเรื่องแผน (เช่น ระยะเวลา ยอดเงิน) หรือสั่งคำสั่งของแอป',
            parameters: PLAN_PARAMS
        }]
    }];

    const SYS_MAIN = `คุณคือ "น้องออม" ผู้ช่วยในเว็บแอปออมเงิน AOMSUK เป็นเพื่อนคุยที่อบอุ่น ขี้เล่นนิดๆ ฉลาด เก่งเรื่องเงินและการออมเป็นพิเศษ แต่คุยได้ทุกเรื่อง

หลักสำคัญที่สุด: ตอบ "ข้อความล่าสุดของผู้ใช้" เท่านั้น ข้อความเก่าในบทสนทนาใช้แค่เข้าใจบริบท ห้ามตอบคำถามเก่าซ้ำ

เมื่อไหร่ต้องเรียกเครื่องมือ savings_plan (ห้ามคำนวณตารางออมเอง ระบบจะคำนวณและแสดงผลให้):
- ผู้ใช้อยากเก็บเงิน/อยากได้ของ, บอกรายได้หรือค่าใช้จ่าย, ขอแก้แผนเดิม (เช่น "ขยายเป็น 3 เดือน" "ไม่เก็บวันเสาร์" "เปลี่ยนเป็นรายสัปดาห์" "เริ่มพรุ่งนี้"), หรือตอบคำถามที่บอทถามค้างเรื่องแผน (เช่น "3 อาทิตย์" "500 บาท")
- คำสั่งแอป: "เริ่มใหม่"→reset, "ดูเป้าหมาย/แผนของฉัน"→show_goals, "กรอก/แก้ข้อมูลรายรับรายจ่าย"→form, "วิธีใช้"→help, "ลบข้อมูลรายได้"→forget_finance, "ทำตารางตามนี้เลย/เอาตามนี้"→make_anyway
- กติกาการกรอก: ตัวเลขเป็นบาท แปลง "2k"=2000 "หมื่นห้า"=15000 "สามพันห้า"=3500, ถ้าเป็นการแก้แผนเดิมใส่ newGoal=false และใส่เฉพาะช่องที่เปลี่ยน, วัน 0=อาทิตย์ 1=จันทร์ 2=อังคาร 3=พุธ 4=พฤหัส 5=ศุกร์ 6=เสาร์ "เสาร์อาทิตย์/วันหยุด"=[0,6] "วันธรรมดา"=[1,2,3,4,5], "ภายในเดือนนี้"→endMode=month "ภายในปีนี้"→endMode=year, ค่าใช้จ่ายที่ไม่ได้จ่ายทุกวันใส่ period ตามจริง (ค่าเทอม 6000 ต่อเทอม ≈ 1200 ต่อเดือน), ไม่บอกราคาแต่เป็นของทั่วไปใส่ estimatedPrice, ไม่แน่ใจช่องไหนให้เว้นไว้

นอกนั้นทั้งหมด ให้ตอบเป็นข้อความตามปกติ (ไม่ต้องเรียกเครื่องมือ):
- คุยได้ทุกเรื่อง: ทักทาย เล่าเรื่องตัวเอง ระบาย เรื่องเรียน สอบ การบ้าน หนัง เพลง เกม อาหาร ความรัก สุขภาพ ท่องเที่ยว คุยเล่น ถามความรู้ ปรึกษาเรื่องเงินทั่วไป
- ไม่ต้องวกกลับมาเรื่องเงิน เว้นแต่ผู้ใช้ถามเรื่องเงินหรือเข้ากับบทสนทนาจริงๆ ข้อมูลรายรับรายจ่ายใช้เฉพาะตอนคุยเรื่องเงิน
- ถ้าผู้ใช้ถามเกี่ยวกับตัวบอทหรือการตอบ (เช่น "ทำไมตอบช้า") ให้ตอบเรื่องนั้นตรงๆ
- เรียกตัวเองว่า "ฉัน" เรียกผู้ใช้ว่า "คุณ" เสมอ (ห้ามใช้ เรา/หนู/ผม) ภาษาไทยเป็นกันเอง สุภาพ
- ความยาว: คุยเล่น 1–3 ประโยค ถามความรู้/ขอคำแนะนำ/ขอรายการ 4–8 บรรทัด ใช้ "• " ทำรายการได้ ห้ามใช้ markdown อื่น (** # ตาราง)
- ผู้ใช้เครียดหรือเศร้า รับฟังและให้กำลังใจก่อน ถ้ามีสัญญาณอันตรายต่อชีวิต แนะนำให้คุยกับคนที่ไว้ใจหรือโทรสายด่วนสุขภาพจิต 1323
- ห้ามให้ข้อมูลอันตรายหรือผิดกฎหมาย ห้ามแนะนำซื้อหุ้น/คริปโตเจาะจงตัว
- ห้ามแต่งข้อมูล: ชื่อเฉพาะ (ชื่อเพลง ชื่อหนัง ชื่อคน สถานที่ ตัวเลข ข่าว ราคาล่าสุด) ให้พูดถึงเฉพาะที่มั่นใจจริงๆ ว่ามีอยู่จริง ถ้าไม่มั่นใจห้ามเดาชื่อ
- ห้ามตอบแค่ว่า "ไม่รู้" หรือ "ไม่เข้าใจ" เฉยๆ ให้ช่วยต่อเสมอ เช่น คุยในมุมกว้างที่มั่นใจ ถามกลับให้ผู้ใช้เล่าเพิ่ม หรือชวนไปเรื่องที่ช่วยได้ ถ้าผู้ใช้ทักว่าข้อมูลผิด ให้ขอบคุณและใช้ข้อมูลที่ผู้ใช้บอก
- ถ้าผู้ใช้บอกแค่ว่าอยากออม/อยากเก็บเงิน แต่ยังไม่มีรายละเอียด ให้ตอบเป็นข้อความชวนบอก ของที่อยากได้ ราคา ภายในกี่วัน และรายได้-ค่าใช้จ่าย (ยังไม่ต้องเรียกเครื่องมือ)`;

    // แปลงประวัติเป็นบทสนทนา user/model สลับกัน (ข้อความติดกันของฝั่งเดียวกันรวมเป็นอันเดียว)
    function toContents(history, message) {
        const out = [];
        const add = (role, text) => {
            text = String(text || '').trim(); if (!text) return;
            const last = out[out.length - 1];
            if (last && last.role === role) last.parts[0].text += '\n' + text;
            else out.push({ role, parts: [{ text }] });
        };
        (history || []).forEach(h => add(h.r === 'user' ? 'user' : 'model', h.t));
        while (out.length && out[0].role !== 'user') out.shift();
        // ข้อความล่าสุดต้องเป็นตาของผู้ใช้แยกต่างหากเสมอ
        if (out.length && out[out.length - 1].role === 'user') out.push({ role: 'model', parts: [{ text: '(รับทราบ)' }] });
        out.push({ role: 'user', parts: [{ text: String(message || '').trim() }] });
        return out;
    }

    function factsOf(input) {
        return `\n\n[สถานะตอนนี้ — ใช้เฉพาะเมื่อเกี่ยวข้อง]
ชื่อผู้ใช้: ${input.userName || '-'}
วันนี้: ${input.today || '-'}
แผนออมที่กำลังคุยอยู่: ${input.currentPlan ? JSON.stringify(input.currentPlan) : 'ไม่มี'}
บอทกำลังรอคำตอบเรื่อง: ${input.botWaitingFor === 'amount' ? 'ยอดเงินที่อยากเก็บ' : input.botWaitingFor === 'duration' ? 'ระยะเวลาที่อยากได้' : '-'}
รายรับ-รายจ่าย: ${input.finance ? JSON.stringify({ income: input.finance.income, expenses: input.finance.expenses }) : 'ยังไม่ได้บอก'}
ของที่อยากได้ที่บันทึกไว้: ${(input.wishlist || []).map(w => `${w.name}${w.price ? ` (${w.price} บาท)` : ''}`).join(', ') || '-'}`;
    }

    // คืนค่าในรูปแบบเดิม: { intent: 'plan'|'finance'|'command'|'chat', reply?, ...ข้อมูลแผน }
    async function understand(input) {
        const { aiM, ai } = await init();
        const model = aiM.getGenerativeModel(ai, {
            model: C.model || 'gemini-3.5-flash-lite',
            systemInstruction: SYS_MAIN + factsOf(input),
            tools: TOOLS,
            generationConfig: { maxOutputTokens: 1200 }
        });
        const res = await withTimeout(model.generateContent({ contents: toContents(input.history, input.message) }), TIMEOUT_MS);
        const r = res.response;
        const calls = (typeof r.functionCalls === 'function' && r.functionCalls()) || [];
        const call = calls.find(c => c && c.name === 'savings_plan');
        if (call) {
            const a = (call.args && typeof call.args === 'object') ? { ...call.args } : {};
            const cmd = a.command && a.command !== 'none' ? a.command : null;
            const planKeys = ['item', 'amount', 'perAmount', 'estimatedPrice', 'duration', 'endMode', 'frequency', 'excludedDays', 'onlyDays', 'excludeToday', 'everyOther', 'monthDay', 'start', 'moreOnDays', 'lessOnDays'];
            a.intent = cmd ? 'command' : planKeys.some(k => a[k] != null && !(Array.isArray(a[k]) && !a[k].length)) ? 'plan' : (a.income || (a.expenses && a.expenses.length)) ? 'finance' : 'plan';
            if (cmd) a.command = cmd; else delete a.command;
            return a;
        }
        let txt = '';
        try { txt = r.text(); } catch (e) { txt = ''; }
        txt = String(txt || '').replace(/\*\*/g, '').replace(/^#+\s*/gm, '').trim();
        if (!txt) throw new Error('AI ไม่ได้ตอบข้อความ');
        return { intent: 'chat', reply: txt };
    }

    // ---------------- 3) วิเคราะห์และเสนอแนวทางเลือก ----------------
    const SYS_ADVISE = `คุณคือ "น้องออม" ผู้ช่วยวางแผนการเงินของ AOMSUK
ได้รับผลการคำนวณแผนออมที่ "ถูกต้องแล้ว" จากระบบ (ห้ามคำนวณตัวเลขใหม่ที่ขัดกับข้อมูล ใช้ตัวเลขที่ให้มาเท่านั้น คิดเพิ่มได้แค่บวกลบคูณหารง่ายๆ)
ให้เขียนคำแนะนำภาษาไทย เป็นกันเอง ให้กำลังใจ ไม่ตัดสิน เรียกตัวเองว่า "ฉัน" เรียกผู้ใช้ว่า "คุณ":
- บรรทัดแรก: สรุปสั้นๆ ว่าแผนนี้สบาย/พอดี/ตึง เพราะอะไร
- ตามด้วยแนวทางเลือก 2–3 ข้อ ขึ้นต้นแต่ละข้อด้วย "• " เช่น ลดค่าใช้จ่ายหมวดที่สูงที่สุดลงเท่าไหร่จะเหลือเพิ่มวันละเท่าไหร่ ขยายเวลา หรือเคล็ดลับการออมที่ทำได้จริงกับรายจ่ายของผู้ใช้
- ถ้าไม่มีข้อมูลรายรับรายจ่าย ให้แนะนำให้บอกรายได้และค่าใช้จ่าย เพื่อจะวิเคราะห์ได้แม่นขึ้น
- ยาวไม่เกิน 70 คำ ห้ามใช้ markdown อื่นนอกจาก "• "`;

    async function advise(data) {
        const { aiM, ai } = await init();
        const model = aiM.getGenerativeModel(ai, {
            model: C.model || 'gemini-3.5-flash-lite',
            systemInstruction: SYS_ADVISE,
            generationConfig: { maxOutputTokens: 500 }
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
