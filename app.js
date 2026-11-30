import { createBackend } from './backend.js';

const CFG = window.APP_CONFIG || {};
const ALL = window.ALL;
const ADMINS = (CFG.adminEmails || []).map(e => e.toLowerCase().trim());
const LEVELS = [['b', 'Beginner', "Boshlang'ich"], ['e', 'Elementary', 'Elementar'], ['p', 'Pre-Intermediate', "O'rta darajadan oldingi"]];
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
  catch (e) { dirty = true; toast("Saqlab bo'lmadi. Internetni tekshiring."); }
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
const gt = t => 'https://translate.google.com/?sl=en&tl=uz&text=' + encodeURIComponent(t) + '&op=translate';
function speak(text, slow) {
  text = SAY[text] || text;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text), v = bestVoice();
    u.lang = v ? v.lang : 'en-US'; if (v) u.voice = v;
    u.rate = slow || L.slow ? 0.6 : 0.9;
    speechSynthesis.speak(u);
  } catch (e) {}
}
function voiceOptions() {
  const list = enVoices(), cur = bestVoice();
  if (!list.length) return `<option>Inglizcha ovoz topilmadi</option>`;
  return list.map((v, i) => `<option value="${esc(v.name)}" ${cur && v.name === cur.name ? 'selected' : ''}>${i === 0 ? '★ ' : ''}${esc(v.name)} (${esc(v.lang)})</option>`).join('');
}
const prHTML = p => esc(p).split(/([\s-]+)/).map(t => /[A-Z]/.test(t) && t === t.toUpperCase() ? `<b class="st">${t}</b>` : t).join('');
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
  if (!backend) { app.innerHTML = `<p class="empty">Yuklanmoqda…</p>`; return; }
  if (!me) { app.innerHTML = authPage(); return; }
  if (!me.profile) { app.innerHTML = profilePage(); return; }
  if (view.page === 'admin') {
    if (!isAdmin()) { location.hash = ''; return; }
    app.innerHTML = adminPage(); if (!admin.users && !admin.loading) loadAdmin(); return;
  }
  app.innerHTML = view.page === 'unit' ? unitPage() : homePage();
  const q = $('#q'); if (q) q.addEventListener('input', () => { $('#res').innerHTML = search(q.value); });
}

const demoBar = () => backend.demo ? `<div class="demo"><div class="wrap">🧪 DEMO rejim — ma'lumotlar faqat shu brauzerda, email yuborilmaydi.</div></div>` : '';
function appbar(left, right = '') {
  const initials = me && me.profile ? (me.profile.firstName[0] || '') + (me.profile.lastName[0] || '') : '?';
  return `<div class="appbar"><div class="wrap">${left}${right}
    <button class="ib" data-act="settings" aria-label="Sozlamalar">⚙️</button>
    <button class="ib" data-act="menu" aria-label="Menyu" aria-expanded="false">${esc(initials.toUpperCase())} ▾</button>
  </div></div>${demoBar()}`;
}

