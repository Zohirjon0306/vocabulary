// =====================================================================
//  SOZLAMALAR / SETTINGS
//  1) Firebase konsolidan olingan "firebaseConfig" ni pastga qo'ying.
//     Hozircha null bo'lsa, sayt DEMO rejimda ishlaydi (ma'lumotlar faqat
//     shu brauzerda saqlanadi, email yuborilmaydi).
//  2) adminEmails ichiga o'zingizning emailingizni yozing.
// =====================================================================
window.APP_CONFIG = {
  // Masalan:
  // firebase: {
  //   apiKey: "AIza...",
  //   authDomain: "my-vocab.firebaseapp.com",
  //   projectId: "my-vocab",
  //   storageBucket: "my-vocab.appspot.com",
  //   messagingSenderId: "1234567890",
  //   appId: "1:1234567890:web:abc123"
  // },
  firebase: {
    apiKey: "AIzaSyC1vGXB7APDL7Wmidg0NSfT5CQ3Lq9WgT8",
    authDomain: "vocabulary-f9227.firebaseapp.com",
    projectId: "vocabulary-f9227",
    storageBucket: "vocabulary-f9227.firebasestorage.app",
    messagingSenderId: "235205561422",
    appId: "1:235205561422:web:90f8e9375f79b2c1fb871f"
  },

  // Admin panelni ko'ra oladigan email(lar). Kichik harflarda yozing.
  // Shu emailni firestore.rules faylidagi ro'yxatga ham yozing!
  adminEmails: ["zohirjon0306@gmail.com"],

  // Parol o'rnatish xati qaysi tilda kelsin: "ru", "en" yoki "uz"
  emailLanguage: "ru",

  // Sayt nomi
  title: "English Vocabulary"
};
