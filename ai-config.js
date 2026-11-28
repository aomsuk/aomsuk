// ===== ตั้งค่า AI ของแชทบอท (Gemini ผ่าน Firebase AI Logic) =====
// วาง reCAPTCHA "Site key" ที่ได้จากขั้นตอน App Check ไว้ระหว่างเครื่องหมาย ' '
// ถ้ายังไม่ได้ใส่ (ว่างไว้) แชทบอทจะใช้ระบบตอบอัตโนมัติแบบเดิม
window.AOMSUK_AI = {
  enabled: true,                      // false = ปิด AI ชั่วคราว
  recaptchaSiteKey: '',               // <-- วาง Site key ตรงนี้
  recaptchaType: 'v3',                // 'v3' (reCAPTCHA v3) หรือ 'enterprise'
  model: 'gemini-3.5-flash-lite'      // รุ่น Gemini ที่ใช้ได้ฟรี (ไม่ต้องผูกบัตร)
};
