# Qöşköpir tumani taʼlim bölimi — Diagnostika tahlil platformasi

**Manzil:** `https://diagnostika.umamatov.uz`  
**Asos:** Xorazm viloyati taʼlim va ilm-fan boşqarmasining 2026-yil 21-dekabrdagi 324-sonli buyruği

## Imkoniyatlari
- 4–11-sinf öquvçilarining boşlanğiç (25-yanvargaça) va yakuniy (20-maygaça) diagnostika natijalarini kiritiş va Excel (.xlsx / .csv) orqali yuklaş;
- Maktablar, sinflar va fanlar kesimida avtomatik tahlil, ösiş/kamayiş dinamikasi;
- Boşlanğiç va yakuniy natijalarni maqsadli körsatkiçlar bilan soliştiriş;
- Tahliliy hisobotni Excelga eksport qiliş va A4 formatda çop etiş.

## GitHub Pages ga joylaş va subdomenni ulaş
1. GitHubʼda yangi repozitoriy oçing (masalan: `diagnostika`).
2. Uşbu papkadagi barça fayllarni (`index.html`, `styles.css`, `app.js`, `CNAME`) repozitoriyga yuklang.
3. Repozitoriy **Settings → Pages → Build and deployment** bölimida `main` branch va `/ (root)` ni tanlang.
4. Domen provayderingiz (DNS) panelida quyidagi yozuvni qöşing:
   - **Turi:** `CNAME`
   - **Nomi (Host):** `diagnostika`
   - **Qiymati (Target):** `<github-username>.github.io`
5. GitHub Pages sozlamasida **Custom domain** maydoniga `diagnostika.umamatov.uz` yozib saqlang va **Enforce HTTPS** ni yoqing.

## Fayllar
- `index.html` — öquvçi testi (`data/questions.json`: id, subject, grade, topic, question, options, source, images)
- `tahlil.html` — maktab/sinf/fan kesimida tahlil

## Töğri javoblar va ball (2026-12)
- `data/questions.json` da töğri javoblar **yöq**: faqat savol matni, variantlar, mavzu va rasm.
- Töğri javoblar Apps Script loyihasidagi alohida `kalitlar.gs` faylida turadi (repo ga qöyilmaydi, `.gitignore` da).
- Testga kirişda server (`apps-script/royxat.gs`, `tur=kirish`) havzadagi 40 ta savoldan 20 tasini tanlab, test kodi beradi. Kod va savollar Google Sheet dagi TESTLAR varağida saqlanadi: qayta kirgan öquvçi öşa savollar va qolgan vaqt bilan davom etadi.
- Test yakunlanganda sayt faqat javoblarni yuboradi; ballni, mavzular kesimini va sust mavzularni server hisoblaydi.
- Test vaqti 40 daqiqa, server javoblarni 45 daqiqagaça qabul qiladi. Har fandan haftada 1 marta. Rad etilgan javoblar qurilmada saqlanadi; masʼul xodim TESTLAR varağidagi «Holat» katagiga `Ruxsat` deb yozsa, ular qabul qilinadi.
- Har sinfning alohida 6 xonali PIN-kodi bor: SINF_PIN varağida (`ornatish` yaratadi). PIN, röyxat va kalitlar repoga qöyilmaydi.
- Baho çegaralari bitta joyda: `config.js` dagi `darajalar`.
- Savollar qöşilsa yoki özgarsa: `kalitlar.gs` qayta yaratiladi, Apps Script ga qöyilib, yangi versiya joylaştiriladi; söng `savollarJadvaliniYangila` funksiyasi Google Sheet dagi savollar bazasini yangilaydi.
