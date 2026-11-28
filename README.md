# AOMSUK – คู่มือตั้งค่า Firebase

## ไฟล์ในโปรเจกต์

| ไฟล์ | หน้าที่ |
|---|---|
| `index.html` | หน้าเปิดแอป (ล็อกอินแล้ว → ติดตาม, ยังไม่ล็อกอิน → login) |
| `login.html` / `register.html` | เข้าสู่ระบบ / สมัครสมาชิก / ลืมรหัสผ่าน |
| `reset.html` | หน้าตั้งรหัสผ่านใหม่ (เปิดจากลิงก์ในอีเมล) |
| `dashboard.html` | หน้าติดตาม |
| `add-goal.html` | เพิ่มเป้าหมาย |
| `chat.html` | แชทบอทจัดตารางออม |
| `settings.html` | ตั้งค่า (โปรไฟล์ การแจ้งเตือน รหัสผ่าน ลบบัญชี) |
| `app.js` | ระบบกลาง: Firebase Auth + Firestore + กระดิ่งแจ้งเตือน |
| `firebase-config.js` | **ต้องวาง config ของคุณที่นี่** |
| `ai-config.js` | ตั้งค่า AI ของแชทบอท (วาง reCAPTCHA Site key) |
| `ai.js` | ส่วนปัญญาประดิษฐ์: เรียก Gemini อ่านข้อความ + วิเคราะห์แผน |
| `firestore.rules` | กฎความปลอดภัยของฐานข้อมูล |

> ลบไฟล์ `auth.js` เวอร์ชันเก่าทิ้งได้เลย ไม่ได้ใช้แล้ว

---

## ขั้นตอนตั้งค่า (ประมาณ 10 นาที)

### 1. สร้างโปรเจกต์ Firebase
1. เข้า https://console.firebase.google.com แล้วกด **Create a project / เพิ่มโปรเจกต์**
2. ตั้งชื่อ เช่น `aomsuk` → กดถัดไป (ปิด Google Analytics ได้)

### 2. เพิ่มเว็บแอปและคัดลอก config
1. หน้า Project Overview กดไอคอน **`</>` (Web)**
2. ตั้งชื่อแอป เช่น `aomsuk-web` → **Register app** (ไม่ต้องติ๊ก Hosting ตอนนี้ก็ได้)
3. จะเห็นโค้ด `const firebaseConfig = { ... }` ให้คัดลอกค่าข้างในไปวางใน **`firebase-config.js`** แทนค่า `YOUR_...` ทั้งหมด

```js
window.FIREBASE_CONFIG = {
    apiKey: "AIza....",
    authDomain: "aomsuk-xxxx.firebaseapp.com",
    projectId: "aomsuk-xxxx",
    storageBucket: "aomsuk-xxxx.appspot.com",
    messagingSenderId: "1234567890",
    appId: "1:1234567890:web:abcdef"
};
```

### 3. เปิดระบบล็อกอินด้วยอีเมล
1. เมนูซ้าย **Build → Authentication → Get started**
2. แท็บ **Sign-in method** → เลือก **Email/Password** → เปิด **Enable** → Save
3. (แนะนำ) แท็บ **Templates** → กดไอคอนดินสอ → เปลี่ยน **Template language** เป็นภาษาไทย เพื่อให้อีเมลรีเซ็ตรหัสผ่านเป็นภาษาไทย

### 4. สร้างฐานข้อมูล Firestore
1. เมนูซ้าย **Build → Firestore Database → Create database**
2. เลือก Location ใกล้ไทย เช่น **asia-southeast1 (Singapore)** → เลือก **Start in production mode** → Create
3. แท็บ **Rules** → ลบของเดิม แล้ววางเนื้อหาจากไฟล์ **`firestore.rules`** → กด **Publish**

### 5. เปิดเว็บผ่านเซิร์ฟเวอร์ (ห้ามดับเบิลคลิกไฟล์)
Firebase ต้องเปิดผ่าน `http://` หรือ `https://` ไม่ใช่ `file://`