// ----- auth pages -----
function authPage() {
  const msg = authMsg ? `<div class="msg ${authMsg.ok ? 'ok' : 'err'}">${authMsg.html}</div>` : '';
  const tabs = authMode === 'forgot' ? '' : `<div class="switch" role="tablist">
      <button role="tab" data-auth="login" aria-selected="${authMode === 'login'}">Kirish</button>
      <button role="tab" data-auth="register" aria-selected="${authMode === 'register'}">Ro'yxatdan o'tish</button></div>`;
  let form;
  if (authMode === 'register') form = `<form class="form" id="f-register" novalidate>
      <h2>Ro'yxatdan o'tish</h2>${tabs}${msg}
      <div class="two"><label>Ism<input name="first" autocomplete="given-name" required maxlength="40"></label>
      <label>Familiya<input name="last" autocomplete="family-name" required maxlength="40"></label></div>
      <label>Email<input name="email" type="email" autocomplete="email" inputmode="email" required></label>
      <button class="btn or" type="submit">Ro'yxatdan o'tish</button>
      <p class="hint">Emailingizga parol o'rnatish havolasi keladi. Xat kelmasa, «Spam» papkasini tekshiring.</p></form>`;
  else if (authMode === 'forgot') form = `<form class="form" id="f-forgot" novalidate>
      <h2>Parolni tiklash</h2>${msg}
      <label>Email<input name="email" type="email" autocomplete="email" inputmode="email" required></label>
      <button class="btn or" type="submit">Havolani yuborish</button>
      <button class="link" type="button" data-auth="login">← Kirishga qaytish</button></form>`;
  else form = `<form class="form" id="f-login" novalidate>
      <h2>Kirish</h2>${tabs}${msg}
      <label>Email<input name="email" type="email" autocomplete="email" inputmode="email" required></label>
      <label>Parol<input name="pass" type="password" autocomplete="current-password" required></label>
      <button class="btn or" type="submit">Kirish</button>
      <button class="link" type="button" data-auth="forgot">Parolni unutdingizmi?</button>
      ${backend.demo ? `<p class="hint">Demo: admin — <b>${esc(ADMINS[0] || 'admin@demo.uz')}</b> / <b>admin123</b>; o'quvchi — <b>aziz.karimov@mail.uz</b> / <b>demo123</b></p>` : ''}</form>`;
  return `${demoBar()}<div class="auth">
    <section class="auth-art"><h1>${esc(CFG.title || 'English Vocabulary')}</h1>
      <p>Ingliz tili so'zlarini o'rganing: 3 daraja, 72 unit, 1440 so'z. Talaffuz, kartochkalar va mashqlar.</p>
      <div class="stickers"><span>🍎 apple</span><span>🏫 school</span><span>✈️ travel</span><span>🌍 environment</span><span>🎉 celebrate</span></div></section>
    <section class="auth-form">${form}</section></div>`;
}
function profilePage() {
  return `${demoBar()}<div class="auth-form" style="min-height:100dvh"><form class="form" id="f-profile">
    <h2>Ism-familiyangizni kiriting</h2><p class="hint">${esc(me.email)}</p>
    <div class="two"><label>Ism<input name="first" required maxlength="40"></label><label>Familiya<input name="last" required maxlength="40"></label></div>
    <button class="btn or">Saqlash</button><button class="link" type="button" data-act="logout">Chiqish</button></form></div>`;
}
const AUTH_ERR = {
  'auth/email-already-in-use': "Bu email allaqachon ro'yxatdan o'tgan. «Kirish» yoki «Parolni unutdingizmi?» dan foydalaning.",
  'auth/invalid-email': "Email noto'g'ri yozilgan.",
  'auth/invalid-credential': "Email yoki parol noto'g'ri.",
  'auth/wrong-password': "Email yoki parol noto'g'ri.",
  'auth/user-not-found': "Email yoki parol noto'g'ri.",
  'auth/too-many-requests': "Juda ko'p urinish. Birozdan keyin qayta urinib ko'ring.",
  'auth/network-request-failed': "Internet aloqasi yo'q.",
  'permission-denied': "Ruxsat yo'q. firestore.rules sozlamalarini tekshiring."
};
const errText = e => AUTH_ERR[e && e.code] || ('Xatolik: ' + esc((e && (e.code || e.message)) || e));
const emailOk = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

