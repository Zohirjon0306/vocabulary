import { createBackend } from './backend.js';

const CFG = window.APP_CONFIG || {};
const ALL = window.ALL;
const ADMINS = (CFG.adminEmails || []).map(e => e.toLowerCase().trim());
const LEVELS = [['b', 'Beginner', "Boshlang'ich", 'Начальный'], ['e', 'Elementary', 'Elementar', 'Элементарный'], ['p', 'Pre-Intermediate', "O'rta darajadan oldingi", 'Ниже среднего']];
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s).toLowerCase().replace(/[’`]/g, "'").replace(/[?!.,]/g, '').replace(/\s+/g, ' ').trim();
const base = s => s.replace(/[?!.]+$/, '').trim();
const fmtDate = ms => ms ? new Date(ms).toLocaleDateString('uz-UZ', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';
const fmtTime = ms => ms ? new Date(ms).toLocaleString('uz-UZ', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
const ago = ms => {
  if (!ms) return 'hech qachon';
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 2) return 'hozir'; if (m < 60) return m + ' daqiqa oldin';
  const h = Math.round(m / 60); if (h < 24) return h + ' soat oldin';
  const d = Math.round(h / 24); return d + ' kun oldin';
};
const toast = t => { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2600); };

// ---------- local settings (this device) ----------
let L = { hide: {}, level: 'b', slow: false, voice: '' };
try { L = Object.assign(L, JSON.parse(localStorage.getItem('evb-settings') || '{}')); } catch (e) {}
const saveLocal = () => { try { localStorage.setItem('evb-settings', JSON.stringify(L)); } catch (e) {} };

// ---------- language of the interface: O'zbekcha / Русский ----------
let LANG = L.lang === 'ru' ? 'ru' : 'uz';
const T = (uz, ru) => LANG === 'ru' ? ru : uz;
const tr = w => LANG === 'ru' ? w.ru : w.uz;    // main translation
const tr2 = w => LANG === 'ru' ? w.uz : w.ru;   // second translation
function setLang(l) {
  LANG = l === 'ru' ? 'ru' : 'uz'; L.lang = LANG; saveLocal();
  document.documentElement.lang = LANG; document.documentElement.classList.toggle('lang-ru', LANG === 'ru');
}
setLang(LANG);
const langBtn = cls => `<button class="${cls}" data-lang="${LANG === 'ru' ? 'uz' : 'ru'}" aria-label="Til / Язык">🌐 ${LANG === 'ru' ? 'UZ' : 'RU'}</button>`;

// pronunciation in Cyrillic letters for Russian speakers
const CYR = [['sh', 'ш'], ['ch', 'ч'], ['ya', 'я'], ['yu', 'ю'], ['yo', 'йо'], ['ye', 'йе'], ['ay', 'ай'], ['ey', 'ей'], ['oy', 'ой']];
const CYR1 = { a: 'а', b: 'б', c: 'к', d: 'д', e: 'е', f: 'ф', g: 'г', h: 'х', i: 'и', j: 'дж', k: 'к', l: 'л', m: 'м', n: 'н', o: 'о', p: 'п', q: 'к', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', w: 'у', x: 'кс', y: 'й', z: 'з', "'": '' };
function toCyr(p) {
  return p.split(/([\s-]+)/).map(tok => {
    if (/^[\s-]+$/.test(tok) || !tok) return tok;
    const up = /[A-Z]/.test(tok) && tok === tok.toUpperCase();
    let s = tok.toLowerCase(), out = '';
    for (let i = 0; i < s.length;) {
      const two = CYR.find(([l]) => s.startsWith(l, i));
      if (two) { out += two[1]; i += 2; continue; }
      let c = CYR1[s[i]] ?? s[i];
      if (c === 'е' && (!out || /[аеиоуэюяё]$/.test(out))) c = 'э';
      out += c; i++;
    }
    return up ? out.toUpperCase() : out;
  }).join('');
}
const prOf = w => LANG === 'ru' ? toCyr(w.pr) : w.pr;

// flags: Windows shows country flags as letters, so draw them as pictures
function picHTML(pic) {
  const cps = [...String(pic)].map(c => c.codePointAt(0));
  if (cps.length === 2 && cps.every(c => c >= 0x1F1E6 && c <= 0x1F1FF))
    return `<img class="flag" alt="${esc(pic)}" onerror="this.replaceWith(this.alt)" src="https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/svg/${cps.map(c => c.toString(16)).join('-')}.svg">`;
  return esc(pic);
}

// ---------- progress (synced to the server) ----------
let P = { learned: {}, best: {} };
let me = null;            // { uid, email, profile }
let backend = null;
let saveTimer = null, dirty = false, registering = false;
function scheduleSave() {
  dirty = true; clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 1500);
}
async function flush() {
  if (!dirty || !me) return;
  dirty = false;
  try { await backend.saveProgress(me.uid, P.learned, P.best); }
  catch (e) { dirty = true; toast(T("Saqlab bo'lmadi. Internetni tekshiring.", 'Не удалось сохранить. Проверьте интернет.')); }
}
addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

// ---------- progress helpers ----------
const pre = lv => lv === 'b' ? '' : lv;
const key = (u, i, lv) => pre(lv) + u + ':' + i;
const bkey = (n, lv) => pre(lv) + n;
const lvOfKey = k => /^[ep]/.test(k) ? k[0] : 'b';
function stats(learned = {}, best = {}) {
  const r = { b: { w: 0, x: 0 }, e: { w: 0, x: 0 }, p: { w: 0, x: 0 } };
  for (const k in learned) if (learned[k]) r[lvOfKey(k)].w++;
  for (const k in best) r[lvOfKey(k)].x += +best[k] || 0;
  let W = 0, X = 0;
  for (const lv in r) { r[lv].pct = Math.round((r[lv].w / 480 + r[lv].x / 360) / 2 * 100); W += r[lv].w; X += r[lv].x; }
  r.all = { w: W, x: X, pct: Math.round((W / 1440 + X / 1080) / 2 * 100) };
  return r;
}
const learnedIn = (u, lv) => ALL[lv].units[u - 1].words.filter((w, i) => P.learned[key(u, i, lv)]).length;
const totalLearned = lv => ALL[lv].units.reduce((a, u) => a + learnedIn(u.n, lv), 0);
const isAdmin = () => !!me && ADMINS.includes(me.email);

// ---------- sound ----------
let voices = [];
const PREF = [/google us english/i, /natural|neural|online/i, /samantha|allison|ava|alex|zoe|nicky|aria|jenny|guy/i];
function rankVoice(v) {
  if (!/^en/i.test(v.lang)) return -1;
  let r = /en[-_]US/i.test(v.lang) ? 10 : 0;
  PREF.forEach((re, i) => { if (re.test(v.name)) r += 30 - i * 5; });
  if (v.localService === false) r += 2;
  return r;
}
const enVoices = () => voices.filter(v => /^en/i.test(v.lang)).sort((a, b) => rankVoice(b) - rankVoice(a));
const bestVoice = () => enVoices().find(v => v.name === L.voice) || enVoices()[0];
const loadVoices = () => {
  try { voices = speechSynthesis.getVoices() || []; } catch (e) { voices = []; }
  const sel = document.getElementById('voice'); if (sel) sel.innerHTML = voiceOptions();
};
try { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; } catch (e) {}
const SAY = { read: 'reed' };
const gt = t => 'https://translate.google.com/?sl=en&tl=' + LANG + '&text=' + encodeURIComponent(t) + '&op=translate';
function speak(text, slow) {
  text = SAY[text] || text;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text), v = bestVoice();
    if (!v && !speak.warned) { speak.warned = true; toast(T("Bu brauzerda inglizcha ovoz yo'q — talaffuz noto'g'ri chiqadi. Saytni Google Chrome yoki Microsoft Edge'da oching.", 'В этом браузере нет английского голоса — произношение будет неверным. Откройте сайт в Google Chrome или Microsoft Edge.')); }
    u.lang = v ? v.lang : 'en-US'; if (v) u.voice = v;
    u.rate = slow || L.slow ? 0.6 : 0.9;
    speechSynthesis.speak(u);
  } catch (e) {}
}
function voiceOptions() {
  const list = enVoices(), cur = bestVoice();
  if (!list.length) return `<option>${T('Inglizcha ovoz topilmadi', 'Английский голос не найден')}</option>`;
  return list.map((v, i) => `<option value="${esc(v.name)}" ${cur && v.name === cur.name ? 'selected' : ''}>${i === 0 ? '★ ' : ''}${esc(v.name)} (${esc(v.lang)})</option>`).join('');
}
const prHTML = p => esc(p).split(/([\s-]+)/).map(t => /[A-ZА-ЯЁ]/.test(t) && t === t.toUpperCase() ? `<b class="st">${t}</b>` : t).join('');
const RULES = [
  ["Bo'g'inlar", "chiziqcha bilan ajratilgan: YES-ter-dey"],
  ["KATTA harflar", "urg'uli bo'g'in — uni kuchliroq va cho'ziqroq ayting: be-NE-ne (banana)"],
  [":", "cho'ziq tovush: si: (see), tu: (two), sku:l (school)"],
  ["r", "amerikacha r yumshoq: tilni orqaga bukib ayting, titratmang: kar (car), MA-zer (mother)"],
  ["s / z", "inglizcha th o'rnida: tilni tishlar orasiga qo'ying: sink (think), MA-zer (mother)"],
  ["u", "w o'rnida — lablarni dumaloq qilib ayting: UO-ter (water), uan (one)"],
  ["e", "cat, bag kabi so'zlarda og'izni kengroq oching: ket, beg; urg'usiz bo'g'inda qisqa: DOK-ter"],
  ["h", "yengil nafas, o'zbekcha x kabi xirillamaydi: he-LOU (hello)"],
];
const RULES_RU = [
  ['Слоги', 'разделены дефисом: ЙЕС-тер-дей (yesterday)'],
  ['ЗАГЛАВНЫЕ', 'ударный слог — произносите громче и длиннее: бе-НЕ-не (banana)'],
  [':', 'долгий звук: си: (see), ту: (two), ску:л (school)'],
  ['р', 'американский мягкий r: кончик языка слегка загнут назад, не раскатывайте: кар (car), МА-зер (mother)'],
  ['с / з', 'вместо английского th: кончик языка между зубами: синк (think), МА-зер (mother)'],
  ['у', 'вместо w: округлите губы: УО-тер (water), уан (one)'],
  ['е / э', 'в словах cat, bag рот шире: кет, бег; в безударном слоге коротко: ДОК-тер'],
  ['х', 'лёгкий выдох, мягче русского х: хе-ЛОУ (hello)'],
];

// ---------- view state & routing ----------
let LV = ALL[L.level] ? L.level : 'b';
let view = { page: 'home', unit: 0, tab: 'words', card: 0, flip: false, order: null, dir: 'en' };
let authMode = 'login', authMsg = null;
let admin = { tab: 'students', users: null, logins: null, q: '', sort: 'lastLogin', dir: -1, plv: 'b', loading: false };
const uhash = (n, lv = LV) => (lv === 'b' ? '' : lv + '-') + 'unit-' + n;
const setLevel = lv => { LV = ALL[lv] ? lv : 'b'; L.level = LV; saveLocal(); };

function route() {
  const h = location.hash;
  const m = h.match(/^#(?:([ep])-)?unit-(\d+)$/), lm = h.match(/^#level-([bep])$/), am = h.match(/^#admin(?:-(progress|activity))?$/);
  if (am) { view.page = 'admin'; admin.tab = am[1] || 'students'; }
  else if (m) {
    const lv = m[1] || 'b', n = Math.min(24, Math.max(1, +m[2]));
    if (view.page !== 'unit' || view.unit !== n || lv !== LV) view = { ...view, page: 'unit', unit: n, tab: 'words', card: 0, flip: false, order: null };
    setLevel(lv);
  } else { view.page = 'home'; view.unit = 0; if (lm) setLevel(lm[1]); }
  render(); scrollTo(0, 0);
}
addEventListener('hashchange', route);

// ---------- rendering ----------
function render() {
  const app = $('#app');
  if (!backend) { app.innerHTML = `<p class="empty">${T('Yuklanmoqda…', 'Загрузка…')}</p>`; return; }
  if (!me) { app.innerHTML = authPage(); return; }
  if (!me.profile) { app.innerHTML = profilePage(); return; }
  if (view.page === 'admin') {
    if (!isAdmin()) { location.hash = ''; return; }
    app.innerHTML = adminPage(); if (!admin.users && !admin.loading) loadAdmin(); return;
  }
  app.innerHTML = view.page === 'unit' ? unitPage() : homePage();
  const q = $('#q'); if (q) q.addEventListener('input', () => { $('#res').innerHTML = search(q.value); });
}

const demoBar = () => backend.demo ? `<div class="demo"><div class="wrap">🧪 ${T("DEMO rejim — ma'lumotlar faqat shu brauzerda, email yuborilmaydi.", 'ДЕМО-режим — данные только в этом браузере, письма не отправляются.')}</div></div>` : '';
function appbar(left, right = '') {
  const initials = me && me.profile ? (me.profile.firstName[0] || '') + (me.profile.lastName[0] || '') : '?';
  return `<div class="appbar"><div class="wrap">${left}${right}
    ${langBtn('ib')}
    <button class="ib" data-act="settings" aria-label="${T('Sozlamalar', 'Настройки')}">⚙️</button>
    <button class="ib" data-act="menu" aria-label="${T('Menyu', 'Меню')}" aria-expanded="false">${esc(initials.toUpperCase())} ▾</button>
  </div></div>${demoBar()}`;
}

// ----- auth pages -----
function authPage() {
  const msg = authMsg ? `<div class="msg ${authMsg.ok ? 'ok' : 'err'}">${authMsg.html}</div>` : '';
  const langSw = `<div class="switch" role="tablist" aria-label="Til / Язык">
      <button role="tab" data-lang="uz" aria-selected="${LANG === 'uz'}">🇺🇿 O'zbekcha</button>
      <button role="tab" data-lang="ru" aria-selected="${LANG === 'ru'}">🇷🇺 Русский</button></div>`.replace(/🇺🇿|🇷🇺/g, f => picHTML(f));
  const tabs = authMode === 'forgot' ? '' : `<div class="switch" role="tablist">
      <button role="tab" data-auth="login" aria-selected="${authMode === 'login'}">${T('Kirish', 'Вход')}</button>
      <button role="tab" data-auth="register" aria-selected="${authMode === 'register'}">${T("Ro'yxatdan o'tish", 'Регистрация')}</button></div>`;
  let form;
  if (authMode === 'register') form = `<form class="form" id="f-register" novalidate>
      ${langSw}<h2>${T("Ro'yxatdan o'tish", 'Регистрация')}</h2>${tabs}${msg}
      <div class="two"><label>${T('Ism', 'Имя')}<input name="first" autocomplete="given-name" required maxlength="40"></label>
      <label>${T('Familiya', 'Фамилия')}<input name="last" autocomplete="family-name" required maxlength="40"></label></div>
      <label>Email<input name="email" type="email" autocomplete="email" inputmode="email" required></label>
      <button class="btn or" type="submit">${T("Ro'yxatdan o'tish", 'Зарегистрироваться')}</button>
      <p class="hint">${T("Emailingizga parol o'rnatish havolasi keladi. Xat kelmasa, «Spam» papkasini tekshiring.", 'На почту придёт ссылка для создания пароля. Если письма нет, проверьте папку «Спам».')}</p></form>`;
  else if (authMode === 'forgot') form = `<form class="form" id="f-forgot" novalidate>
      ${langSw}<h2>${T('Parolni tiklash', 'Восстановление пароля')}</h2>${msg}
      <label>Email<input name="email" type="email" autocomplete="email" inputmode="email" required></label>
      <button class="btn or" type="submit">${T('Havolani yuborish', 'Отправить ссылку')}</button>
      <button class="link" type="button" data-auth="login">${T('← Kirishga qaytish', '← Назад ко входу')}</button></form>`;
  else form = `<form class="form" id="f-login" novalidate>
      ${langSw}<h2>${T('Kirish', 'Вход')}</h2>${tabs}${msg}
      <label>Email<input name="email" type="email" autocomplete="email" inputmode="email" required></label>
      <label>${T('Parol', 'Пароль')}<input name="pass" type="password" autocomplete="current-password" required></label>
      <button class="btn or" type="submit">${T('Kirish', 'Войти')}</button>
      <button class="link" type="button" data-auth="forgot">${T('Parolni unutdingizmi?', 'Забыли пароль?')}</button>
      ${backend.demo ? `<p class="hint">Demo: admin — <b>${esc(ADMINS[0] || 'admin@demo.uz')}</b> / <b>admin123</b>; ${T("o'quvchi", 'ученик')} — <b>aziz.karimov@mail.uz</b> / <b>demo123</b></p>` : ''}</form>`;
  return `${demoBar()}<div class="auth">
    <section class="auth-art"><h1>${esc(CFG.title || 'English Vocabulary')}</h1>
      <p>${T("Ingliz tili so'zlarini o'rganing: 3 daraja, 72 unit, 1440 so'z. Talaffuz, kartochkalar va mashqlar.", 'Учите английские слова: 3 уровня, 72 юнита, 1440 слов. Произношение, карточки и упражнения.')}</p>
      <div class="stickers"><span>🍎 apple</span><span>🏫 school</span><span>✈️ travel</span><span>🌍 environment</span><span>🎉 celebrate</span></div></section>
    <section class="auth-form">${form}</section></div>`;
}
function profilePage() {
  return `${demoBar()}<div class="auth-form" style="min-height:100dvh"><form class="form" id="f-profile">
    <h2>${T('Ism-familiyangizni kiriting', 'Введите имя и фамилию')}</h2><p class="hint">${esc(me.email)}</p>
    <div class="two"><label>${T('Ism', 'Имя')}<input name="first" required maxlength="40"></label><label>${T('Familiya', 'Фамилия')}<input name="last" required maxlength="40"></label></div>
    <button class="btn or">${T('Saqlash', 'Сохранить')}</button><button class="link" type="button" data-act="logout">${T('Chiqish', 'Выйти')}</button></form></div>`;
}
const AUTH_ERR = {
  'auth/email-already-in-use': ["Bu email allaqachon ro'yxatdan o'tgan. «Kirish» yoki «Parolni unutdingizmi?» dan foydalaning.", 'Этот email уже зарегистрирован. Используйте «Вход» или «Забыли пароль?».'],
  'auth/invalid-email': ["Email noto'g'ri yozilgan.", 'Email написан неверно.'],
  'auth/invalid-credential': ["Email yoki parol noto'g'ri.", 'Неверный email или пароль.'],
  'auth/wrong-password': ["Email yoki parol noto'g'ri.", 'Неверный email или пароль.'],
  'auth/user-not-found': ["Email yoki parol noto'g'ri.", 'Неверный email или пароль.'],
  'auth/too-many-requests': ["Juda ko'p urinish. Birozdan keyin qayta urinib ko'ring.", 'Слишком много попыток. Попробуйте чуть позже.'],
  'auth/network-request-failed': ["Internet aloqasi yo'q.", 'Нет подключения к интернету.'],
  'permission-denied': ["Ruxsat yo'q. firestore.rules sozlamalarini tekshiring.", 'Нет доступа. Проверьте настройки firestore.rules.']
};
const errText = e => { const m = AUTH_ERR[e && e.code]; return m ? T(m[0], m[1]) : (T('Xatolik: ', 'Ошибка: ') + esc((e && (e.code || e.message)) || e)); };
const emailOk = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

async function onSubmit(form) {
  const f = Object.fromEntries(new FormData(form));
  const btn = form.querySelector('[type=submit],button.or'); if (btn) btn.disabled = true;
  try {
    if (form.id === 'f-register') {
      const firstName = (f.first || '').trim(), lastName = (f.last || '').trim(), email = (f.email || '').trim().toLowerCase();
      if (!firstName || !lastName) throw { code: 'x', message: T('Ism va familiyani kiriting.', 'Введите имя и фамилию.') };
      if (!emailOk(email)) throw { code: 'auth/invalid-email' };
      registering = true;
      const r = await backend.register({ firstName, lastName, email });
      registering = false;
      authMode = 'login';
      authMsg = { ok: true, html: r.emailSent
        ? T(`✅ Ro'yxatdan o'tdingiz! <b>${esc(email)}</b> manziliga parol o'rnatish havolasi yuborildi. Havolani ochib parol o'ylab toping, keyin shu yerda kiring.`,
            `✅ Вы зарегистрированы! На <b>${esc(email)}</b> отправлена ссылка для создания пароля. Откройте её, придумайте пароль и войдите здесь.`)
        : T(`✅ Ro'yxatdan o'tdingiz! (Demo: haqiqiy saytda parol havolasi emailga keladi.) Parolingiz: <b>${esc(r.demoPassword)}</b>`,
            `✅ Вы зарегистрированы! (Демо: на настоящем сайте ссылка придёт на почту.) Ваш пароль: <b>${esc(r.demoPassword)}</b>`) };
    } else if (form.id === 'f-login') {
      const email = (f.email || '').trim().toLowerCase();
      if (!emailOk(email) || !f.pass) throw { code: 'auth/invalid-credential' };
      authMsg = null;
      await backend.login(email, f.pass);
      return;
    } else if (form.id === 'f-forgot') {
      const email = (f.email || '').trim().toLowerCase();
      if (!emailOk(email)) throw { code: 'auth/invalid-email' };
      const r = await backend.resetPassword(email);
      authMsg = { ok: true, html: r.emailSent
        ? T("✅ Agar bu email ro'yxatdan o'tgan bo'lsa, unga yangi parol o'rnatish havolasi yuborildi.", '✅ Если этот email зарегистрирован, на него отправлена ссылка для нового пароля.')
        : (r.demoPassword ? `✅ Demo: ${T('yangi parolingiz', 'ваш новый пароль')} <b>${esc(r.demoPassword)}</b>` : T('Bu email topilmadi (demo).', 'Email не найден (демо).')) };
    } else if (form.id === 'f-profile') {
      const firstName = (f.first || '').trim(), lastName = (f.last || '').trim();
      if (!firstName || !lastName) return;
      await backend.createProfile(me.uid, me.email, { firstName, lastName });
      await startSession(me.uid, me.email);
      return;
    }
  } catch (e) {
    registering = false;
    authMsg = { ok: false, html: e && e.code === 'x' ? esc(e.message) : errText(e) };
  }
  render();
}

async function startSession(uid, email) {
  let profile = null;
  try { profile = await backend.getProfile(uid); } catch (e) { toast(errText(e)); }
  me = { uid, email, profile };
  P = { learned: (profile && profile.learned) || {}, best: (profile && profile.best) || {} };
  if (profile) {
    let flag = null; try { flag = sessionStorage.getItem('evb-login'); } catch (e) {}
    if (flag !== uid) {
      try { await backend.touchLogin(uid, profile); sessionStorage.setItem('evb-login', uid); } catch (e) {}
    }
  }
  route();
}

// ----- student pages -----
function homePage() {
  const t = totalLearned(LV), name = me.profile.firstName;
  return `${appbar(`<a class="brand" href="#level-${LV}">📘 <span class="full">${esc(CFG.title || 'English Vocabulary')}</span></a>`)}
  <header class="hero"><div class="wrap">
    <h1>${T('Salom', 'Привет')}, ${esc(name)}! 👋</h1>
    <p>${T("English – O'zbekcha – Русский · 3 daraja · 1440 so'z", "English – Русский – O'zbekcha · 3 уровня · 1440 слов")}</p>
    <div class="levels" role="tablist">${LEVELS.map(([c, n, uz, ru]) =>
      `<button class="lvl" role="tab" data-level="${c}" aria-selected="${c === LV}"><b>${n}</b><small><span class="uzn">${T(uz, ru)} · </span>${totalLearned(c)}/480</small></button>`).join('')}</div>
    <div class="stats"><div class="bar"><i style="width:${t / 480 * 100}%"></i></div><b>${esc(ALL[LV].name)}: ${t} / 480 ${T("so'z o'rganildi", 'слов выучено')}</b></div>
  </div></header>
  <main class="wrap">
    <div class="search"><input id="q" type="search" placeholder="${T("So'z qidirish / Search", 'Поиск слова / Search')}" autocomplete="off" aria-label="Search"></div>
    <div id="res"></div>
    <div class="grid">${ALL[LV].units.map(u => {
      const l = learnedIn(u.n, LV), b = P.best[bkey(u.n, LV)];
      return `<button class="tile" data-go="${u.n}"><span class="no">${u.n}</span><span class="em">${picHTML(u.words[0].pic)}</span>
        <b>${esc(u.en)}</b><small>${esc(tr(u))} · ${esc(tr2(u))}</small>
        <span class="mini"><span class="bar"><i style="width:${l / 20 * 100}%"></i></span>${l}/20${b != null ? ` · <span class="star">★</span> ${b}/15` : ''}</span></button>`;
    }).join('')}</div>
  </main>
  <footer class="wrap">${T("⚙️ — ovoz sozlamalari va o'qilish qoidalari. Natijalaringiz o'qituvchingizga ko'rinadi.", '⚙️ — настройки голоса и правила чтения. Ваши результаты видит учитель.')}</footer>`;
}
function search(q) {
  q = norm(q); if (q.length < 2) return '';
  const hits = [];
  for (const [lv] of LEVELS) for (const u of ALL[lv].units) u.words.forEach(w => { if ([w.en, w.uz, w.ru].some(x => norm(x).includes(q))) hits.push([u, w, lv]); });
  if (!hits.length) return `<p class="hint">${T('Hech narsa topilmadi.', 'Ничего не найдено.')}</p>`;
  return `<div class="results">${hits.slice(0, 15).map(([u, w, lv]) =>
    `<a href="#${uhash(u.n, lv)}"><span style="font-size:26px">${picHTML(w.pic)}</span><span><b>${esc(w.en)}</b> — ${esc(tr(w))} · ${esc(tr2(w))}</span><span class="hint">${esc(ALL[lv].name)} · ${u.n}</span></a>`).join('')}</div>`;
}
function unitPage() {
  const u = ALL[LV].units[view.unit - 1];
  return `${appbar(`<a class="ib" href="#level-${LV}" aria-label="${T('Barcha unitlar', 'Все юниты')}">← ${T('Unitlar', 'Юниты')}</a><span class="crumb"><span class="lv">${esc(ALL[LV].name)}</span>Unit ${u.n}/24</span>`)}
  <div class="uhead"><div class="wrap">
    <button class="ib" data-go="${u.n - 1}" ${u.n === 1 ? 'disabled' : ''} aria-label="${T('Oldingi unit', 'Предыдущий юнит')}">‹</button>
    <h2>${u.n}. ${esc(u.en)}<small>${esc(tr(u))} · ${esc(tr2(u))} · ${learnedIn(u.n, LV)}/20 ${T("o'rganildi", 'выучено')}</small></h2>
    <button class="ib" data-go="${u.n + 1}" ${u.n === 24 ? 'disabled' : ''} aria-label="${T('Keyingi unit', 'Следующий юнит')}">›</button>
  </div></div>
  <main class="wrap">
    <div class="tabs" role="tablist">${[['words', T("📋 So'zlar", '📋 Слова')], ['cards', T('🃏 Kartalar', '🃏 Карточки')], ['ex', T('✏️ Mashqlar', '✏️ Упражнения')]].map(([k, l]) =>
      `<button class="tab" role="tab" data-tab="${k}" aria-selected="${view.tab === k}">${l}</button>`).join('')}</div>
    <div id="pane">${view.tab === 'words' ? words(u) : view.tab === 'cards' ? cards(u) : exercises(u)}</div>
  </main>`;
}
function words(u) {
  const PR = T("O'qilishi", 'Чтение');
  const cols = LANG === 'ru' ? [['pr', PR], ['ru', 'Русский'], ['uz', "O'zbekcha"], ['ex', 'Example']] : [['pr', PR], ['uz', "O'zbekcha"], ['ru', 'Русский'], ['ex', 'Example']];
  const cls = cols.filter(([k]) => L.hide[k]).map(([k]) => 'hide-' + k).join(' ');
  const cell = (k, w) => k === 'pr' ? `<td class="pr">${prHTML(prOf(w))}</td>` : k === 'ex'
    ? `<td class="ex"><span>${esc(w.ex)}</span><button class="say" data-say="${esc(w.ex)}" aria-label="${T('Gapni tinglash', 'Прослушать предложение')}">🔊</button></td>`
    : `<td class="${k}">${esc(w[k])}</td>`;
  return `<div class="chips">${T("Ko'rsatish:", 'Показать:')}${cols.map(([k, l]) => `<button class="chip" data-col="${k}" aria-pressed="${!L.hide[k]}">${l}</button>`).join('')}</div>
  <div class="${cls}"><table class="w"><thead><tr><th></th><th>English</th>${cols.map(([k, l]) => `<th class="${k}">${l}</th>`).join('')}</tr></thead>
  <tbody>${u.words.map((w, i) => `<tr class="${P.learned[key(u.n, i, LV)] ? 'learned' : ''}">
    <td class="pic">${picHTML(w.pic)}</td>
    <td class="en"><span class="t">${esc(w.en)}</span><button class="say" data-say="${esc(w.en)}" aria-label="${T('Tinglash', 'Прослушать')}: ${esc(w.en)}">🔊</button><a class="say gt" href="${gt(w.en)}" target="_blank" rel="noopener" aria-label="Google Translate">G</a></td>
    ${cols.map(([k]) => cell(k, w)).join('')}</tr>`).join('')}
  </tbody></table></div>`;
}
function cards(u) {
  if (!view.order) view.order = u.words.map((_, i) => i);
  const i = view.order[view.card], w = u.words[i], en = view.dir === 'en', L2 = T('UZ', 'RU');
  const front = en ? `<span class="big">${picHTML(w.pic)}</span><span class="word">${esc(w.en)}</span><span class="sub">${T("Bosing — tarjimasini ko'ring", 'Нажмите — увидите перевод')}</span>`
    : `<span class="word">${esc(tr(w))}</span><span class="sub">${esc(tr2(w))}</span><span class="sub">${T('Inglizchasini ayting, keyin bosing', 'Скажите по-английски, затем нажмите')}</span>`;
  const back = `<span class="big" style="font-size:44px">${picHTML(w.pic)}</span>
    ${en ? `<span class="uz">${esc(tr(w))}</span><span class="ru">${esc(tr2(w))}</span>` : `<span class="word">${esc(w.en)}</span>`}
    <span class="pr">[${prHTML(prOf(w))}]</span><span class="hint">${esc(w.ex)}</span>`;
  return `<div class="fc">
    <div class="row" style="justify-content:center"><button class="chip" data-dir="en" aria-pressed="${en}">EN → ${L2}</button>
      <button class="chip" data-dir="uz" aria-pressed="${!en}">${L2} → EN</button><button class="chip" data-act="shuffle">🔀 ${T('Aralashtirish', 'Перемешать')}</button></div>
    <button class="card ${view.flip ? 'flip' : ''}" data-act="flip" aria-label="${T('Kartani aylantirish', 'Перевернуть карточку')}"><div class="in">
      <div class="face front">${front}</div><div class="face back">${back}</div></div></button>
    <div class="hint">${view.card + 1} / 20 · ${P.learned[key(u.n, i, LV)] ? T("✓ o'rganilgan", '✓ выучено') : T("hali o'rganilmagan", 'ещё не выучено')}</div>
    <div class="fc-know"><button class="btn no" data-know="0">✗ ${T('Bilmayman', 'Не знаю')}</button><button class="btn ok" data-know="1">✓ ${T('Bilaman', 'Знаю')}</button></div>
    <div class="fc-nav"><button class="btn" data-card="-1">‹ ${T('Oldingi', 'Назад')}</button><button class="btn" data-say="${esc(w.en)}">🔊</button>
      <button class="btn" data-sayslow="${esc(w.en)}">🐢 ${T('Sekin', 'Медленно')}</button><button class="btn" data-card="1">${T('Keyingi', 'Далее')} ›</button></div>
  </div>`;
}
// Exercise A and C follow the interface language (Uzbek or Russian translations).
const wordByEn = (u, en) => u.words.find(w => norm(base(w.en)) === norm(base(en)));
function aRight(u) {
  if (LANG !== 'ru') return u.A.right;
  const right = [];
  u.A.left.forEach((en, i) => { right['abcde'.indexOf(u.A.ans[i])] = (wordByEn(u, en) || {}).ru || ''; });
  return right;
}
function cItems(u) {
  return u.C.map(it => {
    if (LANG !== 'ru') return it;
    const w = wordByEn(u, it.a);
    return w ? { q: w.ru, lang: 'ru', a: it.a } : it;
  });
}
function exercises(u) {
  const Lt = 'abcde', b = P.best[bkey(u.n, LV)];
  return `<div class="ex-box"><h3>A. Match the English word with the ${T('Uzbek', 'Russian')} word.</h3>
    <p class="hint" style="margin-top:-6px">${T("Inglizcha so'zni o'zbekcha tarjimasi bilan moslang.", 'Соедините английское слово с русским переводом.')}</p>
    <div class="match"><div>${u.A.left.map((w, i) => `<div class="q" data-a="${i}"><span class="n">${i + 1}.</span><b>${esc(w)}</b>
      <select aria-label="${T('Javob', 'Ответ')} ${i + 1}"><option value="">—</option>${Lt.split('').map(l => `<option>${l}</option>`).join('')}</select><span class="fix"></span></div>`).join('')}</div>
    <ul class="right-list">${aRight(u).map((w, i) => `<li><b>${Lt[i]})</b> ${esc(w)}</li>`).join('')}</ul></div></div>
  <div class="ex-box"><h3>B. Complete the sentences.</h3>
    <p class="hint" style="margin-top:-6px">${T("Gaplarni ro'yxatdagi so'zlar bilan to'ldiring.", 'Дополните предложения словами из списка.')}</p>
    <div class="bank">${u.B.bank.map(w => `<span>${esc(w)}</span>`).join('')}</div>
    ${u.B.items.map((it, i) => `<div class="q" data-b="${i}"><span class="n">${i + 1}.</span>${esc(it.s).replace('_____', `<input aria-label="${T("Bo'sh joy", 'Пропуск')} ${i + 1}" autocomplete="off" autocapitalize="off" spellcheck="false">`)}<span class="fix"></span></div>`).join('')}</div>
  <div class="ex-box"><h3>C. Write in English.</h3>
    <p class="hint" style="margin-top:-6px">${T('Inglizcha yozing.', 'Напишите по-английски.')}</p>
    ${cItems(u).map((it, i) => `<div class="q" data-c="${i}"><span class="n">${i + 1}.</span><b>${esc(it.q)}</b> — <input aria-label="English" autocomplete="off" autocapitalize="off" spellcheck="false"><span class="fix"></span></div>`).join('')}</div>
  <div class="row" style="margin-bottom:40px">
    <button class="btn or" data-act="check">✓ ${T('Tekshirish', 'Проверить')}</button><button class="btn" data-act="show">${T('Javoblar', 'Ответы')}</button><button class="btn" data-act="reset">↺ ${T('Qaytadan', 'Заново')}</button>
    <span class="score" id="score">${b != null ? `${T('Eng yaxshi natija', 'Лучший результат')}: ${b}/15` : ''}</span></div>`;
}
function check(show) {
  const u = ALL[LV].units[view.unit - 1], C = cItems(u); let ok = 0;
  const mark = (el, good, ans) => { el.classList.toggle('good', good); el.classList.toggle('wrong', !good);
    el.querySelector('.fix').textContent = good ? ' ✓' : (show ? ' → ' + ans : ''); if (good) ok++; };
  document.querySelectorAll('[data-a]').forEach(el => { const i = +el.dataset.a, s = el.querySelector('select'); if (show) s.value = u.A.ans[i]; mark(el, s.value === u.A.ans[i], u.A.ans[i]); });
  document.querySelectorAll('[data-b]').forEach(el => { const it = u.B.items[+el.dataset.b], inp = el.querySelector('input'); if (show) inp.value = it.a; mark(el, norm(inp.value) === norm(it.a), it.a); });
  document.querySelectorAll('[data-c]').forEach(el => { const it = C[+el.dataset.c], inp = el.querySelector('input'); if (show) inp.value = it.a;
    const okSet = u.words.filter(w => w[it.lang] === it.q).map(w => norm(base(w.en))); mark(el, okSet.includes(norm(inp.value)), it.a); });
  if (show) { $('#score').textContent = T("Javoblar ko'rsatildi", 'Ответы показаны'); return; }
  const k = bkey(u.n, LV);
  if (ok > (P.best[k] ?? -1)) { P.best[k] = ok; scheduleSave(); }
  $('#score').textContent = `${ok}/15 ${ok === 15 ? T('🎉 Barakalla!', '🎉 Отлично!') : ok >= 11 ? T('👍 Yaxshi!', '👍 Хорошо!') : T("— yana urinib ko'ring", '— попробуйте ещё раз')}`;
}

// ----- settings sheet & menu -----
function openSettings() {
  const m = $('#modal'), rules = LANG === 'ru' ? RULES_RU : RULES;
  m.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${T('Sozlamalar', 'Настройки')}">
    <button class="btn sm x" data-act="close">✕</button><h2>⚙️ ${T('Sozlamalar', 'Настройки')}</h2>
    <div class="row" style="margin:10px 0"><b>🌐 ${T('Til', 'Язык')}:</b>
      <button class="chip" data-lang="uz" aria-pressed="${LANG === 'uz'}">O'zbekcha</button><button class="chip" data-lang="ru" aria-pressed="${LANG === 'ru'}">Русский</button></div>
    <div class="sound"><label for="voice">🔊 ${T('Ovoz', 'Голос')}:</label><select id="voice">${voiceOptions()}</select></div>
    <div class="row"><button class="chip" data-act="slow" aria-pressed="${!!L.slow}">🐢 ${T("Sekin o'qish", 'Медленное чтение')}</button>
      <button class="chip" data-say="Hello! How are you? My name is Ali.">▶ ${T("Sinab ko'rish", 'Проверить')}</button></div>
    ${enVoices().length ? '' : `<p class="msg err">${T("Bu brauzerda inglizcha ovoz topilmadi, shuning uchun so'zlar boshqa tilda (masalan, ruscha) o'qilyapti. Saytni <b>Google Chrome</b> yoki <b>Microsoft Edge</b>'da oching.",
      'В этом браузере нет английского голоса, поэтому слова читаются с другим акцентом. Откройте сайт в <b>Google Chrome</b> или <b>Microsoft Edge</b>.')}</p>`}
    <p class="hint">${T("★ — shu qurilmadagi eng tabiiy ovoz. Chrome'da «Google US English» eng yaxshisi. Talaffuz noto'g'ri chiqsa, so'z yonidagi <b style=\"color:var(--blue)\">G</b> tugmasi uni Google Translate'da ochadi.",
      '★ — самый естественный голос на этом устройстве. В Chrome лучший — «Google US English». Если произношение неверное, кнопка <b style="color:var(--blue)">G</b> рядом со словом откроет его в Google Translate.')}</p>
    <div class="rules"><h3 style="margin:16px 0 4px">📖 ${T("O'qilishi qoidalari", 'Правила чтения')}</h3><p class="hint">${T("Amerika talaffuzi, o'zbek lotin harflarida.", 'Американское произношение, русскими буквами.')}</p>
      <dl>${rules.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div>
    ${backend.demo ? `<button class="btn sm" data-act="reset-demo">🧪 ${T("Demo ma'lumotlarini tozalash", 'Сбросить демо-данные')}</button>` : ''}
  </div>`;
  m.hidden = false; loadVoices();
}
function toggleMenu(btn) {
  const old = $('.menu'); if (old) { old.remove(); btn && btn.setAttribute('aria-expanded', 'false'); return; }
  const div = document.createElement('div'); div.className = 'menu';
  div.innerHTML = `<div class="who"><b>${esc(me.profile.firstName)} ${esc(me.profile.lastName)}</b><small>${esc(me.email)}</small></div>
    ${view.page === 'admin' ? `<a href="#level-${LV}">📘 ${T("O'quv sahifasi", 'Учебная страница')}</a>` : ''}
    ${isAdmin() && view.page !== 'admin' ? `<a href="#admin">🛠️ Admin panel</a>` : ''}
    <button data-lang="${LANG === 'ru' ? 'uz' : 'ru'}">🌐 ${LANG === 'ru' ? "O'zbekcha" : 'Русский'}</button>
    <button data-act="settings">⚙️ ${T('Sozlamalar', 'Настройки')}</button><button data-act="logout">🚪 ${T('Chiqish', 'Выйти')}</button>`;
  $('.appbar').appendChild(div); btn && btn.setAttribute('aria-expanded', 'true');
}

// ----- admin -----
async function loadAdmin() {
  admin.loading = true;
  try { [admin.users, admin.logins] = await Promise.all([backend.listUsers(), backend.listLogins(300)]); }
  catch (e) { admin.users = []; admin.logins = []; toast(errText(e)); }
  admin.loading = false; if (view.page === 'admin') render();
}
function students() {
  return (admin.users || []).filter(u => !ADMINS.includes((u.email || '').toLowerCase())).map(u => ({ ...u, s: stats(u.learned, u.best) }));
}
function adminPage() {
  const tabs = [['students', "👥 O'quvchilar"], ['progress', '📊 Progress'], ['activity', '🕒 Faollik']];
  const body = !admin.users ? `<p class="empty">Yuklanmoqda…</p>` : admin.tab === 'progress' ? adminProgress() : admin.tab === 'activity' ? adminActivity() : adminStudents();
  return `${appbar(`<a class="brand" href="#admin">🛠️ Admin panel</a>`)}
  <main class="wrap" style="max-width:1360px">
    <div class="admin-tabs">${tabs.map(([k, l]) => `<a class="chip" style="display:inline-flex;align-items:center;text-decoration:none;flex:none" href="#admin${k === 'students' ? '' : '-' + k}" aria-pressed="${admin.tab === k}">${l}</a>`).join('')}
      <button class="chip" style="flex:none" data-act="reload">↻ Yangilash</button></div>
    ${body}</main>`;
}
const pbar = (pct, label, dl) => `<span class="pbar"${dl ? ` data-l="${dl}"` : ''}><i><s style="width:${Math.min(100, pct)}%"></s></i><em>${label ?? pct + '%'}</em></span>`;
function adminStudents() {
  const list = students(), day = 864e5, t = Date.now();
  const today = list.filter(u => u.lastLogin && t - u.lastLogin < day).length;
  const week = list.filter(u => u.lastLogin && t - u.lastLogin < 7 * day).length;
  const avg = list.length ? Math.round(list.reduce((a, u) => a + u.s.all.pct, 0) / list.length) : 0;
  const q = norm(admin.q);
  const val = (u, k) => ({ name: (u.lastName + ' ' + u.firstName).toLowerCase(), email: u.email, createdAt: u.createdAt || 0, lastLogin: u.lastLogin || 0,
    loginCount: u.loginCount || 0, b: u.s.b.pct, e: u.s.e.pct, p: u.s.p.pct, all: u.s.all.pct }[k]);
  const rows = list.filter(u => !q || norm(`${u.firstName} ${u.lastName} ${u.email}`).includes(q))
    .sort((a, b) => { const x = val(a, admin.sort), y = val(b, admin.sort); return (x > y ? 1 : x < y ? -1 : 0) * admin.dir; });
  const th = (k, l, num) => `<th class="${num ? 'num' : ''}"><button data-sort="${k}">${l}${admin.sort === k ? (admin.dir > 0 ? ' ▲' : ' ▼') : ''}</button></th>`;
  return `<div class="cards">
      <div class="stat"><b>${list.length}</b><span>Jami o'quvchilar</span></div>
      <div class="stat"><b>${today}</b><span>Bugun kirgan</span></div>
      <div class="stat"><b>${week}</b><span>7 kunda faol</span></div>
      <div class="stat"><b>${avg}%</b><span>O'rtacha progress</span></div></div>
    <div class="toolbar"><input id="aq" type="search" placeholder="Ism, familiya yoki email bo'yicha qidirish" value="${esc(admin.q)}">
      <button class="btn" data-act="csv">⬇️ Excel (CSV)</button></div>
    ${rows.length ? `<div class="scroll"><table class="t st-list"><thead><tr>${th('name', 'Familiya, ism')}${th('email', 'Email')}${th('createdAt', "Ro'yxatdan o'tgan")}${th('lastLogin', 'Oxirgi kirish')}${th('loginCount', 'Kirishlar', 1)}${th('b', 'Beginner')}${th('e', 'Elementary')}${th('p', 'Pre-Int')}${th('all', 'Umumiy')}</tr></thead>
    <tbody>${rows.map(u => `<tr data-student="${esc(u.uid)}">
      <td class="c-name"><span class="dot ${u.lastLogin && t - u.lastLogin < day ? '' : 'off'}"></span><b>${esc(u.lastName)} ${esc(u.firstName)}</b></td>
      <td class="c-email">${esc(u.email)}</td><td class="c-reg" data-l="Ro'yxatdan:">${fmtDate(u.createdAt)}</td><td class="c-last" data-l="Oxirgi kirish:" title="${fmtTime(u.lastLogin)}">${ago(u.lastLogin)}</td>
      <td class="num c-cnt" data-l="Kirishlar:">${u.loginCount || 0}</td><td data-l="Beginner">${pbar(u.s.b.pct)}</td><td data-l="Elementary">${pbar(u.s.e.pct)}</td><td data-l="Pre-Int">${pbar(u.s.p.pct)}</td><td class="c-all" data-l="Umumiy">${pbar(u.s.all.pct)}</td></tr>`).join('')}</tbody></table></div>`
    : `<p class="empty">${list.length ? 'Hech kim topilmadi.' : "Hali hech kim ro'yxatdan o'tmagan. Saytingiz linkini o'quvchilarga yuboring."}</p>`}
    <p class="hint">Foiz = (o'rganilgan so'zlar ulushi + mashqlar ballari ulushi) / 2. Qatorni bosing — unitlar bo'yicha batafsil.</p>`;
}
function studentDetail(uid) {
  const u = students().find(x => x.uid === uid); if (!u) return;
  const m = $('#modal');
  m.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><button class="btn sm x" data-act="close">✕</button>
    <h2>${esc(u.lastName)} ${esc(u.firstName)}</h2><p class="hint">${esc(u.email)} · ro'yxatdan o'tgan: ${fmtDate(u.createdAt)} · oxirgi kirish: ${fmtTime(u.lastLogin)} · kirishlar: ${u.loginCount || 0}</p>
    <div class="cards">${LEVELS.map(([c, n]) => `<div class="stat"><b>${u.s[c].pct}%</b><span>${n}: ${u.s[c].w}/480 so'z · ${u.s[c].x}/360 ball</span></div>`).join('')}
      <div class="stat"><b>${u.s.all.pct}%</b><span>Umumiy</span></div></div>
    ${LEVELS.map(([c, n]) => `<h3 style="margin:14px 0 0">${n}</h3><div class="ugrid">${ALL[c].units.map(un => {
      const w = ALL[c].units[un.n - 1].words.filter((_, i) => u.learned && u.learned[key(un.n, i, c)]).length, b = u.best && u.best[bkey(un.n, c)];
      const pct = (w / 20 + (b || 0) / 15) / 2, bg = pct ? `color-mix(in srgb, var(--or) ${Math.round(15 + pct * 75)}%, var(--paper))` : 'var(--paper)';
      return `<div class="ucell" style="background:${bg};${pct > .55 ? 'color:#fff' : ''}" title="${esc(un.en)}"><b>${un.n}</b>${w}/20 so'z<br>${b != null ? b + '/15 ball' : '— mashq'}</div>`; }).join('')}</div>`).join('')}
    <div class="row" style="margin-top:10px"><button class="btn sm no" data-del="${esc(u.uid)}">🗑️ Ro'yxatdan o'chirish</button></div></div>`;
  m.hidden = false;
}
function adminProgress() {
  const list = students(), lv = admin.plv, n = list.length || 1;
  const rows = ALL[lv].units.map(un => {
    let w = 0, x = 0, done = 0, started = 0;
    for (const s of list) {
      const lw = ALL[lv].units[un.n - 1].words.filter((_, i) => s.learned && s.learned[key(un.n, i, lv)]).length, b = s.best && s.best[bkey(un.n, lv)];
      w += lw; x += b || 0; if (b != null) done++; if (lw || b != null) started++;
    }
    return { un, w: Math.round(w / n / 20 * 100), x: Math.round(x / n / 15 * 100), done, started };
  });
  const top = [...list].sort((a, b) => b.s[lv].pct - a.s[lv].pct).slice(0, 5);
  return `<div class="toolbar"><select id="plv">${LEVELS.map(([c, nm]) => `<option value="${c}" ${c === lv ? 'selected' : ''}>${nm}</option>`).join('')}</select>
      <span class="hint">${list.length} o'quvchi bo'yicha o'rtacha natijalar</span></div>
    <div class="cards">${top.map((s, i) => `<div class="stat"><b>${s.s[lv].pct}%</b><span>${['🥇', '🥈', '🥉', '4.', '5.'][i]} ${esc(s.lastName)} ${esc(s.firstName)}</span></div>`).join('') || `<div class="stat"><span>Hali natija yo'q</span></div>`}</div>
    <div class="scroll" style="padding:4px 0">
      <div class="prow head"><span>Unit</span><span>O'rganilgan so'zlar (o'rtacha)</span><span>Mashq natijasi (o'rtacha)</span><span class="num">Bajardi</span></div>
      ${rows.map(r => `<div class="prow"><span><b>${r.un.n}.</b> ${esc(r.un.en)}</span>${pbar(r.w, null, "So'zlar")}${pbar(r.x, null, 'Mashq')}<span class="num hint">${r.done}/${list.length}</span></div>`).join('')}
    </div>`;
}
function adminActivity() {
  const logs = admin.logins || [], day = 864e5, t = Date.now();
  const today = logs.filter(l => l.at && t - l.at < day);
  return `<div class="cards"><div class="stat"><b>${new Set(today.map(l => l.uid)).size}</b><span>Bugun kirgan o'quvchilar</span></div>
      <div class="stat"><b>${today.length}</b><span>Bugungi kirishlar</span></div></div>
    ${logs.length ? `<div class="scroll"><table class="t"><thead><tr><th>Vaqt</th><th>O'quvchi</th><th>Email</th></tr></thead><tbody>
      ${logs.map(l => `<tr data-student="${esc(l.uid)}"><td>${fmtTime(l.at)}</td><td><b>${esc(l.name)}</b></td><td>${esc(l.email)}</td></tr>`).join('')}</tbody></table></div>`
    : `<p class="empty">Hali kirishlar yo'q.</p>`}`;
}
function downloadCSV() {
  const list = students();
  const head = ['Familiya', 'Ism', 'Email', "Ro'yxatdan o'tgan", 'Oxirgi kirish', 'Kirishlar soni',
    'Beginner %', 'Beginner so\'zlar', 'Elementary %', 'Elementary so\'zlar', 'Pre-Int %', 'Pre-Int so\'zlar', 'Umumiy %'];
  const cell = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [head.map(cell).join(';')].concat(list.map(u => [u.lastName, u.firstName, u.email, fmtDate(u.createdAt), fmtTime(u.lastLogin), u.loginCount || 0,
    u.s.b.pct, u.s.b.w, u.s.e.pct, u.s.e.w, u.s.p.pct, u.s.p.w, u.s.all.pct].map(cell).join(';')));
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = 'oquvchilar-' + new Date().toISOString().slice(0, 10) + '.csv';
  document.body.appendChild(a); a.click(); a.remove();
}

// ---------- events ----------
document.addEventListener('submit', e => { e.preventDefault(); onSubmit(e.target); });
document.addEventListener('input', e => { if (e.target.id === 'aq') { admin.q = e.target.value; const pos = e.target.selectionStart; render(); const n = $('#aq'); n.focus(); n.setSelectionRange(pos, pos); } });
document.addEventListener('change', e => {
  if (e.target.id === 'voice') { L.voice = e.target.value; saveLocal(); speak('Hello!'); }
  if (e.target.id === 'plv') { admin.plv = e.target.value; render(); }
});
document.addEventListener('click', async e => {
  const menu = $('.menu');
  if (menu && !e.target.closest('.menu') && !e.target.closest('[data-act=menu]')) menu.remove();
  if (e.target.id === 'modal') { $('#modal').hidden = true; return; }
  const t = e.target.closest('button,a,tr[data-student]'); if (!t) return;
  const d = t.dataset;
  if (d.student) { studentDetail(d.student); return; }
  if (d.lang) { setLang(d.lang); $('.menu')?.remove(); render(); if (!$('#modal').hidden) openSettings(); return; }
  if (d.auth) { authMode = d.auth; authMsg = null; render(); return; }
  if (d.say) { speak(d.say); return; }
  if (d.sayslow) { speak(d.sayslow, true); return; }
  if (d.level) { setLevel(d.level); location.hash = 'level-' + d.level; render(); return; }
  if ('go' in d) { location.hash = uhash(+d.go); return; }
  if (d.tab) { view.tab = d.tab; view.flip = false; render(); return; }
  if (d.col) { L.hide[d.col] = !L.hide[d.col]; saveLocal(); render(); return; }
  if (d.dir) { view.dir = d.dir; view.flip = false; render(); return; }
  if (d.card) { view.card = (view.card + +d.card + 20) % 20; view.flip = false; render(); return; }
  if (d.know) { const i = view.order[view.card]; P.learned[key(view.unit, i, LV)] = d.know === '1'; scheduleSave(); view.card = (view.card + 1) % 20; view.flip = false; render(); return; }
  if (d.sort) { if (admin.sort === d.sort) admin.dir *= -1; else { admin.sort = d.sort; admin.dir = ['name', 'email'].includes(d.sort) ? 1 : -1; } render(); return; }
  if (d.del) {
    if (t.dataset.confirm !== '1') { t.dataset.confirm = '1'; t.textContent = "Rostdan o'chirilsinmi? Yana bosing"; return; }
    try { await backend.deleteUser(d.del); $('#modal').hidden = true; admin.users = admin.users.filter(u => u.uid !== d.del); render(); toast("O'chirildi"); } catch (err) { toast(errText(err)); }
    return;
  }
  switch (d.act) {
    case 'menu': toggleMenu(t); break;
    case 'settings': $('.menu')?.remove(); openSettings(); break;
    case 'close': $('#modal').hidden = true; break;
    case 'slow': L.slow = !L.slow; saveLocal(); t.setAttribute('aria-pressed', L.slow); break;
    case 'logout': await flush(); try { sessionStorage.removeItem('evb-login'); } catch (x) {} $('.menu')?.remove(); await backend.logout(); break;
    case 'flip': view.flip = !view.flip; t.classList.toggle('flip', view.flip); break;
    case 'shuffle': view.order = [...Array(20).keys()].sort(() => Math.random() - .5); view.card = 0; view.flip = false; render(); break;
    case 'check': check(false); break;
    case 'show': check(true); break;
    case 'reset': render(); break;
    case 'reload': admin.users = null; render(); break;
    case 'csv': downloadCSV(); break;
    case 'reset-demo': backend.resetDemo(); $('#modal').hidden = true; toast('Demo tozalandi'); break;
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { $('#modal').hidden = true; $('.menu')?.remove(); }
  if (view.page !== 'unit' || view.tab !== 'cards' || e.target.matches('input,select') || !$('#modal').hidden) return;
  if (e.key === 'ArrowRight') { view.card = (view.card + 1) % 20; view.flip = false; render(); }
  else if (e.key === 'ArrowLeft') { view.card = (view.card + 19) % 20; view.flip = false; render(); }
  else if (e.key === ' ') { e.preventDefault(); view.flip = !view.flip; $('.card')?.classList.toggle('flip', view.flip); }
});

// ---------- start ----------
(async () => {
  try { backend = await createBackend(CFG, ALL); }
  catch (e) { $('#app').innerHTML = `<p class="empty">Firebase yuklanmadi: ${esc(e.message)}. config.js ni tekshiring.</p>`; return; }
  document.title = CFG.title || 'English Vocabulary';
  backend.onAuth(async u => {
    if (registering) return;
    if (!u) { me = null; P = { learned: {}, best: {} }; admin.users = null; render(); return; }
    await startSession(u.uid, u.email);
  });
  render();
})();