- **ทดสอบในเครื่อง:** ใช้ VS Code ติดตั้งส่วนขยาย **Live Server** → คลิกขวา `index.html` → **Open with Live Server**
- **เผยแพร่ออนไลน์ (ฟรี) ด้วย Firebase Hosting:**
  ```bash
  npm install -g firebase-tools
  firebase login
  firebase init hosting      # เลือกโปรเจกต์, public directory ใส่ .  , ตอบ No กับ single-page app
  firebase deploy
  ```
  จะได้ลิงก์ `https://aomsuk-xxxx.web.app`

---

## โครงสร้างฐานข้อมูล (Firestore)

```
users/{uid}                     ← โปรไฟล์ { name, email, photo, createdAt, settings{}, finance{} }
  ├─ goals/{id}                 ← แผนการออมจากแชทบอท { title, target, frequency, startDate, endDate, schedule[] }
  ├─ wishlist/{id}              ← เป้าหมายสิ่งที่อยากซื้อ { name, price, emoji, image }
  └─ notifications/{id}         ← การแจ้งเตือน { type, title, body, link, read, createdAt }
```

ผู้ใช้แต่ละคนเห็นเฉพาะข้อมูลของตัวเอง (บังคับด้วย `firestore.rules`)

รูปโปรไฟล์และรูปสินค้าจะถูกย่อเป็นรูปเล็ก (ประมาณ 10–100KB) แล้วเก็บใน Firestore โดยตรง จึงไม่ต้องใช้ Firebase Storage (ซึ่งต้องอัปเกรดเป็นแพ็กเกจ Blaze)

## การแจ้งเตือน (กระดิ่งมุมขวาบน)

ระบบสร้างให้อัตโนมัติ และเปิด/ปิดแต่ละประเภทได้ในหน้าตั้งค่า:

| ประเภท | เมื่อไหร่ |
|---|---|
| 🐷 ถึงวันออม | วันนี้มียอดที่ต้องออม (ติ๊กแล้วจะอ่านให้อัตโนมัติ) |
| 😔 พลาดการออม | มีวันที่ยังไม่ได้ออม ย้อนหลัง 3 วัน |
| 🏆 ถึงเป้าหมาย | ออมครบตามแผน |
| 🛍️ ซื้อของได้แล้ว | เงินออมพอซื้อสิ่งที่อยากได้ |
| 📅 / 👋 | สร้างแผนใหม่ / ยินดีต้อนรับสมาชิกใหม่ |

กดกระดิ่งแล้วตัวเลขจะหายทันที (ถือว่าเห็นแล้ว) รายการใหม่จะมีป้าย "ใหม่" ให้เห็นในรอบนั้น

## แชทบอทคิดจากรายรับ-รายจ่าย

พิมพ์เล่าแบบปกติได้ เช่น "เงินเดือน 10,000 กินข้าววันละ 40 เติมเกมเดือนละ 300 อยากซื้อตั๋วหนัง 1 ใบใน 1 อาทิตย์"

1. รายรับต่อวัน = เงินเดือน ÷ 30 (หรือ ÷ 7 ถ้าเป็นรายสัปดาห์)
2. หักค่าใช้จ่ายต่อวัน (ค่ากิน ค่ารถ ค่าหอ ฯลฯ) และค่าเติมเกม → ได้ "เงินที่เหลือออมได้ต่อวัน"
3. ยอดที่ต้องออมต่อวัน = เป้าหมาย ÷ จำนวนวัน
4. ถ้าไม่เกินเงินที่เหลือ → จัดตารางให้เลย, ถ้าเกิน → แนะนำให้ลดค่าเติมเกม (คำนวณให้ว่าต้องลดเท่าไหร่) หรือขยายเวลา

ตารางแบ่งยอดเท่าๆ กันเสมอ เศษไปรวมวันสุดท้าย เช่น 250 บาท ใน 7 วัน = 35, 35, 35, 35, 35, 35, 40
ข้อมูลรายรับ-รายจ่ายถูกจำไว้ในบัญชี (พิมพ์ "ลบข้อมูลรายได้" เพื่อล้าง)

"แจ้งเตือนผ่านเบราว์เซอร์" จะเด้งบนหน้าจอเมื่อเปิดเว็บอยู่ ถ้าต้องการแจ้งเตือนตอนปิดเว็บ ต้องใช้ Firebase Cloud Messaging + Service Worker เพิ่มเติม

## ปัญหาที่พบบ่อย