async function onSubmit(form) {
  const f = Object.fromEntries(new FormData(form));
  const btn = form.querySelector('[type=submit],button.or'); if (btn) btn.disabled = true;
  try {
    if (form.id === 'f-register') {
      const firstName = (f.first || '').trim(), lastName = (f.last || '').trim(), email = (f.email || '').trim().toLowerCase();
      if (!firstName || !lastName) throw { code: 'x', message: 'Ism va familiyani kiriting.' };
      if (!emailOk(email)) throw { code: 'auth/invalid-email' };
      registering = true;
      const r = await backend.register({ firstName, lastName, email });
      registering = false;
      authMode = 'login';
      authMsg = { ok: true, html: r.emailSent
        ? `✅ Ro'yxatdan o'tdingiz! <b>${esc(email)}</b> manziliga parol o'rnatish havolasi yuborildi. Havolani ochib parol o'ylab toping, keyin shu yerda kiring.`
        : `✅ Ro'yxatdan o'tdingiz! (Demo: haqiqiy saytda parol havolasi emailga keladi.) Parolingiz: <b>${esc(r.demoPassword)}</b>` };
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
      authMsg = { ok: true, html: r.emailSent ? `✅ Agar bu email ro'yxatdan o'tgan bo'lsa, unga yangi parol o'rnatish havolasi yuborildi.`
        : (r.demoPassword ? `✅ Demo: yangi parolingiz <b>${esc(r.demoPassword)}</b>` : `Bu email topilmadi (demo).`) };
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
    <h1>Salom, ${esc(name)}! 👋</h1>
    <p>English – O'zbekcha – Русский · 3 daraja · 1440 so'z</p>
    <div class="levels" role="tablist">${LEVELS.map(([c, n, uz]) =>
      `<button class="lvl" role="tab" data-level="${c}" aria-selected="${c === LV}"><b>${n}</b><small><span class="uzn">${uz} · </span>${totalLearned(c)}/480</small></button>`).join('')}</div>
    <div class="stats"><div class="bar"><i style="width:${t / 480 * 100}%"></i></div><b>${esc(ALL[LV].name)}: ${t} / 480 so'z o'rganildi</b></div>
  </div></header>
  <main class="wrap">
    <div class="search"><input id="q" type="search" placeholder="So'z qidirish / Search / Поиск" autocomplete="off" aria-label="Search"></div>
    <div id="res"></div>
    <div class="grid">${ALL[LV].units.map(u => {
      const l = learnedIn(u.n, LV), b = P.best[bkey(u.n, LV)];
      return `<button class="tile" data-go="${u.n}"><span class="no">${u.n}</span><span class="em">${esc(u.words[0].pic)}</span>
        <b>${esc(u.en)}</b><small>${esc(u.uz)} · ${esc(u.ru)}</small>
        <span class="mini"><span class="bar"><i style="width:${l / 20 * 100}%"></i></span>${l}/20${b != null ? ` · <span class="star">★</span> ${b}/15` : ''}</span></button>`;
    }).join('')}</div>
  </main>
  <footer class="wrap">⚙️ — ovoz sozlamalari va o'qilish qoidalari. Natijalaringiz o'qituvchingizga ko'rinadi.</footer>`;
}
function search(q) {
  q = norm(q); if (q.length < 2) return '';
  const hits = [];
  for (const [lv] of LEVELS) for (const u of ALL[lv].units) u.words.forEach(w => { if ([w.en, w.uz, w.ru].some(x => norm(x).includes(q))) hits.push([u, w, lv]); });
  if (!hits.length) return `<p class="hint">Hech narsa topilmadi.</p>`;
  return `<div class="results">${hits.slice(0, 15).map(([u, w, lv]) =>
    `<a href="#${uhash(u.n, lv)}"><span style="font-size:26px">${esc(w.pic)}</span><span><b>${esc(w.en)}</b> — ${esc(w.uz)} · ${esc(w.ru)}</span><span class="hint">${esc(ALL[lv].name)} · ${u.n}</span></a>`).join('')}</div>`;
}
function unitPage() {
  const u = ALL[LV].units[view.unit - 1];
  return `${appbar(`<a class="ib" href="#level-${LV}" aria-label="Barcha unitlar">← Unitlar</a><span class="crumb"><span class="lv">${esc(ALL[LV].name)}</span>Unit ${u.n}/24</span>`)}
  <div class="uhead"><div class="wrap">
    <button class="ib" data-go="${u.n - 1}" ${u.n === 1 ? 'disabled' : ''} aria-label="Oldingi unit">‹</button>
    <h2>${u.n}. ${esc(u.en)}<small>${esc(u.uz)} · ${esc(u.ru)} · ${learnedIn(u.n, LV)}/20 o'rganildi</small></h2>
    <button class="ib" data-go="${u.n + 1}" ${u.n === 24 ? 'disabled' : ''} aria-label="Keyingi unit">›</button>
  </div></div>
  <main class="wrap">
    <div class="tabs" role="tablist">${[['words', "📋 So'zlar"], ['cards', '🃏 Kartalar'], ['ex', '✏️ Mashqlar']].map(([k, l]) =>
      `<button class="tab" role="tab" data-tab="${k}" aria-selected="${view.tab === k}">${l}</button>`).join('')}</div>
    <div id="pane">${view.tab === 'words' ? words(u) : view.tab === 'cards' ? cards(u) : exercises(u)}</div>
  </main>`;
}
function words(u) {
  const cols = [['pr', "O'qilishi"], ['uz', "O'zbekcha"], ['ru', 'Русский'], ['ex', 'Example']];
  const cls = cols.filter(([k]) => L.hide[k]).map(([k]) => 'hide-' + k).join(' ');
  return `<div class="chips">Ko'rsatish:${cols.map(([k, l]) => `<button class="chip" data-col="${k}" aria-pressed="${!L.hide[k]}">${l}</button>`).join('')}</div>
  <div class="${cls}"><table class="w"><thead><tr><th></th><th>English</th><th class="pr">O'qilishi</th><th class="uz">O'zbekcha</th><th class="ru">Русский</th><th class="ex">Example</th></tr></thead>
  <tbody>${u.words.map((w, i) => `<tr class="${P.learned[key(u.n, i, LV)] ? 'learned' : ''}">
    <td class="pic">${esc(w.pic)}</td>
    <td class="en"><span class="t">${esc(w.en)}</span><button class="say" data-say="${esc(w.en)}" aria-label="Tinglash: ${esc(w.en)}">🔊</button><a class="say gt" href="${gt(w.en)}" target="_blank" rel="noopener" aria-label="Google Translate">G</a></td>
    <td class="pr">${prHTML(w.pr)}</td><td class="uz">${esc(w.uz)}</td><td class="ru">${esc(w.ru)}</td>
    <td class="ex"><span>${esc(w.ex)}</span><button class="say" data-say="${esc(w.ex)}" aria-label="Gapni tinglash">🔊</button></td></tr>`).join('')}
  </tbody></table></div>`;
}
function cards(u) {
  if (!view.order) view.order = u.words.map((_, i) => i);
  const i = view.order[view.card], w = u.words[i], en = view.dir === 'en';
  const front = en ? `<span class="big">${esc(w.pic)}</span><span class="word">${esc(w.en)}</span><span class="sub">Bosing — tarjimasini ko'ring</span>`
    : `<span class="word">${esc(w.uz)}</span><span class="sub">${esc(w.ru)}</span><span class="sub">Inglizchasini ayting, keyin bosing</span>`;
  const back = `<span class="big" style="font-size:44px">${esc(w.pic)}</span>
    ${en ? `<span class="uz">${esc(w.uz)}</span><span class="ru">${esc(w.ru)}</span>` : `<span class="word">${esc(w.en)}</span>`}
    <span class="pr">[${prHTML(w.pr)}]</span><span class="hint">${esc(w.ex)}</span>`;
  return `<div class="fc">
    <div class="row" style="justify-content:center"><button class="chip" data-dir="en" aria-pressed="${en}">EN → UZ</button>
      <button class="chip" data-dir="uz" aria-pressed="${!en}">UZ → EN</button><button class="chip" data-act="shuffle">🔀 Aralashtirish</button></div>
    <button class="card ${view.flip ? 'flip' : ''}" data-act="flip" aria-label="Kartani aylantirish"><div class="in">
      <div class="face front">${front}</div><div class="face back">${back}</div></div></button>
    <div class="hint">${view.card + 1} / 20 · ${P.learned[key(u.n, i, LV)] ? "✓ o'rganilgan" : "hali o'rganilmagan"}</div>
    <div class="fc-know"><button class="btn no" data-know="0">✗ Bilmayman</button><button class="btn ok" data-know="1">✓ Bilaman</button></div>
    <div class="fc-nav"><button class="btn" data-card="-1">‹ Oldingi</button><button class="btn" data-say="${esc(w.en)}">🔊</button>
      <button class="btn" data-sayslow="${esc(w.en)}">🐢 Sekin</button><button class="btn" data-card="1">Keyingi ›</button></div>
  </div>`;
}
function exercises(u) {
  const Lt = 'abcde', b = P.best[bkey(u.n, LV)];
  return `<div class="ex-box"><h3>A. Match the English word with the Uzbek word.</h3>
    <div class="match"><div>${u.A.left.map((w, i) => `<div class="q" data-a="${i}"><span class="n">${i + 1}.</span><b>${esc(w)}</b>
      <select aria-label="Javob ${i + 1}"><option value="">—</option>${Lt.split('').map(l => `<option>${l}</option>`).join('')}</select><span class="fix"></span></div>`).join('')}</div>
    <ul class="right-list">${u.A.right.map((w, i) => `<li><b>${Lt[i]})</b> ${esc(w)}</li>`).join('')}</ul></div></div>
  <div class="ex-box"><h3>B. Complete the sentences.</h3><div class="bank">${u.B.bank.map(w => `<span>${esc(w)}</span>`).join('')}</div>
    ${u.B.items.map((it, i) => `<div class="q" data-b="${i}"><span class="n">${i + 1}.</span>${esc(it.s).replace('_____', `<input aria-label="Bo'sh joy ${i + 1}" autocomplete="off" autocapitalize="off" spellcheck="false">`)}<span class="fix"></span></div>`).join('')}</div>
  <div class="ex-box"><h3>C. Write in English.</h3>
    ${u.C.map((it, i) => `<div class="q" data-c="${i}"><span class="n">${i + 1}.</span><b>${esc(it.q)}</b> — <input aria-label="Inglizcha" autocomplete="off" autocapitalize="off" spellcheck="false"><span class="fix"></span></div>`).join('')}</div>
  <div class="row" style="margin-bottom:40px">
    <button class="btn or" data-act="check">✓ Tekshirish</button><button class="btn" data-act="show">Javoblar</button><button class="btn" data-act="reset">↺ Qaytadan</button>
    <span class="score" id="score">${b != null ? `Eng yaxshi natija: ${b}/15` : ''}</span></div>`;
}
function check(show) {
  const u = ALL[LV].units[view.unit - 1]; let ok = 0;
  const mark = (el, good, ans) => { el.classList.toggle('good', good); el.classList.toggle('wrong', !good);
    el.querySelector('.fix').textContent = good ? ' ✓' : (show ? ' → ' + ans : ''); if (good) ok++; };
  document.querySelectorAll('[data-a]').forEach(el => { const i = +el.dataset.a, s = el.querySelector('select'); if (show) s.value = u.A.ans[i]; mark(el, s.value === u.A.ans[i], u.A.ans[i]); });
  document.querySelectorAll('[data-b]').forEach(el => { const it = u.B.items[+el.dataset.b], inp = el.querySelector('input'); if (show) inp.value = it.a; mark(el, norm(inp.value) === norm(it.a), it.a); });
  document.querySelectorAll('[data-c]').forEach(el => { const it = u.C[+el.dataset.c], inp = el.querySelector('input'); if (show) inp.value = it.a;
    const okSet = u.words.filter(w => w[it.lang] === it.q).map(w => norm(base(w.en))); mark(el, okSet.includes(norm(inp.value)), it.a); });
  if (show) { $('#score').textContent = "Javoblar ko'rsatildi"; return; }
  const k = bkey(u.n, LV);
  if (ok > (P.best[k] ?? -1)) { P.best[k] = ok; scheduleSave(); }
  $('#score').textContent = `${ok}/15 ${ok === 15 ? '🎉 Barakalla!' : ok >= 11 ? '👍 Yaxshi!' : "— yana urinib ko'ring"}`;
}

// ----- settings sheet & menu -----
function openSettings() {
  const m = $('#modal');
  m.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="Sozlamalar">
    <button class="btn sm x" data-act="close">✕</button><h2>⚙️ Sozlamalar</h2>
    <div class="sound"><label for="voice">🔊 Ovoz:</label><select id="voice">${voiceOptions()}</select></div>
    <div class="row"><button class="chip" data-act="slow" aria-pressed="${!!L.slow}">🐢 Sekin o'qish</button>
      <button class="chip" data-say="Hello! How are you? My name is Ali.">▶ Sinab ko'rish</button></div>
    <p class="hint">★ — shu qurilmadagi eng tabiiy ovoz. Chrome'da «Google US English» eng yaxshisi. Talaffuz noto'g'ri chiqsa, so'z yonidagi <b style="color:var(--blue)">G</b> tugmasi uni Google Translate'da ochadi.</p>
    <div class="rules"><h3 style="margin:16px 0 4px">📖 O'qilishi qoidalari</h3><p class="hint">Amerika talaffuzi, o'zbek lotin harflarida.</p>
      <dl>${RULES.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div>
    ${backend.demo ? `<button class="btn sm" data-act="reset-demo">🧪 Demo ma'lumotlarini tozalash</button>` : ''}
  </div>`;
  m.hidden = false; loadVoices();
}
function toggleMenu(btn) {
  const old = $('.menu'); if (old) { old.remove(); btn && btn.setAttribute('aria-expanded', 'false'); return; }
  const div = document.createElement('div'); div.className = 'menu';
  div.innerHTML = `<div class="who"><b>${esc(me.profile.firstName)} ${esc(me.profile.lastName)}</b><small>${esc(me.email)}</small></div>
    ${view.page === 'admin' ? `<a href="#level-${LV}">📘 O'quv sahifasi</a>` : ''}
    ${isAdmin() && view.page !== 'admin' ? `<a href="#admin">🛠️ Admin panel</a>` : ''}
    <button data-act="settings">⚙️ Sozlamalar</button><button data-act="logout">🚪 Chiqish</button>`;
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
