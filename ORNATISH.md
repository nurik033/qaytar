# Qaytar'ni telefonga o'rnatish

## 1. Internetga joylash (bir marta)

Butun `qaytar` papkasini (index.html, i18n.js, stats.js, sale.js, tgbot.js, sw.js, manifest.webmanifest, icons) bepul hostingga yuklang:

- **Netlify Drop** — https://app.netlify.com/drop sahifasiga papkani sudrab tashlang. Sayt o'chib ketmasligi uchun bepul hisob oching.
- yoki **GitHub Pages** — bepul GitHub hisobi kerak.

Natijada `https://...` bilan boshlanadigan manzil olasiz. Telefonga o'rnatish faqat `https` manzildan ishlaydi.

## 2. Telefonga o'rnatish

**Android (Chrome):** manzilni oching → yuqoridagi ⋮ menyu → **"Ilovani o'rnatish"** (yoki "Bosh ekranga qo'shish").

**iPhone (Safari):** manzilni Safari'da oching → pastdagi **Ulashish** tugmasi → **"Bosh ekranga qo'shish"** (Add to Home Screen).

Shundan so'ng bosh ekranda yashil **Q** belgisi paydo bo'ladi. Ilova internetsiz ham ishlaydi.

## 3. Ma'lumotlar

- Ma'lumotlar faqat shu telefonning o'zida saqlanadi, hostingga yuborilmaydi.
- Kompyuterdagi ma'lumotni ko'chirish: kompyuterda **Zaxira → Faylga yuklab olish**, faylni telefonga yuboring, telefonda **Zaxira → Fayldan tiklash**.
- Telefon yo'qolishi mumkin — haftada bir marta zaxira oling.

## Ilovani yangilash

`index.html` ni o'zgartirgandan keyin `sw.js` ichidagi `VERSION` ni oshiring (masalan `qaytar-v2`) va papkani qayta yuklang. Telefon keyingi safar internetga ulanganda yangi versiyani oladi.