| อาการ | วิธีแก้ |
|---|---|
| ขึ้น "ยังไม่ได้ตั้งค่า Firebase" | ยังไม่ได้แก้ `firebase-config.js` |
| "ยังไม่ได้เปิดใช้การล็อกอินด้วยอีเมล" | ทำขั้นตอนที่ 3 |
| "ไม่มีสิทธิ์เข้าถึงฐานข้อมูล" | ยังไม่ได้ Publish rules ในขั้นตอนที่ 4 |
| หน้าโหลดไม่ขึ้น / ค้าง | เปิดผ่าน Live Server หรือ Hosting แทน `file://` และตรวจอินเทอร์เน็ต |


---

## ทำให้ลิงก์ "ลืมรหัสผ่าน" ในอีเมลเปิดได้ (ทำครั้งเดียว)

ปกติลิงก์ในอีเมลจะพาไปหน้าของ Firebase ซึ่งบางเครื่องเปิดไม่ได้ ให้เปลี่ยนให้มาเปิดหน้า `reset.html` ของเว็บเราแทน

1. เปิดเว็บของคุณ แล้วคัดลอกลิงก์ เช่น `https://aomsuk.github.io/Webapp/dashboard.html`
2. ลบชื่อไฟล์ท้ายลิงก์ออก แล้วเติม `reset.html` เช่น `https://aomsuk.github.io/Webapp/reset.html`
3. Firebase Console → **Authentication** → แท็บ **Templates** → **Password reset**
4. กดไอคอนดินสอ ✏️ → กดลิงก์ **Customize action URL** (อยู่ล่างสุด)
5. วางลิงก์จากข้อ 2 → **Save**
6. (แนะนำ) ในหน้าเดียวกัน เปลี่ยน **Template language** เป็น **Thai**

ข้อควรรู้: ลิงก์ในอีเมลใช้ได้ภายใน 1 ชั่วโมง และใช้ได้ครั้งเดียว ถ้ากดขอหลายครั้ง ให้ใช้อีเมลฉบับล่าสุด

## แชทบอท AI (Gemini ผ่าน Firebase AI Logic) — ใช้ฟรี

ไฟล์ที่เกี่ยวข้อง: `ai-config.js` (ตั้งค่า), `ai.js` (เรียก AI), `chat.html` (หน้าแชท)

การทำงาน 3 ขั้น
1. **AI อ่านข้อความ** แล้วแปลงเป็นข้อมูล (ของที่อยากได้ ราคา ระยะเวลา รายได้ ค่าใช้จ่าย) — ไม่ต้องพิมพ์ตามรูปแบบ
2. **โค้ดคำนวณตารางออม** ด้วยสูตรเดิม → ตัวเลขถูกต้องเสมอ (ไม่ให้ AI คิดเลขเอง)
3. **AI วิเคราะห์แผนและเสนอแนวทางเลือก** แสดงในกล่อง "AI วิเคราะห์ให้"

ถ้า AI ใช้ไม่ได้ (ยังไม่ตั้งค่า / เน็ตหลุด / เกินโควตาฟรี) แชทบอทจะกลับไปใช้ระบบตอบอัตโนมัติแบบเดิมเอง
ถ้า AI ทำงาน จะเห็นป้าย **AI** ข้างคำว่า AOMSUK ด้านบนหน้าแชท

ตั้งค่า (ทำครั้งเดียว)
1. Firebase Console → AI Services → AI Logic → Get started → เลือก **Gemini Developer API** (ห้ามเลือกตัวที่ต้องผูกบัตร)
2. Google Cloud console (console.cloud.google.com) → เลือกโปรเจกต์ aomsuk-37938 → ค้นหา **Fraud Defense** → Create key → Application type: Web → Domain: `aomsuk.github.io` → Create key → คัดลอก **Key ID**
3. Firebase Console → Security → App Check → Apps → เว็บแอป → **Fraud Defense** → วาง Key ID ในช่อง site key → Save
4. เปิด `ai-config.js` วาง Key ID ใน `recaptchaSiteKey: ''` (recaptchaType ต้องเป็น 'enterprise') แล้วอัปโหลดขึ้น GitHub

ห้ามผูกบัตร/อัปเกรดเป็น Blaze ถ้าอยากใช้ฟรี
