// ===== ตั้งค่า AI ของแชทบอท (Gemini ผ่าน Firebase AI Logic) =====
// วาง reCAPTCHA "Site key" ที่ได้จากขั้นตอน App Check ไว้ระหว่างเครื่องหมาย ' '
// ถ้ายังไม่ได้ใส่ (ว่างไว้) แชทบอทจะใช้ระบบตอบอัตโนมัติแบบเดิม
window.AOMSUK_AI = {
  enabled: true,                      // false = ปิด AI ชั่วคราว
  recaptchaSiteKey: '6LdgqjYuAAAAAM33YJHeDd-f27Car6q6ZHa6QVK5',  // Key ID จาก Fraud Defense
  recaptchaType: 'enterprise',        // 'enterprise' = Fraud Defense (แนะนำ) หรือ 'v3'
  model: 'gemini-3.5-flash-lite'      // รุ่น Gemini ที่ใช้ได้ฟรี (ไม่ต้องผูกบัตร)
};
