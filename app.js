import { createBackend } from './backend.js';

const CFG = window.APP_CONFIG || {};
const ALL = window.ALL;
const ADMINS = (CFG.adminEmails || []).map(e => e.toLowerCase().trim());
const LEVELS = [['b', 'Beginner', "Boshlang'ich", 'Начальный'], ['e', 'Elementary', 'Elementar', 'Элементарный'], ['p', 'Pre-Intermediate', "O'rta darajadan oldingi", 'Ниже среднего'], ['i', 'Intermediate', "O'rta", 'Средний']];
const UNITS = lv => ALL[lv].units.length;          // 30 units in every level
const WORDS = lv => UNITS(lv) * 20, POINTS = lv => UNITS(lv) * 15;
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
let P = { learned: {}, ex: {}, g: {} };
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
  try { await backend.saveProgress(me.uid, { learned: P.learned, ex: P.ex, g: P.g }); }
  catch (e) { dirty = true; toast(T("Saqlab bo'lmadi. Internetni tekshiring.", 'Не удалось сохранить. Проверьте интернет.')); return; }
  if (gDirty && me.profile && !isAdmin()) { gDirty = false; backend.saveBoard(me.uid, boardRow()).catch(() => {}); }
}
addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

// ---------- progress helpers ----------
const pre = lv => lv === 'b' ? '' : lv;
const key = (u, i, lv) => pre(lv) + u + ':' + i;
const bkey = (n, lv) => pre(lv) + n;
const lvOfKey = k => /^[epic]/.test(k) ? k[0] : 'b';
// Only exercise results from the new system (ex) count; old 'best' scores are ignored.
function stats(learned = {}, ex = {}) {
  const r = {}; let W = 0, X = 0, TW = 0, TX = 0, N = 0, S = 0;
  for (const [lv] of LEVELS) r[lv] = { w: 0, x: 0, n: 0, s: 0 };
  for (const k in learned) if (learned[k] && r[lvOfKey(k)]) r[lvOfKey(k)].w++;
  for (const k in ex) { const e = ex[k] || {}, o = r[lvOfKey(k)]; if (!o) continue; o.x += +e.b || 0; o.n += +e.n || 0; o.s += +e.s || 0; }
  for (const [lv] of LEVELS) {
    const o = r[lv]; o.pct = Math.round((o.w / WORDS(lv) + o.x / POINTS(lv)) / 2 * 100); o.xpct = Math.round(o.x / POINTS(lv) * 100);
    W += o.w; X += o.x; TW += WORDS(lv); TX += POINTS(lv); N += o.n; S += o.s;
  }
  r.all = { w: W, x: X, n: N, s: S, pct: Math.round((W / TW + X / TX) / 2 * 100) };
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
function speak(text, slow, onend) {
  text = SAY[text] || text;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text), v = bestVoice();
    if (onend) { let fired = false; const f = () => { if (!fired) { fired = true; onend(); } }; u.onend = f; u.onerror = f; setTimeout(f, 1500 + text.length * 120); }
    if (!v && !speak.warned) { speak.warned = true; toast(T("Bu brauzerda inglizcha ovoz yo'q — talaffuz noto'g'ri chiqadi. Saytni Google Chrome yoki Microsoft Edge'da oching.", 'В этом браузере нет английского голоса — произношение будет неверным. Откройте сайт в Google Chrome или Microsoft Edge.')); }
    u.lang = v ? v.lang : 'en-US'; if (v) u.voice = v;
    u.rate = slow || L.slow ? 0.6 : 0.9;
    speechSynthesis.speak(u);
  } catch (e) { if (onend) setTimeout(onend, 300); }
}
// ----- sound effects (Duolingo-style), synthesised with Web Audio — no files to download -----
let actx = null, sfxBus = null, okRun = 0;
function sfxInit() {
  actx = new (window.AudioContext || window.webkitAudioContext)();
  const comp = actx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 4;
  const master = actx.createGain(); master.gain.value = 0.9;
  // small "room": a short reverb made from decaying noise, mixed in softly
  const len = Math.floor(actx.sampleRate * 0.9), ir = actx.createBuffer(2, len, actx.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
  const verb = actx.createConvolver(); verb.buffer = ir; const wet = actx.createGain(); wet.gain.value = 0.22;
  const dry = actx.createGain(); dry.gain.value = 1;
  dry.connect(comp); dry.connect(verb); verb.connect(wet).connect(comp); comp.connect(master).connect(actx.destination);
  sfxBus = dry;
}
// a bell / marimba-like note: a few partials that fade at different speeds
function note(f, at, dur = 0.5, vol = 0.22, kind = 'bell') {
  const t = actx.currentTime + 0.02 + at;
  const parts = kind === 'bell' ? [[1, 1, 1], [2, 0.42, 0.55], [3, 0.16, 0.35], [4.2, 0.08, 0.2]]
    : kind === 'soft' ? [[1, 1, 1], [2, 0.18, 0.5]]
    : [[1, 1, 1], [3, 0.12, 0.4]]; // 'wood'
  parts.forEach(([m, g, d]) => {
    const o = actx.createOscillator(), v = actx.createGain();
    o.type = kind === 'wood' && m === 1 ? 'triangle' : 'sine'; o.frequency.setValueAtTime(f * m, t);
    if (kind === 'wood') o.frequency.exponentialRampToValueAtTime(f * m * 0.94, t + dur);
    v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(vol * g, t + 0.008);
    v.gain.exponentialRampToValueAtTime(0.0001, t + dur * d);
    o.connect(v).connect(sfxBus); o.start(t); o.stop(t + dur * d + 0.05);
  });
}
function sfx(kind) {
  if (L.sfx === false) return;
  try {
    if (!actx) sfxInit();
    if (actx.state === 'suspended') actx.resume();
    if (kind === 'ok') {
      // bright rising "ding-ding!"; each correct answer in a row lifts it a little (up to 4 steps)
      const k = Math.pow(2, Math.min(okRun, 4) * 2 / 12); okRun++;
      note(1046.5 * k, 0, 0.35, 0.2); note(1568 * k, 0.085, 0.7, 0.22); note(2093 * k, 0.085, 0.5, 0.06, 'soft');
    } else if (kind === 'bad') {
      okRun = 0; // soft, low "bonk-bonk" — clear but not harsh
      note(311, 0, 0.3, 0.26, 'wood'); note(233, 0.13, 0.45, 0.26, 'wood');
    } else if (kind === 'done') {
      okRun = 0; // cheerful fanfare: rising arpeggio, then a shimmering chord
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => note(f, i * 0.09, 0.5, 0.18));
      [1046.5, 1318.5, 1568, 2093].forEach(f => note(f, 0.42, 1.4, 0.11));
      [2637, 3136, 3951].forEach((f, i) => note(f, 0.55 + i * 0.07, 0.6, 0.04, 'soft'));
    } else if (kind === 'fail') {
      okRun = 0; // gentle "wah-wah-waaah"
      [392, 370, 349.2].forEach((f, i) => note(f, i * 0.22, 0.5, 0.18, 'soft')); note(293.7, 0.66, 1.1, 0.2, 'soft');
    } else if (kind === 'tap') note(880, 0, 0.12, 0.08, 'soft');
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
const isWordLv = lv => LEVELS.some(([c]) => c === lv);
let LV = isWordLv(L.level) ? L.level : 'b';
let GLV = LV;   // level shown on the game path (can also be 'c' = collocations)
let view = { page: 'home', unit: 0, tab: 'words', card: 0, flip: false, order: null, dir: 'en' };
let authMode = 'login', authMsg = null;
let admin = { tab: 'students', users: null, logins: null, q: '', sort: 'lastLogin', dir: -1, plv: 'b', loading: false };
const uhash = (n, lv = LV) => (lv === 'b' ? '' : lv + '-') + 'unit-' + n;
const setLevel = lv => { LV = isWordLv(lv) ? lv : 'b'; GLV = LV; L.level = LV; saveLocal(); };

function route() {
  const h = location.hash;
  const m = h.match(/^#(?:([epi])-)?unit-(\d+)$/), lm = h.match(/^#level-([bepi])$/), am = h.match(/^#admin(?:-(progress|activity))?$/);
  if (view.page === 'speakt' && !/^#speak-\d+$/.test(h)) spStop();
  if (h === '#game') { if (view.page !== 'play') view.page = 'game'; }
  else if (h === '#board') { view.page = 'board'; board = null; }
  else if (h === '#me') { view.page = 'me'; }
  else if (h === '#col') { view.page = 'col'; }
  else if (/^#col-\d+$/.test(h)) { view.page = 'colt'; view.ct = Math.min(COLN, Math.max(1, +h.slice(5))); }
  else if (h === '#speak') { view.page = 'speak'; }
  else if (/^#speak-\d+$/.test(h)) { const n = Math.min(SPN, Math.max(1, +h.slice(7))); if (view.page !== 'speakt' || view.sp !== n) { view.stab = 'ph'; view.rp = null; view.heard = {}; } view.page = 'speakt'; view.sp = n; }
  else if (am) { view.page = 'admin'; admin.tab = am[1] || 'students'; }
  else if (m) {
    const lv = m[1] || 'b', n = Math.min(UNITS(lv), Math.max(1, +m[2]));
    if (view.page !== 'unit' || view.unit !== n || lv !== LV) view = { ...view, page: 'unit', unit: n, tab: 'words', card: 0, flip: false, order: null, v: null };
    setLevel(lv);
  } else { view.page = 'home'; view.unit = 0; if (lm) setLevel(lm[1]); }
  render(); scrollTo(0, 0);
}
addEventListener('hashchange', route);

// ---------- rendering ----------
const TH = { speak: 'spk', speakt: 'spk', col: 'col', colt: 'col', game: 'game', board: 'game' };
const THC = { spk: '#0f766e', col: '#6d28d9', game: '#3aa002' };
function setTheme() {
  const th = TH[view.page] || '';
  if (th) document.body.dataset.th = th; else delete document.body.dataset.th;
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = THC[th] || '#f26b1d';
}
function render() {
  const app = $('#app'); delete document.body.dataset.th;
  if (!backend) { app.innerHTML = `<p class="empty">${T('Yuklanmoqda…', 'Загрузка…')}</p>`; return; }
  if (!me) { app.innerHTML = authPage(); return; }
  if (!me.profile) { app.innerHTML = profilePage(); return; }
  if (view.page === 'admin') {
    if (!isAdmin()) { location.hash = ''; return; }
    delete document.body.dataset.th; app.innerHTML = shell(adminPage()); if (!admin.users && !admin.loading) loadAdmin(); return;
  }
  if (view.page !== 'play') { clearInterval(startPlay.timer); G = null; }
  if (view.page === 'play') { delete document.body.dataset.th; app.innerHTML = playPage(); return; }
  app.innerHTML = shell(view.page === 'unit' ? unitPage() : view.page === 'game' ? gamePage() : view.page === 'board' ? boardPage() : view.page === 'me' ? mePage() : view.page === 'col' ? colPage() : view.page === 'colt' ? colTopicPage(view.ct) : view.page === 'speak' ? speakPage() : view.page === 'speakt' ? speakLessonPage(view.sp) : homePage());
  setTheme();
  const q = $('#q'); if (q) q.addEventListener('input', () => { $('#res').innerHTML = search(q.value); });
  const cq = $('#cq'); if (cq) cq.addEventListener('input', () => { $('#cres').innerHTML = colSearch(cq.value); });
}

const demoBar = () => backend.demo ? `<div class="demo"><div class="wrap">🧪 ${T("DEMO rejim — ma'lumotlar faqat shu brauzerda, email yuborilmaydi.", 'ДЕМО-режим — данные только в этом браузере, письма не отправляются.')}</div></div>` : '';
function appbar(left, right = '') {
  const initials = me && me.profile ? (me.profile.firstName[0] || '') + (me.profile.lastName[0] || '') : '?';
  return `<div class="appbar"><div class="wrap">${left}${right}
    ${langBtn('ib')}
  </div></div>${demoBar()}`;
}

// ----- PWA: install as an app -----
let installEvt = null;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = () => /android/i.test(navigator.userAgent);
const canInstall = () => !isStandalone() && (!!installEvt || isIOS() || isAndroid());
const installHidden = () => { try { return +localStorage.getItem('evb-noinstall') > Date.now(); } catch (e) { return false; } };
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (backend) render(); });
addEventListener('appinstalled', () => { installEvt = null; toast(T("✅ Ilova o'rnatildi! Endi uni telefon ekranidan oching.", '✅ Приложение установлено! Открывайте его с экрана телефона.')); if (backend) render(); });
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
}
async function doInstall() {
  // Chrome may announce "installable" a few seconds after the page loads: wait up to 3 s
  if (!installEvt && isAndroid()) {
    toast(T('⏳ Tekshirilmoqda…', '⏳ Проверяем…'));
    for (let k = 0; k < 15 && !installEvt; k++) await new Promise(r => setTimeout(r, 200));
  }
  if (installEvt) {
    installEvt.prompt();
    try { await installEvt.userChoice; } catch (e) {}
    installEvt = null; render(); return;
  }
  const m = $('#modal');
  m.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><button class="btn sm x" data-act="close">✕</button>
    <h2>📱 ${T("Telefonga o'rnatish", 'Установка на телефон')}</h2>
    ${isIOS() ? `<ol class="isteps">
      <li>${T('Saytni <b>Safari</b> brauzerida oching.', 'Откройте сайт в браузере <b>Safari</b>.')}</li>
      <li>${T('Pastdagi <b>«Ulashish»</b> tugmasini bosing', 'Нажмите кнопку <b>«Поделиться»</b> внизу')} <span class="ios-share">⬆︎</span></li>
      <li>${T("Ro'yxatdan <b>«На экран „Домой“»</b> yoki <b>«Add to Home Screen»</b> ni tanlang.", 'Выберите <b>«На экран „Домой“»</b> (Add to Home Screen).')}</li>
      <li>${T('<b>«Добавить» / «Add»</b> ni bosing — ekraningizda 📘 belgisi paydo bo\'ladi.', 'Нажмите <b>«Добавить»</b> — на экране появится значок 📘.')}</li></ol>`
    : isAndroid() ? `<p>${T("Sayt Telegram yoki Google ilovasi <b>ichida</b> ochilgan bo'lsa (tepada <b>✕</b> belgisi bor), u yerdan o'rnatib bo'lmaydi. Avval saytni <b>Chrome</b>'da oching:", 'Если сайт открыт <b>внутри</b> Telegram или приложения Google (вверху есть <b>✕</b>), установить оттуда нельзя. Сначала откройте сайт в <b>Chrome</b>:')}</p>
      <a class="btn or big" href="intent://${location.host}${location.pathname}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(location.origin + location.pathname)};end">🌐 ${T("Chrome'da ochish", 'Открыть в Chrome')}</a>
      <p class="hint" style="margin-top:14px">${T("Chrome'da sayt ochilgach, «📱 O'rnatish» ni yana bosing. Agar baribir shu oyna chiqsa:", 'Когда сайт откроется в Chrome, снова нажмите «📱 Установить». Если опять появилось это окно:')}</p>
      <ol class="isteps">
      <li>${T("Chrome'ning yuqori o'ng burchagidagi <b>⋮</b> tugmasini bosing.", 'Нажмите <b>⋮</b> в правом верхнем углу Chrome.')}</li>
      <li>${T("<b>«Установить приложение»</b> yoki <b>«Добавить на гл. экран»</b> → <b>«Установить»</b> ni tanlang.", 'Выберите <b>«Установить приложение»</b> или <b>«Добавить на гл. экран»</b> → <b>«Установить»</b>.')}</li></ol>
      <button class="link" data-act="copylink">📋 ${T('Havolani nusxalash', 'Скопировать ссылку')}</button>`
    : `<p>${T("Brauzer menyusini (⋮) oching va <b>«Ilovani o'rnatish»</b> yoki <b>«Bosh ekranga qo'shish»</b> ni tanlang. Chrome yoki Edge'da ishlaydi.", 'Откройте меню браузера (⋮) и выберите <b>«Установить приложение»</b> или <b>«Добавить на главный экран»</b>. Работает в Chrome и Edge.')}</p>`}
    </div>`;
  m.hidden = false;
}
const installBanner = () => canInstall() && !installHidden() ? `<div class="ibanner"><img src="icon-192.png" alt="" width="48" height="48">
  <span><b>${T("Ilovani o'rnating", 'Установите приложение')}</b><small>${T("Telefon ekranidan bir bosishda oching — xuddi ilovadek", 'Открывайте одним нажатием с экрана — как приложение')}</small></span>
  <button class="btn or sm" data-act="install">${T("O'rnatish", 'Установить')}</button><button class="ix" data-act="noinstall" aria-label="${T('Yopish', 'Закрыть')}">✕</button></div>` : '';

// ----- navigation: left sidebar (computer) + bottom tab bar (phone) -----
function navActive() {
  const p = view.page;
  return p === 'unit' || p === 'home' ? 'home' : p === 'admin' ? 'admin-' + admin.tab : p === 'colt' ? 'col' : p === 'speakt' ? 'speak' : p;
}
function sideNav() {
  const a = navActive(), due = dueWords().length, s = stats(P.learned, P.ex), g = P.g, t = todayXP(g);
  const on = k => a === k ? ' on' : '';
  const badge = due ? `<em>${due > 99 ? '99+' : due}</em>` : '';
  return `<nav class="side" aria-label="${T('Menyu', 'Меню')}">
    <a class="sbrand" href="#level-${LV}">📘 <span>${esc(CFG.title || 'EnglishUp')}</span></a>
    <a class="si${on('home')}" href="#level-${LV}"><i>🏠</i>${T('Unitlar', 'Юниты')}</a>
    <a class="si${on('col')}" href="#col"><i>🧩</i>Collocations</a>
    <a class="si${on('speak')}" href="#speak"><i>🎤</i>Speaking</a>
    <a class="si${on('game')}" href="#game"><i>🎮</i>${T("O'yin", 'Игра')}</a>
    <button class="si" data-gact="review"><i>🔁</i>${T('Takrorlash', 'Повторение')}${badge}</button>
    <button class="si" data-gact="speed"><i>⏱️</i>${T("Tezlik o'yini", 'Игра на скорость')}</button>
    <a class="si${on('board')}" href="#board"><i>🏆</i>${T('Reyting', 'Рейтинг')}</a>
    <a class="si${on('me')}" href="#me"><i>📊</i>${T('Mening natijalarim', 'Мои результаты')}</a>
    <div class="sh">${T('Darajalar', 'Уровни')}</div>
    ${LEVELS.map(([c, n]) => `<button class="si lv${LV === c && a === 'home' ? ' on' : ''}" data-level="${c}"><i class="dot${LV === c ? ' cur' : ''}"></i>${n}<small>${s[c].pct}%</small></button>`).join('')}
    ${isAdmin() ? `<div class="sh">Admin</div>
      <a class="si${on('admin-students')}" href="#admin"><i>👥</i>O'quvchilar</a>
      <a class="si${on('admin-progress')}" href="#admin-progress"><i>📈</i>Progress</a>
      <a class="si${on('admin-activity')}" href="#admin-activity"><i>🕒</i>Faollik</a>` : ''}
    <div class="sh"></div>
    ${canInstall() ? `<button class="si inst" data-act="install"><i>📱</i>${T("Ilovani o'rnatish", 'Установить приложение')}</button>` : ''}
    <button class="si" data-act="settings"><i>⚙️</i>${T('Sozlamalar', 'Настройки')}</button>
    <button class="si" data-act="chpass"><i>🔑</i>${T("Parolni o'zgartirish", 'Сменить пароль')}</button>
    <button class="si" data-act="logout"><i>🚪</i>${T('Chiqish', 'Выйти')}</button>
    <a class="scard" href="#me"><b>${esc(me.profile.firstName)} ${esc(me.profile.lastName)}</b>
      <span>🔥 ${streakOf(g)} ${T('kun', 'дн.')} · ⚡ ${t}/${GOAL} XP</span>
      <span class="bar"><i style="width:${Math.min(100, t / GOAL * 100)}%"></i></span></a>
  </nav>`;
}
function tabBar() {
  const a = navActive(), due = dueWords().length;
  const it = (k, href, ic, l) => `<a class="tb${a === k || (k === 'me' && a.startsWith('admin')) ? ' on' : ''}" href="${href}"><i>${ic}</i><span>${l}</span></a>`;
  return `<nav class="tabbar" aria-label="${T('Menyu', 'Меню')}">
    ${it('home', '#level-' + LV, '🏠', T('Unitlar', 'Юниты'))}${it('game', '#game', '🎮', T("O'yin", 'Игра'))}
    <button class="tb" data-gact="review"><i>🔁${due ? `<em>${due > 99 ? '99+' : due}</em>` : ''}</i><span>${T('Takrorlash', 'Повтор')}</span></button>
    ${it('board', '#board', '🏆', T('Reyting', 'Рейтинг'))}${it('me', '#me', '👤', T('Profil', 'Профиль'))}</nav>`;
}
const shell = html => `<div class="shell">${sideNav()}<div class="main">${html}</div></div>${tabBar()}`;

// ----- "My results" page (also the Profile tab on phones) -----
function mePage() {
  const s = stats(P.learned, P.ex), g = P.g;
  const worst = Object.entries(g.rv || {}).sort((x, y) => x[1][0] - y[1][0] || x[1][1] - y[1][1]).slice(0, 12).map(([k]) => {
    const p = parseKey(k), u = ALL[p.lv] && ALL[p.lv].units[p.n - 1], w = u && u.words[p.i]; return w && { w, lv: p.lv, n: p.n }; }).filter(Boolean);
  return `${appbar(`<span class="crumb">📊 ${T('Mening natijalarim', 'Мои результаты')}</span>`)}
  <main class="wrap game" style="max-width:900px">
    <div class="mehead"><span class="ava">${esc(((me.profile.firstName[0] || '') + (me.profile.lastName[0] || '')).toUpperCase())}</span>
      <div><h2>${esc(me.profile.firstName)} ${esc(me.profile.lastName)}</h2><p class="hint">${esc(shownLogin(me.email))}${me.profile.createdAt ? ' · ' + T("ro'yxatdan o'tgan: ", 'регистрация: ') + fmtDate(me.profile.createdAt) : ''}</p></div></div>
    <div class="cards">
      <div class="stat"><b>🔥 ${streakOf(g)}</b><span>${T('kun ketma-ket', 'дней подряд')}</span></div>
      <div class="stat"><b>💎 ${g.xp}</b><span>${T('jami XP', 'всего XP')} · ${T('bu hafta', 'за неделю')} ${weekXP(g)}</span></div>
      <div class="stat"><b>🎮 ${g.ls || 0}</b><span>${T("o'tilgan o'yin darsi", 'пройдено уроков')}</span></div>
      <div class="stat"><b>⏱️ ${g.sp || 0}</b><span>${T('tezlik rekordi', 'рекорд скорости')}</span></div></div>
    <h3>${T("Darajalar bo'yicha", 'По уровням')}</h3>
    <div class="lvcards">${LEVELS.map(([c, n]) => {
      const st = ALL[c].units.filter(u => crowns(u.n, c)).length;
      return `<button class="lvcard" data-level="${c}"><b>${n}</b><span class="big">${s[c].pct}%</span>
        <span class="bar"><i style="width:${s[c].pct}%"></i></span>
        <small>📖 ${s[c].w}/${WORDS(c)} ${T("so'z", 'слов')} · ✏️ ${s[c].x}/${POINTS(c)} ${T('ball', 'баллов')} · ⭐ ${st}/${UNITS(c)} ${T('dars', 'уроков')}</small></button>`; }).join('')}</div>
    <h3>${T("Ko'p xato qilingan so'zlar", 'Слова с ошибками')}</h3>
    ${worst.length ? `<div class="wlist">${worst.map(x => `<div class="wrow"><button class="say" data-say="${esc(base(x.w.en))}">🔊</button><b>${esc(x.w.en)}</b><span>${esc(tr(x.w))}</span><small>${esc(ALL[x.lv].name)} · Unit ${x.n}</small></div>`).join('')}</div>
      <button class="btn or" data-gact="review" style="margin-top:12px">🔁 ${T('Takrorlashni boshlash', 'Начать повторение')}</button>`
      : `<p class="hint">${T("Hozircha xato qilingan so'zlar yo'q. 🎉 O'yindagi xatolar shu yerda ko'rinadi.", 'Пока нет слов с ошибками. 🎉 Ошибки из игры появятся здесь.')}</p>`}
    <div class="meacts">
      ${canInstall() ? `<button class="btn or" data-act="install">📱 ${T("Ilovani o'rnatish", 'Установить приложение')}</button>` : ''}
      <button class="btn" data-act="settings">⚙️ ${T('Sozlamalar', 'Настройки')}</button>
      <button class="btn" data-act="chpass">🔑 ${T("Parolni o'zgartirish", 'Сменить пароль')}</button>
      ${isAdmin() ? `<a class="btn" href="#admin">🛠️ Admin panel</a>` : ''}
      <button class="btn" data-act="logout">🚪 ${T('Chiqish', 'Выйти')}</button></div>
  </main>`;
}

// ----- auth pages -----
// A student signs in with an email OR a phone number. A phone number becomes a hidden login "998901234567@tel.vocabulary.app".
const TEL = '@tel.vocabulary.app';
const isTel = e => (e || '').endsWith(TEL);
const phoneDigits = s => { let d = (s || '').replace(/\D/g, ''); if (d.length === 9) d = '998' + d; return /^\d{11,15}$/.test(d) ? d : null; };
const fmtPhone = d => d.length === 12 && d.startsWith('998') ? `+998 ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10)}` : '+' + d;
const shownLogin = e => isTel(e) ? fmtPhone(e.slice(0, -TEL.length)) : (e || '');   // what to display instead of the hidden login
function parseLogin(v) {
  v = (v || '').trim();
  if (v.includes('@')) { const e = v.toLowerCase(); return emailOk(e) ? { login: e } : null; }
  const d = phoneDigits(v); return d ? { login: d + TEL, phone: '+' + d } : null;
}
const loginField = () => `<label>${T('Email yoki telefon raqam', 'Email или номер телефона')}<input name="login" autocomplete="username" required
  placeholder="+998 90 123 45 67 ${T('yoki', 'или')} ism@gmail.com"></label>`;
const showPass = () => `<label class="chk"><input type="checkbox" data-act="showpass"> ${T("Parolni ko'rsatish", 'Показать пароль')}</label>`;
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
      ${loginField()}
      <label>${T('Parol o\'ylab toping', 'Придумайте пароль')}<input name="pass" type="password" autocomplete="new-password" required minlength="6" placeholder="${T('kamida 6 ta belgi', 'минимум 6 символов')}"></label>
      <label>${T('Parolni takrorlang', 'Повторите пароль')}<input name="pass2" type="password" autocomplete="new-password" required minlength="6"></label>
      ${showPass()}
      <button class="btn or" type="submit">${T("Ro'yxatdan o'tish", 'Зарегистрироваться')}</button>
      <p class="hint">${T("Parolni eslab qoling yoki yozib qo'ying. Ro'yxatdan o'tgach, darhol saytga kirasiz.", 'Запомните или запишите пароль. После регистрации вы сразу войдёте на сайт.')}</p></form>`;
  else if (authMode === 'forgot') form = `<form class="form" id="f-forgot" novalidate>
      ${langSw}<h2>${T('Parolni tiklash', 'Восстановление пароля')}</h2>${msg}
      <label>Email<input name="email" type="email" autocomplete="email" inputmode="email" required></label>
      <p class="hint">${T("Telefon raqam bilan ro'yxatdan o'tgan bo'lsangiz, parolni tiklash uchun o'qituvchingizga murojaat qiling.", 'Если вы регистрировались по номеру телефона, для восстановления пароля обратитесь к учителю.')}</p>
      <button class="btn or" type="submit">${T('Havolani yuborish', 'Отправить ссылку')}</button>
      <button class="link" type="button" data-auth="login">${T('← Kirishga qaytish', '← Назад ко входу')}</button></form>`;
  else form = `<form class="form" id="f-login" novalidate>
      ${langSw}<h2>${T('Kirish', 'Вход')}</h2>${tabs}${msg}
      ${loginField()}
      <label>${T('Parol', 'Пароль')}<input name="pass" type="password" autocomplete="current-password" required></label>
      ${showPass()}
      <button class="btn or" type="submit">${T('Kirish', 'Войти')}</button>
      <button class="link" type="button" data-auth="forgot">${T('Parolni unutdingizmi?', 'Забыли пароль?')}</button>
      ${backend.demo ? `<p class="hint">Demo: admin — <b>${esc(ADMINS[0] || 'admin@demo.uz')}</b> / <b>admin123</b>; ${T("o'quvchi", 'ученик')} — <b>aziz.karimov@mail.uz</b> / <b>demo123</b></p>` : ''}</form>`;
  return `${demoBar()}<div class="auth">
    <section class="auth-art"><h1>${esc(CFG.title || 'EnglishUp')}</h1>
      <p>${T("Ingliz tilini o'rganing va gapiring: 2400 so'z, 954 kolokatsiya, mikrofon bilan Speaking darslari, o'yin va reyting.", 'Учите английский и говорите: 2400 слов, 954 коллокации, уроки Speaking с микрофоном, игра и рейтинг.')}</p>
      ${canInstall() ? `<button class="inst-link" type="button" data-act="install">📱 ${T("Telefonga ilova qilib o'rnatish", 'Установить как приложение')}</button>` : ''}
      <div class="stickers"><span>🍎 apple</span><span>🏫 school</span><span>✈️ travel</span><span>🌍 environment</span><span>🎉 celebrate</span></div></section>
    <section class="auth-form">${form}</section></div>`;
}
function profilePage() {
  return `${demoBar()}<div class="auth-form" style="min-height:100dvh"><form class="form" id="f-profile">
    <h2>${T('Ism-familiyangizni kiriting', 'Введите имя и фамилию')}</h2><p class="hint">${esc(shownLogin(me.email))}</p>
    <div class="two"><label>${T('Ism', 'Имя')}<input name="first" required maxlength="40"></label><label>${T('Familiya', 'Фамилия')}<input name="last" required maxlength="40"></label></div>
    <button class="btn or">${T('Saqlash', 'Сохранить')}</button><button class="link" type="button" data-act="logout">${T('Chiqish', 'Выйти')}</button></form></div>`;
}
const AUTH_ERR = {
  'auth/email-already-in-use': ["Bu email yoki telefon raqam allaqachon ro'yxatdan o'tgan. «Kirish» bo'limidan kiring.", 'Этот email или номер уже зарегистрирован. Войдите через «Вход».'],
  'auth/weak-password': ["Parol juda qisqa — kamida 6 ta belgi bo'lsin.", 'Слишком короткий пароль — минимум 6 символов.'],
  'not-registered': ["Siz hali ro'yxatdan o'tmagansiz. Avval «Ro'yxatdan o'tish» bo'limida ro'yxatdan o'ting.", 'Вы ещё не зарегистрированы. Сначала пройдите регистрацию во вкладке «Регистрация».'],
  'wrong-pass': ["Parol noto'g'ri. Qayta urinib ko'ring yoki «Parolni unutdingizmi?» ni bosing.", 'Неверный пароль. Попробуйте ещё раз или нажмите «Забыли пароль?».'],
  'bad-login': ["Email yoki telefon raqamni to'g'ri yozing. Masalan: +998 90 123 45 67", 'Введите email или номер телефона правильно. Например: +998 90 123 45 67'],
  'auth/invalid-email': ["Email noto'g'ri yozilgan.", 'Email написан неверно.'],
  'auth/invalid-credential': ["Login yoki parol noto'g'ri.", 'Неверный логин или пароль.'],
  'auth/invalid-login-credentials': ["Login yoki parol noto'g'ri.", 'Неверный логин или пароль.'],
  'auth/wrong-password': ["Parol noto'g'ri.", 'Неверный пароль.'],
  'auth/user-not-found': ["Siz hali ro'yxatdan o'tmagansiz. Avval «Ro'yxatdan o'tish» bo'limida ro'yxatdan o'ting.", 'Вы ещё не зарегистрированы. Сначала пройдите регистрацию во вкладке «Регистрация».'],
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
      const firstName = (f.first || '').trim(), lastName = (f.last || '').trim(), L = parseLogin(f.login);
      if (!firstName || !lastName) throw { code: 'x', message: T('Ism va familiyani kiriting.', 'Введите имя и фамилию.') };
      if (!L) throw { code: 'bad-login' };
      if ((f.pass || '').length < 6) throw { code: 'auth/weak-password' };
      if (f.pass !== f.pass2) throw { code: 'x', message: T("Parollar bir xil emas. Ikkalasini ham bir xil yozing.", 'Пароли не совпадают. Введите одинаковый пароль дважды.') };
      registering = true;
      const r = await backend.register({ firstName, lastName, login: L.login, password: f.pass, phone: L.phone });
      registering = false; authMsg = null;
      try { sessionStorage.removeItem('evb-login'); } catch (e) {}
      await startSession(r.uid, r.email);           // straight into the app
      toast(T(`🎉 Xush kelibsiz, ${firstName}!`, `🎉 Добро пожаловать, ${firstName}!`));
      return;
    } else if (form.id === 'f-login') {
      const L = parseLogin(f.login);
      if (!L) throw { code: 'bad-login' };
      if (!f.pass) throw { code: 'wrong-pass' };
      authMsg = null;
      try { await backend.login(L.login, f.pass); }
      catch (e) {
        if (!['auth/invalid-credential', 'auth/invalid-login-credentials', 'auth/user-not-found', 'auth/wrong-password'].includes(e && e.code)) throw e;
        let known = null; try { known = await backend.accountExists(L.login); } catch (x) {}
        throw { code: e.code === 'auth/user-not-found' || known === false ? 'not-registered' : known ? 'wrong-pass' : e.code, login: true };
      }
      return;
    } else if (form.id === 'f-forgot') {
      const email = (f.email || '').trim().toLowerCase();
      if (!emailOk(email)) throw { code: 'auth/invalid-email' };
      const r = await backend.resetPassword(email);
      authMsg = { ok: true, html: r.emailSent
        ? T("✅ Agar bu email ro'yxatdan o'tgan bo'lsa, unga yangi parol o'rnatish havolasi yuborildi.", '✅ Если этот email зарегистрирован, на него отправлена ссылка для нового пароля.')
        : (r.demoPassword ? `✅ Demo: ${T('yangi parolingiz', 'ваш новый пароль')} <b>${esc(r.demoPassword)}</b>` : T('Bu email topilmadi (demo).', 'Email не найден (демо).')) };
    } else if (form.id === 'f-chpass') {
      if ((f.new1 || '').length < 6) throw { code: 'auth/weak-password' };
      if (f.new1 !== f.new2) throw { code: 'x', message: T('Yangi parollar bir xil emas.', 'Новые пароли не совпадают.') };
      try { await backend.changePassword(f.old || '', f.new1); }
      catch (e) { throw ['auth/invalid-credential', 'auth/wrong-password', 'auth/invalid-login-credentials'].includes(e && e.code) ? { code: 'x', message: T("Hozirgi parol noto'g'ri.", 'Текущий пароль неверный.') } : e; }
      $('#modal').hidden = true; toast(T("✅ Parol o'zgartirildi", '✅ Пароль изменён')); return;
    } else if (form.id === 'f-profile') {
      const firstName = (f.first || '').trim(), lastName = (f.last || '').trim();
      if (!firstName || !lastName) return;
      await backend.createProfile(me.uid, me.email, { firstName, lastName });
      await startSession(me.uid, me.email);
      return;
    }
  } catch (e) {
    registering = false;
    authMsg = { ok: false, html: (e && e.code === 'x' ? esc(e.message) : errText(e))
      + (e && e.code === 'not-registered' ? ` <button class="link" type="button" data-auth="register">${T("Ro'yxatdan o'tish →", 'Зарегистрироваться →')}</button>` : '') };
  }
  if (form.id === 'f-chpass') { if (btn) btn.disabled = false; const m = form.querySelector('.msg'); if (m) { m.className = 'msg err'; m.innerHTML = authMsg.html; m.hidden = false; } authMsg = null; return; }
  authKeep = { first: f.first, last: f.last, login: f.login };
  render(); refill();
}
let authKeep = {};
function refill() {
  for (const k in authKeep) { const i = document.querySelector(`.auth-form input[name=${k}]`); if (i && authKeep[k]) i.value = authKeep[k]; }
}

async function startSession(uid, email) {
  let profile = null;
  try { profile = await backend.getProfile(uid); } catch (e) { toast(errText(e)); }
  me = { uid, email, profile };
  if (profile && !isAdmin()) { try { const k = 'evb-acc-' + uid; if (!localStorage.getItem(k)) { await backend.markAccount(email); localStorage.setItem(k, '1'); } } catch (e) {} }
  P = { learned: (profile && profile.learned) || {}, ex: (profile && profile.ex) || {}, g: fixG(profile && profile.g) };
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
  return `${appbar(`<a class="brand" href="#level-${LV}">📘 <span class="full">${esc(CFG.title || 'EnglishUp')}</span></a>`)}
  <header class="hero"><div class="wrap">
    <h1>${T('Salom', 'Привет')}, ${esc(name)}! 👋</h1>
    <p>${T("English – O'zbekcha – Русский · 4 daraja · 2400 so'z", "English – Русский – O'zbekcha · 4 уровня · 2400 слов")}</p>
    <div class="levels" role="tablist">${LEVELS.map(([c, n, uz, ru]) =>
      `<button class="lvl" role="tab" data-level="${c}" aria-selected="${c === LV}"><b>${n}</b><small><span class="uzn">${T(uz, ru)} · </span>${totalLearned(c)}/${WORDS(c)}</small></button>`).join('')}</div>
    <div class="stats"><div class="bar"><i style="width:${t / WORDS(LV) * 100}%"></i></div><b>${esc(ALL[LV].name)}: ${t} / ${WORDS(LV)} ${T("so'z o'rganildi", 'слов выучено')}</b></div>
  </div></header>
  <main class="wrap">
    <a class="gbanner teal" href="#speak"><span class="gb-ic">🎤</span><span><b>Speaking</b><small>${T("Noldan gapirishgacha: 24 dars, mikrofon bilan mashq", 'С нуля до разговора: 24 урока с микрофоном')}</small></span><span class="gb-st">${spDoneCount()}/${SPN}</span></a>
    <a class="gbanner purple" href="#col"><span class="gb-ic">🧩</span><span><b>Collocations</b><small>${T(`${COLW} ta so'z birikmasi va ibora · ${COLN} mavzu`, `${COLW} словосочетаний и идиом · ${COLN} тем`)}</small></span><span class="gb-st">${COL.units.filter(u => colBest(u.n) != null).length}/${COLN}</span></a>
    <a class="gbanner" href="#game"><span class="gb-ic">🎮</span><span><b>${T("O'yin rejimi", 'Режим игры')}</b><small>${T("Darslar, XP, 🔥 streak va haftalik reyting", 'Уроки, XP, 🔥 серия и рейтинг недели')}</small></span>
      <span class="gb-st">🔥 ${streakOf(P.g)} · ⚡ ${todayXP(P.g)}/${GOAL}</span></a>
    ${installBanner()}
    <div class="search"><input id="q" type="search" placeholder="${T("So'z qidirish / Search", 'Поиск слова / Search')}" autocomplete="off" aria-label="Search"></div>
    <div id="res"></div>
    <div class="grid">${ALL[LV].units.map(u => {
      const l = learnedIn(u.n, LV), b = (P.ex[bkey(u.n, LV)] || {}).b;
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
  return `${appbar(`<a class="ib" href="#level-${LV}" aria-label="${T('Barcha unitlar', 'Все юниты')}">← ${T('Unitlar', 'Юниты')}</a><span class="crumb"><span class="lv">${esc(ALL[LV].name)}</span>Unit ${u.n}/${UNITS(LV)}</span>`)}
  <div class="uhead"><div class="wrap">
    <button class="ib" data-go="${u.n - 1}" ${u.n === 1 ? 'disabled' : ''} aria-label="${T('Oldingi unit', 'Предыдущий юнит')}">‹</button>
    <h2>${u.n}. ${esc(u.en)}<small>${esc(tr(u))} · ${esc(tr2(u))} · ${learnedIn(u.n, LV)}/20 ${T("o'rganildi", 'выучено')}</small></h2>
    <button class="ib" data-go="${u.n + 1}" ${u.n === UNITS(LV) ? 'disabled' : ''} aria-label="${T('Keyingi unit', 'Следующий юнит')}">›</button>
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
    <td class="en"><span class="t">${esc(w.en)}</span><button class="say" data-say="${esc(w.en)}" aria-label="${T('Tinglash', 'Прослушать')}: ${esc(w.en)}">🔊</button></td>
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
// ----- exercises: a new random variant every time, so answers can't be copied -----
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const findIn = (word, sent) => new RegExp("(?<![A-Za-z'])" + reEsc(word) + '(?![A-Za-z])', 'i').exec(sent);
const sameWord = (x, en) => { x = x.toLowerCase().replace(/[^a-z]/g, ''); en = en.toLowerCase().replace(/[^a-z]/g, ''); return !!x && (x === en || x.includes(en) || en.includes(x)); };
function shuffled(a) { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function makeVariant(u) {
  const idx = shuffled(u.words.map((_, i) => i));
  const B = idx.filter(i => findIn(base(u.words[i].en), u.words[i].ex)).slice(0, 5);
  const A = [], seen = new Set();
  for (const i of idx) { if (A.length === 5) break; if (B.includes(i)) continue; const t = tr(u.words[i]); if (!seen.has(t)) { seen.add(t); A.push(i); } }
  const C = idx.filter(i => !B.includes(i) && !A.includes(i)).slice(0, 15 - A.length - B.length);
  return { A, B, C, perm: shuffled([0, 1, 2, 3, 4].slice(0, A.length)), checks: 0, shown: false, total: A.length + B.length + C.length };
}
function variant(u) { if (!view.v || view.v.unit !== u.n || view.v.lv !== LV) view.v = { ...makeVariant(u), unit: u.n, lv: LV }; return view.v; }
const aAnswer = (v, i) => 'abcde'[v.perm.indexOf(i)];
function cPrompt(w) {
  const lang = LANG === 'ru' || sameWord(w.uz, w.en) ? 'ru' : 'uz';
  return { q: w[lang], lang };
}
function exercises(u) {
  const Lt = 'abcde', v = variant(u), e = P.ex[bkey(u.n, LV)] || {}, W = u.words;
  return `<div class="ex-box"><h3>A. Match the English word with the ${T('Uzbek', 'Russian')} word.</h3>
    <p class="hint" style="margin-top:-6px">${T("Inglizcha so'zni o'zbekcha tarjimasi bilan moslang.", 'Соедините английское слово с русским переводом.')}</p>
    <div class="match"><div>${v.A.map((wi, i) => `<div class="q" data-a="${i}"><span class="n">${i + 1}.</span><b>${esc(W[wi].en)}</b>
      <select aria-label="${T('Javob', 'Ответ')} ${i + 1}"><option value="">—</option>${Lt.slice(0, v.A.length).split('').map(l => `<option>${l}</option>`).join('')}</select><span class="fix"></span></div>`).join('')}</div>
    <ul class="right-list">${v.perm.map((ai, j) => `<li><b>${Lt[j]})</b> ${esc(tr(W[v.A[ai]]))}</li>`).join('')}</ul></div></div>
  <div class="ex-box"><h3>B. Complete the sentences.</h3>
    <p class="hint" style="margin-top:-6px">${T("Gaplarni ro'yxatdagi so'zlar bilan to'ldiring.", 'Дополните предложения словами из списка.')}</p>
    <div class="bank">${v.B.map(i => base(W[i].en)).sort().map(w => `<span>${esc(w)}</span>`).join('')}</div>
    ${v.B.map((wi, i) => { const w = W[wi], m = findIn(base(w.en), w.ex);
      const s = esc(w.ex.slice(0, m.index)) + `<input aria-label="${T("Bo'sh joy", 'Пропуск')} ${i + 1}" autocomplete="off" autocapitalize="off" spellcheck="false">` + esc(w.ex.slice(m.index + m[0].length));
      return `<div class="q" data-b="${i}"><span class="n">${i + 1}.</span>${s}<span class="fix"></span></div>`; }).join('')}</div>
  <div class="ex-box"><h3>C. Write in English.</h3>
    <p class="hint" style="margin-top:-6px">${T('Inglizcha yozing.', 'Напишите по-английски.')}</p>
    ${v.C.map((wi, i) => `<div class="q" data-c="${i}"><span class="n">${i + 1}.</span><b>${esc(cPrompt(W[wi]).q)}</b> — <input aria-label="English" autocomplete="off" autocapitalize="off" spellcheck="false"><span class="fix"></span></div>`).join('')}</div>
  <div class="row" style="margin-bottom:8px">
    <button class="btn or" data-act="check">✓ ${T('Tekshirish', 'Проверить')}</button>
    <button class="btn" data-act="show" ${v.checks ? '' : 'disabled'} title="${T("Avval tekshiring", 'Сначала проверьте')}">👁 ${T('Javoblar', 'Ответы')}</button>
    <button class="btn" data-act="reset">🔀 ${T('Yangi variant', 'Новый вариант')}</button>
    <span class="score" id="score">${e.b != null ? `${T('Eng yaxshi natija', 'Лучший результат')}: ${e.b}/15` : ''}</span></div>
  <p class="hint" style="margin-bottom:40px">${T("Har safar savollar yangi tartibda chiqadi. Hisobga faqat har bir variantning birinchi tekshiruvi olinadi. Javoblarni ko'rish faqat tekshirgandan keyin ochiladi va o'qituvchingizga ko'rinadi.",
    'Каждый раз вопросы новые. Засчитывается только первая проверка каждого варианта. Ответы можно открыть только после проверки — это видит учитель.')}</p>`;
}
function check(show) {
  const u = ALL[LV].units[view.unit - 1], v = variant(u), W = u.words; let ok = 0;
  if (show && !v.checks) { toast(T('Avval «Tekshirish» ni bosing.', 'Сначала нажмите «Проверить».')); return; }
  const mark = (el, good, ans) => { el.classList.toggle('good', good); el.classList.toggle('wrong', !good);
    el.querySelector('.fix').textContent = good ? ' ✓' : (show ? ' → ' + ans : ''); if (good) ok++; };
  document.querySelectorAll('[data-a]').forEach(el => { const i = +el.dataset.a, s = el.querySelector('select'), a = aAnswer(v, i); if (show) s.value = a; mark(el, s.value === a, a); });
  document.querySelectorAll('[data-b]').forEach(el => { const w = W[v.B[+el.dataset.b]], a = base(w.en), inp = el.querySelector('input'); if (show) inp.value = a; mark(el, norm(inp.value) === norm(a), a); });
  document.querySelectorAll('[data-c]').forEach(el => { const w = W[v.C[+el.dataset.c]], a = base(w.en), inp = el.querySelector('input'), p = cPrompt(w);
    if (show) inp.value = a;
    const okSet = W.filter(x => x[p.lang] === p.q).map(x => norm(base(x.en))); mark(el, okSet.includes(norm(inp.value)), a); });
  const k = bkey(u.n, LV), e = P.ex[k] = P.ex[k] || {};
  if (show) {
    if (!v.shown) { v.shown = true; e.s = (e.s || 0) + 1; e.t = Date.now(); scheduleSave(); }
    $('#score').textContent = T("Javoblar ko'rsatildi. Yangi variant bilan qayta urinib ko'ring.", 'Ответы показаны. Попробуйте новый вариант.');
    return;
  }
  const counts = v.checks === 0 && !v.shown;
  v.checks++;
  $('[data-act=show]')?.removeAttribute('disabled');
  if (counts) {
    e.n = (e.n || 0) + 1; if (e.f == null) e.f = ok; e.b = Math.max(e.b || 0, ok); e.t = Date.now(); scheduleSave();
    sfx(ok === 15 ? 'done' : ok >= 11 ? 'ok' : 'bad');
    $('#score').textContent = `${ok}/15 ${ok === 15 ? T('🎉 Barakalla!', '🎉 Отлично!') : ok >= 11 ? T('👍 Yaxshi!', '👍 Хорошо!') : T("— yana urinib ko'ring", '— попробуйте ещё раз')}`;
  } else {
    $('#score').textContent = `${ok}/15 · ${T('hisobga olinmadi — yangi variant oling', 'не засчитано — возьмите новый вариант')}`;
  }
}

// =====================================================================
// ---------- SPEAKING: 24 lessons in 3 stages — phrases (listen + say), role-play dialogue, free answers ----------
// Progress: P.g.sk = { lessonNo: { p: {i:1} phrases said, d: 1 dialogue done, q: {i:1} questions answered, done: 1, t } }
const SPK = window.SPK || { stages: [], lessons: [] };
const SPN = SPK.lessons.length;
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const spRec = n => { P.g.sk = P.g.sk || {}; return P.g.sk[n] = P.g.sk[n] || { p: {}, q: {} }; };
const spGet = n => ((P.g.sk || {})[n]) || { p: {}, q: {} };
function spProgress(n) {
  const L = SPK.lessons[n - 1], r = spGet(n), p = Object.keys(r.p || {}).length, q = Object.keys(r.q || {}).length;
  const pct = Math.round((Math.min(p, L.ph.length) / L.ph.length * 50) + (r.d ? 25 : 0) + (Math.min(q, L.qs.length) / L.qs.length * 25));
  return { p, q, d: !!r.d, pct, done: !!r.done };
}
const spDoneCount = () => SPK.lessons.filter(l => spGet(l.n).done).length;
// word-level comparison of what the student said with the target phrase
const spWords = s => norm(s).replace(/[’']/g, '').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w && w !== 'um' && w !== 'uh');
function spScore(target, alts) {
  const tw = spWords(target); if (!tw.length) return { ok: true, pct: 100, heard: alts[0] || '' };
  let best = { pct: -1, heard: '' };
  for (const a of alts) {
    const aw = spWords(a), pool = [...aw]; let hit = 0;
    for (const w of tw) { const k = pool.findIndex(x => x === w || (w.length > 3 && (x.startsWith(w.slice(0, -1)) || w.startsWith(x)) && Math.abs(x.length - w.length) <= 2)); if (k >= 0) { hit++; pool.splice(k, 1); } }
    const pct = Math.round(hit / tw.length * 100); if (pct > best.pct) best = { pct, heard: a };
  }
  return { ...best, ok: best.pct >= 75 };
}
// One recognition at a time. view.listening = key of the active mic button ('p3', 'd5', 'q1').
let spActive = null;
const inFrame = (() => { try { return window.self !== window.top; } catch (e) { return true; } })();
function micSync() {
  document.querySelectorAll('.mic[data-mk]').forEach(b => {
    const on = view.listening === b.dataset.mk; b.classList.toggle('on', on);
    const s = b.querySelector('span'); if (s) s.textContent = on ? T('⏹ To\'xtatish', '⏹ Стоп') : b.dataset.label;
  });
}
function spStop() { if (spActive) { try { spActive.rec.stop(); } catch (e) {} } }
function spListen(key, onDone, long) {
  if (!SR) { onDone(null, 'unsupported'); return; }
  if (spActive) { spActive.cancelled = true; try { spActive.rec.abort(); } catch (e) {} spActive = null; }
  try { speechSynthesis.cancel(); } catch (e) {}
  const r = new SR(), me = { rec: r, key, cancelled: false }; let fin = false; const got = [];
  r.lang = 'en-US'; r.interimResults = false; r.maxAlternatives = 5; r.continuous = !!long;
  const end = (alts, err) => {
    if (fin) return; fin = true;
    if (spActive === me) spActive = null;
    if (view.listening === key) view.listening = null;
    micSync();
    if (me.cancelled || err === 'aborted') {                  // stopped because another mic started: not an error
      if (key[0] === 'q') { const id = 'sp-q' + key.slice(1); if (view.heard) delete view.heard[id]; const el = document.getElementById(id); if (el) { el.innerHTML = ''; el.className = 'heard big'; } }
      return;
    }
    onDone(alts, err);
  };
  r.onresult = e => {
    if (long) { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) got.push(e.results[i][0].transcript); }
    else end([...e.results[0]].map(a => a.transcript));
  };
  r.onerror = e => end(got.length ? [got.join(' ')] : null, got.length ? null : e.error);
  r.onend = () => end(got.length ? [got.join(' ')] : [], got.length ? null : 'no-speech');
  spActive = me; view.listening = key; micSync();
  try { r.start(); } catch (e) { end(null, 'start'); }
  if (long) setTimeout(() => { if (spActive === me) try { r.stop(); } catch (e) {} }, 60000);
}
function spMicError(err) {
  if (err === 'not-allowed' || err === 'service-not-allowed') return T("Mikrofonga ruxsat berilmadi. Brauzer manzil qatoridagi 🔒 belgisini bosib, mikrofonga ruxsat bering.", 'Нет доступа к микрофону. Нажмите 🔒 в адресной строке и разрешите микрофон.');
  if (err === 'no-speech') return T("Hech narsa eshitilmadi. Mikrofonga yaqinroq va balandroq gapiring.", 'Ничего не слышно. Говорите ближе к микрофону и громче.');
  if (err === 'network') return T("Ovozni tanish uchun internet kerak.", 'Для распознавания речи нужен интернет.');
  if (err === 'unsupported') return T("Bu brauzer ovozni tanimaydi. Chrome yoki Edge'da oching, yoki «✔ Aytdim» ni bosing.", 'Этот браузер не распознаёт речь. Откройте Chrome или Edge, или нажмите «✔ Сказал».');
  if (err === 'audio-capture') return T("Mikrofon topilmadi yoki boshqa dastur (Zoom, Telegram qo'ng'irog'i) band qilgan.", 'Микрофон не найден или занят другой программой (Zoom, звонок в Telegram).');
  if (inFrame) return T("Bu oynada mikrofon ishlamaydi. Saytni o'zini oching: zohirjon0306.github.io/vocabulary", 'В этом окне микрофон не работает. Откройте сам сайт: zohirjon0306.github.io/vocabulary');
  return T(`Mikrofon ishlamadi (${err || 'xato'}). Qayta urinib ko'ring yoki sahifani yangilang.`, `Микрофон не сработал (${err || 'ошибка'}). Попробуйте ещё раз или обновите страницу.`);
}
function spCheckDone(n) {
  const L = SPK.lessons[n - 1], r = spRec(n), pr = spProgress(n);
  r.t = Date.now(); gDirty = true; scheduleSave();
  if (!r.done && pr.p >= Math.ceil(L.ph.length * 0.8) && pr.d && pr.q >= 2) {
    r.done = 1; addXP(20); setTimeout(() => sfx('done'), 500);
    toast(T('🎉 Dars tugadi! +20 XP', '🎉 Урок пройден! +20 XP'));
  }
}
function speakPage() {
  return `${appbar(`<a class="ib" href="#level-${LV}">← ${T('Unitlar', 'Юниты')}</a><span class="crumb">🎤 Speaking</span>`)}
  <div class="hero spk"><div class="wrap"><h1>🎤 Speaking</h1>
    <p>${T("Noldan erkin gapirishgacha: 24 dars, 3 bosqich. Har darsda iboralarni tinglab aytasiz, dialogda rol o'ynaysiz va savollarga o'zingiz javob berasiz.", 'С нуля до свободной речи: 24 урока, 3 этапа. В каждом уроке вы слушаете и повторяете фразы, играете роль в диалоге и отвечаете на вопросы.')}</p>
    <div class="stats"><div class="bar"><i style="width:${spDoneCount() / SPN * 100}%"></i></div><b>${T(`Tugatilgan darslar: ${spDoneCount()} / ${SPN}`, `Пройдено уроков: ${spDoneCount()} / ${SPN}`)}</b></div></div></div>
  <main class="wrap">
    ${inFrame ? `<p class="warnbox">ℹ️ ${T("Bu demo oyna. Mikrofon bu yerda ishlamasligi mumkin — haqiqiy saytda (zohirjon0306.github.io/vocabulary) sinab ko'ring.", 'Это демо-окно. Микрофон здесь может не работать — проверьте на настоящем сайте (zohirjon0306.github.io/vocabulary).')}</p>` : ''}
    ${SR ? '' : `<p class="warnbox">⚠️ ${T("Bu brauzer ovozingizni tekshira olmaydi. Mikrofon bilan mashq qilish uchun saytni <b>Google Chrome</b> yoki <b>Edge</b>'da oching. Hozircha «✔ Aytdim» tugmasi bilan o'zingiz belgilashingiz mumkin.", 'Этот браузер не умеет проверять речь. Для работы с микрофоном откройте сайт в <b>Google Chrome</b> или <b>Edge</b>. Пока можно отмечать самому кнопкой «✔ Сказал».')}</p>`}
    ${SPK.stages.map(st => `<h2 class="sth">${st.n}. ${esc(st.en)} <small>${esc(tr(st))}</small></h2>
      <div class="grid">${SPK.lessons.filter(l => l.st === st.n).map(l => { const pr = spProgress(l.n);
        return `<a class="tile spk" href="#speak-${l.n}"><span class="no">${l.n}</span><span class="em">${picHTML(l.pic)}</span>
          <b>${esc(l.en)}</b><small>${esc(tr(l))}</small>
          <span class="mini"><span class="bar"><i style="width:${pr.pct}%"></i></span><span>${pr.done ? '✅' : pr.pct + '%'}</span></span></a>`; }).join('')}</div>`).join('')}
    <p class="hint" style="margin:24px 0 40px">${T("Maslahat: har kuni 10–15 daqiqa ovoz chiqarib mashq qiling. Xato qilishdan qo'rqmang: gapirgan sari tilingiz «ochiladi».", 'Совет: занимайтесь вслух по 10–15 минут каждый день. Не бойтесь ошибок: чем больше говорите, тем свободнее становится речь.')}</p>
  </main>`;
}
function speakLessonPage(n) {
  const L = SPK.lessons[n - 1], r = spGet(n), pr = spProgress(n), tab = view.stab || 'ph';
  const tabs = [['ph', `🎧 ${T('Iboralar', 'Фразы')} ${Math.min(pr.p, L.ph.length)}/${L.ph.length}`], ['dl', `💬 ${T('Dialog', 'Диалог')} ${pr.d ? '✓' : ''}`], ['qs', `🗣️ ${T('Savollar', 'Вопросы')} ${Math.min(pr.q, L.qs.length)}/${L.qs.length}`]];
  const selfBtn = (attr) => `<button class="btn sm" ${attr}>✔ ${T('Aytdim', 'Сказал')}</button>`;
  const mic = (attr, label, key) => { const l = label || T('Ayting', 'Скажите'), on = view.listening === key;
    return `<button class="mic${on ? ' on' : ''}" ${attr} data-mk="${key}" data-label="${esc(l)}">🎤 <span>${on ? T('⏹ To\'xtatish', '⏹ Стоп') : l}</span></button>`; };
  let body = '';
  if (tab === 'ph') body = `<p class="hint">${T("1) 🔊 bosib tinglang. 2) 🎤 bosib, iborani baland ovozda ayting. Sayt to'g'ri aytganingizni tekshiradi.", '1) Нажмите 🔊 и послушайте. 2) Нажмите 🎤 и скажите фразу вслух. Сайт проверит произношение.')}</p>
    <div class="splist">${L.ph.map((p, i) => `<div class="sprow ${r.p && r.p[i] ? 'ok' : ''}" id="sp-p${i}">
      <div class="spbtns2"><button class="say" data-say="${esc(p.en)}" aria-label="Listen">🔊</button><button class="say slow" data-sayslow="${esc(p.en)}" aria-label="Slow">🐢</button></div>
      <div class="sptx"><b>${esc(p.en)}</b><small>${esc(tr(p))}</small>${spHeard('sp-h' + i)}</div>
      <div class="spact">${r.p && r.p[i] ? '<span class="tick">✅</span>' : ''}${mic(`data-spsay="${i}"`, '', 'p' + i)}${SR ? '' : selfBtn(`data-spself="${i}"`)}</div></div>`).join('')}</div>`;
  else if (tab === 'dl') {
    const rp = view.rp, hide = !!view.hideB;
    body = `<p class="hint">${T("Avval dialogni tinglang. Keyin «🎭 Rol o'ynash»ni bosing: A tomonni sayt o'qiydi, <b>B — siz</b>. Qiyinroq bo'lishi uchun B matnini yashiring va faqat tarjimaga qarab gapiring.", 'Сначала прослушайте диалог. Затем нажмите «🎭 Ролевая игра»: реплики A читает сайт, <b>B — вы</b>. Для сложности скройте текст B и говорите по переводу.')}</p>
      <div class="row" style="margin:10px 0">
        <button class="btn" data-spact="play">▶ ${T('Tinglash', 'Прослушать')}</button>
        <button class="btn or" data-spact="rp">🎭 ${rp != null ? T('Qaytadan', 'Заново') : T("Rol o'ynash", 'Ролевая игра')}</button>
        <label class="chk2"><input type="checkbox" data-spact="hide" ${hide ? 'checked' : ''}> ${T('B matnini yashirish', 'Скрыть текст B')}</label></div>
      <div class="dlg">${L.dl.map((d, i) => { const cur = rp === i, past = rp != null && i < rp, isB = d.s === 'B';
        return `<div class="bub ${isB ? 'b' : 'a'} ${cur ? 'cur' : ''} ${past ? 'past' : ''}" id="sp-d${i}"><span class="who">${isB ? T('Siz', 'Вы') : 'A'}</span>
          <div><b class="${isB && hide && !past ? 'blur' : ''}">${esc(d.en)}</b><small>${esc(tr(d))}</small>
          ${cur && isB ? `<div class="heard" id="sp-dh"></div><div class="row" style="margin-top:8px">${mic(`data-spdl="${i}"`, T('Endi siz ayting', 'Теперь вы'), 'd' + i)}${SR ? '' : selfBtn(`data-spdlself="${i}"`)}<button class="btn sm" data-spdlskip="${i}">${T("O'tkazish", 'Пропустить')} ›</button></div>` : ''}</div>
          <button class="say sm" data-say="${esc(d.en)}" aria-label="Listen">🔊</button></div>`; }).join('')}</div>
      ${r.d ? `<p class="okbox">✅ ${T("Dialog bajarildi. Yana mashq qilsangiz bo'ladi!", 'Диалог выполнен. Можно потренироваться ещё!')}</p>` : ''}`;
  } else body = `<p class="hint">${T("Savolni tinglang va 🎤 bosib o'zingiz javob bering (kamida 1–2 gap). Keyin namunaviy javob bilan solishtiring.", 'Послушайте вопрос, нажмите 🎤 и ответьте сами (хотя бы 1–2 предложения). Затем сравните с образцом.')}</p>
    ${L.qs.map((q, i) => `<div class="qcard ${r.q && r.q[i] ? 'ok' : ''}"><div class="qhead"><button class="say" data-say="${esc(q.q)}">🔊</button><div><b>${esc(q.q)}</b><small>${esc(tr(q))}</small></div>${r.q && r.q[i] ? '<span class="tick">✅</span>' : ''}</div>
      ${spHeard('sp-q' + i, true)}
      <div class="row">${mic(`data-spq="${i}"`, T('Javob berish', 'Ответить'), 'q' + i)}${SR ? '' : selfBtn(`data-spqself="${i}"`)}<button class="btn sm" data-spmodel="${i}">💡 ${T('Namunaviy javob', 'Пример ответа')}</button></div>
      <div class="model" id="sp-m${i}" hidden><button class="say sm" data-say="${esc(q.a)}">🔊</button><i>${esc(q.a)}</i></div></div>`).join('')}`;
  return `${appbar(`<a class="ib" href="#speak">← Speaking</a><span class="crumb">${n}/${SPN}</span>`)}
  <div class="uhead spk"><div class="wrap">
    <a class="ib" href="#speak-${n - 1}" ${n === 1 ? 'hidden' : ''}>‹</a>
    <h2>${picHTML(L.pic)} ${n}. ${esc(L.en)}<small>${esc(tr(L))} · ${esc(tr(SPK.stages[L.st - 1]))}</small></h2>
    <a class="ib" href="#speak-${n + 1}" ${n === SPN ? 'hidden' : ''}>›</a></div>
    <div class="wrap"><div class="spbar"><i style="width:${pr.pct}%"></i></div><small class="sppct">${pr.done ? T('✅ Dars tugatilgan', '✅ Урок пройден') : T(`Darsni tugatish uchun: ${Math.ceil(L.ph.length * 0.8)} ta ibora + dialog + 2 ta savol`, `Чтобы пройти урок: ${Math.ceil(L.ph.length * 0.8)} фраз + диалог + 2 вопроса`)}</small></div></div>
  <main class="wrap">
    <div class="tabs sptabs" role="tablist">${tabs.map(([k, l]) => `<button class="tab" data-stab="${k}" aria-selected="${tab === k}">${l}</button>`).join('')}</div>
    ${body}
    <div class="row" style="justify-content:space-between;margin:24px 0 40px">
      ${n > 1 ? `<a class="btn" href="#speak-${n - 1}">‹ ${esc(SPK.lessons[n - 2].en)}</a>` : '<span></span>'}
      ${n < SPN ? `<a class="btn" href="#speak-${n + 1}">${esc(SPK.lessons[n].en)} ›</a>` : ''}</div>
  </main>`;
}
// what the student said stays on screen after the page re-renders
function spSetHeard(id, res, ok) {
  view.heard = view.heard || {}; view.heard[id] = { res, cls: ok == null ? '' : ok ? ' good' : ' bad' };
  const el = document.getElementById(id); if (!el) return;
  el.className = 'heard' + (id.startsWith('sp-q') ? ' big' : '') + view.heard[id].cls;
  el.innerHTML = res;
}
const spHeard = (id, big) => { const h = (view.heard || {})[id]; return `<div class="heard${big ? ' big' : ''}${h ? h.cls : ''}" id="${id}">${h ? h.res : ''}</div>`; };
// role-play: A lines are spoken by the site, then it stops at each B line for the student
function spRun(n) {
  const L = SPK.lessons[n - 1];
  while (view.rp != null && view.rp < L.dl.length && L.dl[view.rp].s === 'A') {
    const i = view.rp; render(); $('#sp-d' + i)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    speak(L.dl[i].en, false, () => { if (view.page !== 'speakt' || view.rp !== i) return; view.rp++; spRun(n); });
    return;
  }
  if (view.rp != null && view.rp >= L.dl.length) { view.rp = null; spRec(n).d = 1; spCheckDone(n); toast(T("👏 Dialog tugadi!", '👏 Диалог завершён!')); }
  render(); if (view.rp != null) $('#sp-d' + view.rp)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}
function speakClick(d, t) {
  if (view.page !== 'speakt') return false;
  const n = view.sp, L = SPK.lessons[n - 1];
  if (d.stab) { view.stab = d.stab; view.rp = null; spStop(); try { speechSynthesis.cancel(); } catch (e) {} render(); return true; }
  if (t.classList && t.classList.contains('mic') && view.listening === t.dataset.mk) { spStop(); return true; }
  if ('spsay' in d) { const i = +d.spsay;
    spListen('p' + i, (alts, err) => {
      if (!alts || !alts.length) { spSetHeard('sp-h' + i, '⚠️ ' + spMicError(err), false); return; }
      const s = spScore(L.ph[i].en, alts); sfx(s.ok ? 'ok' : 'bad');
      spSetHeard('sp-h' + i, `${s.ok ? '✅' : '🔁'} «${esc(s.heard)}» · ${s.pct}% ${s.ok ? T('— barakalla!', '— отлично!') : T("— yana bir bor ayting", '— скажите ещё раз')}`, s.ok);
      if (s.ok && !(spRec(n).p[i])) { spRec(n).p[i] = 1; spCheckDone(n); render(); }
    }); return true; }
  if ('spself' in d) { spRec(n).p[+d.spself] = 1; spCheckDone(n); render(); return true; }
  if (d.spact === 'play') { view.rp = null; let i = 0; const next = () => { if (view.page !== 'speakt' || i >= L.dl.length) return; const k = i++; document.querySelectorAll('.bub').forEach(b => b.classList.remove('cur')); $('#sp-d' + k)?.classList.add('cur'); speak(L.dl[k].en, false, next); }; render(); next(); return true; }
  if (d.spact === 'rp') { view.rp = 0; spRun(n); return true; }
  if (d.spact === 'hide') { view.hideB = t.checked; render(); return true; }
  if ('spdl' in d) { const i = +d.spdl;
    spListen('d' + i, (alts, err) => {
      if (!alts || !alts.length) { spSetHeard('sp-dh', '⚠️ ' + spMicError(err), false); return; }
      const s = spScore(L.dl[i].en, alts); sfx(s.ok ? 'ok' : 'bad');
      spSetHeard('sp-dh', `${s.ok ? '✅' : '🔁'} «${esc(s.heard)}» · ${s.pct}%`, s.ok);
      if (s.ok) setTimeout(() => { if (view.rp === i) { view.rp++; spRun(n); } }, 900);
    }); return true; }
  if ('spdlself' in d || 'spdlskip' in d) { const i = +(d.spdlself ?? d.spdlskip); if (view.rp === i) { view.rp++; spRun(n); } return true; }
  if ('spq' in d) { const i = +d.spq;
    spSetHeard('sp-q' + i, T("🎙 Gapiring… Tugatgach «⏹ To'xtatish» ni bosing.", '🎙 Говорите… В конце нажмите «⏹ Стоп».'), null);
    spListen('q' + i, (alts, err) => {
      const txt = alts && alts[0] ? alts[0].trim() : '';
      if (!txt) { spSetHeard('sp-q' + i, '⚠️ ' + spMicError(err), false); return; }
      const words = spWords(txt).length, ok = words >= 4; sfx(ok ? 'ok' : 'bad');
      spSetHeard('sp-q' + i, `${ok ? '✅' : '🔁'} «${esc(txt)}»<br><small>${words} ${T("ta so'z", 'слов')}${ok ? '' : ' — ' + T("to'liqroq javob bering (kamida 4–5 so'z)", 'ответьте полнее (хотя бы 4–5 слов)')}</small>`, ok);
      if (ok && !spRec(n).q[i]) { spRec(n).q[i] = 1; spCheckDone(n); render(); }
    }, true); return true; }
  if ('spqself' in d) { spRec(n).q[+d.spqself] = 1; spCheckDone(n); render(); return true; }
  if ('spmodel' in d) { const m = $('#sp-m' + d.spmodel); if (m) m.hidden = !m.hidden; return true; }
  return false;
}

// =====================================================================
// ---------- COLLOCATIONS: 27 topics, list + 🔊, test (10 questions), game level 'c' ----------
// Results: P.g.cx = { topicNo: { b: best /10, n: tests taken, t: time } }. Game stars live in P.g.c['c'+n] like other levels.
const COL = window.COL || { name: 'Collocations', units: [] };
ALL.c = COL;
const COLN = COL.units.length, COLW = COL.units.reduce((s, u) => s + u.words.length, 0);
const colBest = n => ((P.g.cx || {})[n] || {}).b;
function colPage() {
  if (!COLN) return `${appbar(`<a class="ib" href="#level-${LV}">← ${T('Unitlar', 'Юниты')}</a><span class="crumb">🧩 Collocations</span>`)}
    <main class="wrap"><p class="empty">${T("Kolokatsiyalar yuklanmadi — eski fayl ochilib qolgan. Sahifani yangilang (Ctrl+F5 yoki brauzerni yopib qayta oching).", 'Коллокации не загрузились — открыт старый файл. Обновите страницу (Ctrl+F5 или перезапустите браузер).')}</p>
    <p style="text-align:center"><button class="btn or" data-act="hardreload">↻ ${T('Yangilash', 'Обновить')}</button></p></main>`;
  const done = COL.units.filter(u => colBest(u.n) != null).length;
  return `${appbar(`<a class="ib" href="#level-${LV}">← ${T('Unitlar', 'Юниты')}</a><span class="crumb">🧩 Collocations</span>`)}
  <div class="hero col"><div class="wrap"><h1>🧩 Collocations</h1>
    <p>${T(`Ingliz tilida birga ishlatiladigan so'z birikmalari va iboralar: ${COLN} mavzu, ${COLW} ta. Har birini tinglang, tarjimasini o'rganing va test ishlang.`, `Устойчивые словосочетания и идиомы английского: ${COLN} тем, ${COLW} выражений. Слушайте, учите перевод и проходите тесты.`)}</p>
    <div class="stats"><div class="bar"><i style="width:${done / COLN * 100}%"></i></div><b>${T(`Test ishlangan mavzular: ${done} / ${COLN}`, `Тем с пройденным тестом: ${done} / ${COLN}`)}</b></div></div></div>
  <main class="wrap">
    <a class="gbanner purple" href="#game" data-glevel="c"><span class="gb-ic">🎮</span><span><b>${T("Kolokatsiyalarni o'yinda o'rganing", 'Учите коллокации в игре')}</b><small>${T('Darslar, XP va ★ yulduzlar', 'Уроки, XP и ★ звёзды')}</small></span></a>
    <div class="search"><input id="cq" type="search" placeholder="${T('Kolokatsiya qidirish: make friends, qarz…', 'Поиск: make friends, долг…')}" aria-label="Search" autocomplete="off"><div id="cres"></div></div>
    <div class="grid">${COL.units.map(u => { const b = colBest(u.n), c = crowns(u.n, 'c');
      return `<a class="tile col" href="#col-${u.n}"><span class="no">${u.n}</span><span class="em">${picHTML(u.pic)}</span>
        <b>${esc(u.en)}</b><small>${esc(tr(u))} · ${esc(tr2(u))}</small>
        <span class="mini"><span>${u.words.length} ${T('ta', 'шт.')}</span><span style="margin-left:auto">${b != null ? `📝 ${b}/10` : ''} <span class="star">${'★'.repeat(c)}</span></span></span></a>`; }).join('')}</div>
  </main>`;
}
function colSearch(q) {
  q = norm(q); if (q.length < 2) return '';
  const hits = [];
  for (const u of COL.units) u.words.forEach(w => { if ([w.en, w.alt, w.uz, w.ru].some(x => norm(x || '').includes(q))) hits.push([u, w]); });
  if (!hits.length) return `<p class="hint">${T('Hech narsa topilmadi.', 'Ничего не найдено.')}</p>`;
  return `<div class="results">${hits.slice(0, 20).map(([u, w]) =>
    `<a href="#col-${u.n}"><span style="font-size:24px">${picHTML(u.pic)}</span><span><b>${esc(w.en)}</b> — ${esc(tr(w))}</span><span class="hint">${esc(u.en)}</span></a>`).join('')}</div>`;
}
function colTopicPage(n) {
  const u = COL.units[n - 1], b = colBest(n), x = (P.g.cx || {})[n] || {}, c = crowns(n, 'c');
  return `${appbar(`<a class="ib" href="#col">← Collocations</a><span class="crumb">${n}/${COLN}</span>`)}
  <div class="uhead col"><div class="wrap">
    <a class="ib" href="#col-${n - 1}" ${n === 1 ? 'hidden' : ''} aria-label="‹">‹</a>
    <h2>${picHTML(u.pic)} ${n}. ${esc(u.en)}<small>${esc(tr(u))} · ${esc(tr2(u))} · ${u.words.length} ${T('ta kolokatsiya', 'коллокаций')}</small></h2>
    <a class="ib" href="#col-${n + 1}" ${n === COLN ? 'hidden' : ''} aria-label="›">›</a></div></div>
  <main class="wrap">
    <div class="cacts">
      <button class="btn or" data-ctest="${n}">📝 ${T('Test ishlash (10 savol)', 'Пройти тест (10 вопросов)')}</button>
      <button class="btn" data-clesson="${n}">🎮 ${T("O'yin darsi", 'Игровой урок')} ${'★'.repeat(c)}${'☆'.repeat(3 - c)}</button>
      <span class="score">${b != null ? `${T('Eng yaxshi natija', 'Лучший результат')}: <b>${b}/10</b> · ${x.n} ${T('marta', 'раз')}` : ''}</span></div>
    <div class="clist">${u.words.map(w => `<div class="crow">
      <button class="say" data-say="${esc(w.en)}" aria-label="Listen">🔊</button>
      <div><b>${esc(w.en)}</b>${w.alt ? ` <span class="alt">= ${esc(w.alt)}</span>` : ''}
        <div class="ctr">${esc(tr(w))}</div><div class="ctr2">${esc(tr2(w))}</div>
        ${w.ex ? `<div class="cex"><button class="say sm" data-say="${esc(w.ex)}" aria-label="Listen">🔊</button><i>${esc(w.ex)}</i></div>` : ''}</div></div>`).join('')}</div>
    <div class="row" style="justify-content:space-between;margin:20px 0 40px">
      ${n > 1 ? `<a class="btn" href="#col-${n - 1}">‹ ${esc(COL.units[n - 2].en)}</a>` : '<span></span>'}
      ${n < COLN ? `<a class="btn" href="#col-${n + 1}">${esc(COL.units[n].en)} ›</a>` : ''}</div>
  </main>`;
}
// gap questions: blank out one content word of the collocation
const STOPW = new Set("a an the of to in on at for with and or is it its it's one one's someone someone's smb smth something be as by from up out off your you my me his her their our that this not".split(' '));
function gapSplit(en) {
  const ws = en.split(' '), cand = [];
  ws.forEach((w, k) => { const core = w.replace(/^[^A-Za-z]+|[^A-Za-z'-]+$/g, ''); if (core.length >= 3 && !STOPW.has(core.toLowerCase())) cand.push(k); });
  if (!cand.length) return null;
  const k = cand[Math.floor(Math.random() * cand.length)], w = ws[k], core = w.replace(/^[^A-Za-z]+|[^A-Za-z'-]+$/g, ''), at = w.indexOf(core);
  return { word: core, pre: [...ws.slice(0, k), w.slice(0, at)].join(' ').replace(/ $/, k ? ' ' : ''), post: w.slice(at + core.length) + (k < ws.length - 1 ? ' ' + ws.slice(k + 1).join(' ') : '') };
}
function gapOpts(u, i, ans) {
  const seen = new Set([norm(ans)]), out = [ans];
  for (const j of shuffled(u.words.map((_, k) => k))) {
    if (out.length === 4) break; if (j === i) continue;
    const g = gapSplit(u.words[j].en); if (g && !seen.has(norm(g.word))) { seen.add(norm(g.word)); out.push(g.word); }
  }
  return shuffled(out);
}

// =====================================================================
// ---------- GAME (Duolingo-style): path, lessons, XP, streak, review, speed, weekly ranking ----------
// P.g = { xp, st (streak), last (day no), wk (week no), wxp (week XP), day:{dayNo:xp}, c:{unitKey:crowns 0-3}, rv:{wordKey:[box,dueDay]}, sp (speed best), ls (lessons) }
const GOAL = 30;
const dayNo = (ms = Date.now()) => Math.floor((ms - new Date(ms).getTimezoneOffset() * 6e4) / 864e5);
const weekNo = d => Math.floor((d + 3) / 7);           // weeks start on Monday
const newG = () => ({ xp: 0, st: 0, last: -9, wk: 0, wxp: 0, day: {}, c: {}, rv: {}, sp: 0, ls: 0 });
const fixG = g => ({ ...newG(), ...(g || {}) });
const streakOf = g => g && g.last >= dayNo() - 1 ? g.st || 0 : 0;
const weekXP = g => g && g.wk === weekNo(dayNo()) ? g.wxp || 0 : 0;
const todayXP = g => (g && g.day && g.day[dayNo()]) || 0;
let gDirty = false, G = null;
function addXP(n) {
  const g = P.g, d = dayNo();
  if (g.last !== d) { g.st = g.last === d - 1 ? (g.st || 0) + 1 : 1; g.last = d; }
  if (g.wk !== weekNo(d)) { g.wk = weekNo(d); g.wxp = 0; }
  g.xp += n; g.wxp += n; g.day[d] = (g.day[d] || 0) + n;
  for (const k in g.day) if (+k < d - 13) delete g.day[k];
  gDirty = true; scheduleSave();
}
const boardRow = () => ({ name: `${me.profile.firstName} ${(me.profile.lastName || '')[0] || ''}.`, wk: P.g.wk, wxp: P.g.wxp, xp: P.g.xp, st: P.g.st, last: P.g.last });
const crowns = (n, lv = GLV) => P.g.c[bkey(n, lv)] || 0;
const unlocked = (n, lv = GLV) => n === 1 || crowns(n - 1, lv) > 0;
const parseKey = k => { const lv = lvOfKey(k), [n, i] = k.replace(/^[epic]/, '').split(':').map(Number); return { lv, n, i }; };
const dueWords = () => Object.keys(P.g.rv).filter(k => P.g.rv[k][1] <= dayNo());

// ----- question builder -----
const pick = (arr, n) => shuffled(arr).slice(0, n);
function optsFor(u, i, val, extra = () => true) {
  const ans = val(u.words[i]), seen = new Set([norm(ans)]), out = [ans];
  for (const j of shuffled(u.words.map((_, k) => k))) {
    if (out.length === 4) break;
    const v = val(u.words[j]); if (j === i || seen.has(norm(v)) || !extra(u.words[j])) continue;
    seen.add(norm(v)); out.push(v);
  }
  return { ans, opts: shuffled(out) };
}
function mkQ(t, lv, n, i) {
  const u = ALL[lv].units[n - 1], w = u.words[i], en = base(w.en), q = { t, lv, n, i, say: en };
  const E = x => base(x.en);
  if (t === 'pic') Object.assign(q, optsFor(u, i, E, x => x.pic !== w.pic));
  else if (t === 'tr') Object.assign(q, optsFor(u, i, tr));
  else if (t === 'rev' || t === 'listen') Object.assign(q, optsFor(u, i, E));
  else if (t === 'fill') { const m = findIn(en, w.ex); Object.assign(q, optsFor(u, i, E), { pre: w.ex.slice(0, m.index), post: w.ex.slice(m.index + m[0].length) }); }
  else if (t === 'type' || t === 'hear') {
    const p = cPrompt(w); q.prompt = p.q; q.ans = en;
    q.accept = t === 'hear' ? [norm(en)] : u.words.filter(x => x[p.lang] === p.q).map(x => norm(E(x)));
  }
  else if (t === 'tiles') { q.ans = en; const extra = pick('aeiourstlnm'.split('').filter(c => !en.toLowerCase().includes(c)), 2); q.tiles = shuffled([...en.split(''), ...extra]); q.prompt = cPrompt(w).q; }
  else if (t === 'gap' || t === 'gapt') {
    const g = gapSplit(w.en); Object.assign(q, { pre: g.pre, post: g.post, ans: g.word, say: w.en });
    if (t === 'gap') q.opts = gapOpts(u, i, g.word); else q.accept = [norm(g.word)];
  }
  else if (t === 'match') {
    const seen = new Set(), ids = [i];  seen.add(tr(w));
    for (const j of shuffled(u.words.map((_, k) => k))) { if (ids.length === 4) break; if (!seen.has(tr(u.words[j]))) { seen.add(tr(u.words[j])); ids.push(j); } }
    q.ids = ids; q.right = shuffled(ids);
  }
  return q;
}
// 'pic' only for words whose picture clearly shows the word (w.pk), so the answer can be found from the picture
const fits = (t, w) => t === 'pic' ? !!w.pk : t === 'gap' || t === 'gapt' ? !!gapSplit(w.en) : t === 'fill' ? !!findIn(base(w.en), w.ex)
  : t === 'tiles' ? /^[A-Za-z]{2,11}$/.test(base(w.en)) : true;
const PLAN = [
  ['pic', 'tr', 'listen', 'rev', 'match', 'pic', 'tr', 'listen', 'rev', 'fill'],
  ['tr', 'fill', 'type', 'listen', 'tiles', 'match', 'rev', 'type', 'pic', 'fill'],
  ['type', 'hear', 'fill', 'tiles', 'match', 'type', 'tr', 'hear', 'fill', 'tiles']];
const PLANC = [
  ['tr', 'rev', 'listen', 'gap', 'match', 'tr', 'rev', 'gap', 'listen', 'tr'],
  ['gap', 'rev', 'listen', 'tr', 'match', 'gap', 'rev', 'gap', 'listen', 'tr'],
  ['gap', 'gapt', 'listen', 'rev', 'match', 'gapt', 'gap', 'rev', 'gapt', 'listen']];
const CTEST = ['tr', 'rev', 'gap', 'listen', 'gap', 'rev', 'tr', 'gap', 'listen', 'gapt'];
function makeLesson(lv, n, fixed) {
  const u = ALL[lv].units[n - 1], plan = fixed ? shuffled(fixed) : (lv === 'c' ? PLANC : PLAN)[Math.min(2, crowns(n, lv))];
  let pool = shuffled(u.words.map((_, k) => k)); const qs = [];
  for (const t of plan) {
    let j = pool.findIndex(k => fits(t, u.words[k]));
    const tt = j < 0 ? 'tr' : t; if (j < 0) j = 0;
    if (!pool.length) pool = shuffled(u.words.map((_, k) => k));
    qs.push(mkQ(tt, lv, n, pool.splice(j, 1)[0]));
  }
  return qs;
}
function startPlay(mode, n, lv = GLV) {
  okRun = 0;
  const base0 = { mode, lv, n, hearts: 3, done: 0, correct: 0, wrong: 0, res: null, seen: new Set() };
  if (mode === 'lesson') { if (!unlocked(n, lv)) { toast(T("Avval oldingi darsni tugating 🔒", 'Сначала пройдите предыдущий урок 🔒')); return; } G = { ...base0, queue: makeLesson(lv, n) }; }
  else if (mode === 'ctest') G = { ...base0, lv: 'c', queue: makeLesson('c', n, CTEST) };
  else if (mode === 'review') {
    const due = shuffled(dueWords()).slice(0, 10);
    if (!due.length) { toast(T("Hozircha takrorlash yo'q. Xato qilgan so'zlaringiz shu yerga tushadi.", 'Пока нечего повторять. Сюда попадают слова с ошибками.')); return; }
    G = { ...base0, queue: due.map(k => { const p = parseKey(k); const ts = p.lv === 'c' ? ['tr', 'rev', 'gap'] : ['tr', 'rev', 'type']; return mkQ(ts[Math.floor(Math.random() * 3)], p.lv, p.n, p.i); }) };
  } else if (mode === 'speed') {
    const ws = []; ALL[lv].units.forEach(u => { if (crowns(u.n, lv) > 0 || u.n === 1) ws.push(...u.words.map((w, i) => ({ w, u }))); });
    G = { mode, pool: ws, score: 0, wrong: 0, t0: Date.now(), res: null }; nextSpeed();
    clearInterval(startPlay.timer); startPlay.timer = setInterval(tickSpeed, 200);
  }
  G.total = G.queue ? G.queue.length : 0; resetQ();
  view.page = 'play'; render(); scrollTo(0, 0); autoSay();
}
function resetQ() { if (!G) return; Object.assign(G, { sel: null, typed: '', pickd: [], matched: [], ml: null, mbad: null, state: 'ask' }); }
const curQ = () => G && G.queue && G.queue[0];
function autoSay() { const q = curQ(); if (q && (q.t === 'listen' || q.t === 'hear')) setTimeout(() => speak(q.say), 250); }
function addReview(q) { P.g.rv[key(q.n, q.i, q.lv)] = [0, dayNo()]; }
function gCheck() {
  const q = curQ(); if (!q || G.state !== 'ask' || q.t === 'match') return;
  let ok;
  if (q.opts) { if (G.sel == null) return; ok = q.opts[G.sel] === q.ans; }
  else if (q.t === 'tiles') { G.typed = G.pickd.map(k => q.tiles[k]).join(''); if (!G.typed) return; ok = norm(G.typed) === norm(q.ans); }
  else { G.typed = ($('#gin') || {}).value || ''; if (!G.typed.trim()) return; ok = q.accept.includes(norm(G.typed)); }
  G.state = ok ? 'ok' : 'bad';
  const k = key(q.n, q.i, q.lv);
  if (ok) {
    G.correct++;
    if (G.mode === 'review' && !G.seen.has(k) && P.g.rv[k]) { const b = P.g.rv[k][0] + 1; if (b >= 5) delete P.g.rv[k]; else P.g.rv[k] = [b, dayNo() + [1, 2, 4, 7, 14][b - 1]]; }
  } else {
    G.wrong++; G.seen.add(k); addReview(q);
    if (G.mode === 'lesson') G.hearts--;
    G.queue.push({ ...q, opts: q.opts && shuffled(q.opts), tiles: q.tiles && shuffled(q.tiles) });
  }
  if (ok) sfx('ok'); else { sfx('bad'); setTimeout(() => speak(q.say), 650); }
  render();
}
function gNext() {
  if (!G || G.state === 'ask') return;
  if (G.state === 'ok') G.done++;
  G.queue.shift();
  if (G.mode === 'lesson' && G.hearts <= 0) { G.res = { fail: true }; sfx('fail'); scheduleSave(); render(); return; }
  if (!G.queue.length) return finishPlay();
  resetQ(); render(); autoSay();
}
// Anti-farming: XP is for NEW progress. Replays of a ★★★ lesson give 5 XP once per lesson per day
// (only with ≥80% accuracy) and at most REPLAY_CAP XP per day in total.
const REPLAY_CAP = 15, SPEED_CAP = 20;
const todayCount = (arr) => arr && arr[0] === dayNo() ? arr[1] : 0;   // [day, value] pairs reset every day
function finishPlay() {
  let xp, note = '';
  const acc = Math.round(G.correct / Math.max(1, G.correct + G.wrong) * 100), d = dayNo();
  if (G.mode === 'lesson') {
    const k = bkey(G.n, G.lv), c = P.g.c[k] || 0, perfect = G.hearts === 3;
    P.g.lx = P.g.lx || {}; const played = todayCount(P.g.lx[k]);
    if (c === 0) xp = 15 + (perfect ? 5 : 0);
    else if (c < 3) xp = 10 + (perfect ? 5 : 0);
    else {
      const used = todayCount(P.g.rx);
      if (played) { xp = 0; note = T("Bu darsdan bugun XP olgansiz. Yangi darsga o'ting yoki xatolarni takrorlang.", 'За этот урок сегодня XP уже получен. Переходите к новому уроку или повторяйте ошибки.'); }
      else if (acc < 80) { xp = 0; note = T("Takroriy darsda XP olish uchun kamida 80% to'g'ri javob kerak.", 'Чтобы получить XP за повтор, нужно минимум 80% верных ответов.'); }
      else if (used >= REPLAY_CAP) { xp = 0; note = T(`Takroriy darslardan bugungi limit (${REPLAY_CAP} XP) tugadi. Yangi darslar to'liq XP beradi!`, `Дневной лимит XP за повторы (${REPLAY_CAP}) исчерпан. Новые уроки дают полный XP!`); }
      else { xp = 5; P.g.rx = [d, used + 5]; }
    }
    P.g.lx[k] = [d, played + 1];
    for (const x in P.g.lx) if (P.g.lx[x][0] !== d) delete P.g.lx[x];
    if (c < 3) P.g.c[k] = c + 1;
    P.g.ls = (P.g.ls || 0) + 1;
  } else if (G.mode === 'ctest') {
    // collocation test: score = questions right on the first try; no XP (XP comes from game lessons)
    xp = 0; const sc = Math.max(0, G.total - G.seen.size); P.g.cx = P.g.cx || {};
    const r = P.g.cx[G.n] = P.g.cx[G.n] || { n: 0 }; const best = sc > (r.b || -1);
    r.n = (r.n || 0) + 1; if (best) r.b = sc; r.t = Date.now(); G.score = sc;
    note = (best ? T('🎉 Yangi eng yaxshi natija!', '🎉 Новый лучший результат!') + ' ' : '') + T("Xato qilingan kolokatsiyalar «Takrorlash»ga qo'shildi.", 'Ошибки добавлены в «Повторение».');
  } else xp = 2 * Math.max(0, G.total - G.seen.size);   // review: only words answered right the first time
  if (xp) addXP(xp); else { gDirty = true; scheduleSave(); }
  G.res = { xp, acc, note };
  sfx('done'); render();
}
// ----- speed game -----
function nextSpeed() {
  const a = G.pool[Math.floor(Math.random() * G.pool.length)], good = Math.random() < 0.5;
  let shown = tr(a.w);
  if (!good) { for (let k = 0; k < 20; k++) { const b = G.pool[Math.floor(Math.random() * G.pool.length)]; if (tr(b.w) !== shown) { shown = tr(b.w); break; } } }
  G.cur = { en: base(a.w.en), pic: a.w.pic, shown, ok: shown === tr(a.w) };
}
function tickSpeed() {
  if (!G || G.mode !== 'speed' || G.res) { clearInterval(startPlay.timer); return; }
  const left = Math.max(0, 60 - (Date.now() - G.t0) / 1000), el = $('#sptime');
  if (el) { el.style.width = left / 60 * 100 + '%'; $('#spsec').textContent = Math.ceil(left); }
  if (left <= 0) {
    clearInterval(startPlay.timer);
    // guessing gives nothing: points = right − wrong; XP max 10 per game and SPEED_CAP per day
    const pts = Math.max(0, G.score - G.wrong), used = todayCount(P.g.sx), best = pts > (P.g.sp || 0);
    const xp = Math.max(0, Math.min(10, Math.round(pts / 2), SPEED_CAP - used));
    G.pts = pts; if (xp) P.g.sx = [dayNo(), used + xp];
    G.note = used + xp >= SPEED_CAP ? T(`Tezlik o'yinidan bugungi limit: ${SPEED_CAP} XP.`, `Дневной лимит XP в игре на скорость: ${SPEED_CAP}.`) : '';
    if (best) P.g.sp = pts;
    if (xp) addXP(xp); else { gDirty = true; scheduleSave(); }
    G.res = { xp, best }; sfx('done'); render();
  }
}
function speedAnswer(yes) {
  if (!G || G.mode !== 'speed' || G.res) return;
  const ok = yes === G.cur.ok; if (ok) G.score++; else G.wrong++;
  G.flash = ok ? 'ok' : 'bad'; sfx(ok ? 'ok' : 'bad'); nextSpeed(); render();
}

// ----- pages -----
function gameStats() {
  const g = P.g, st = streakOf(g), t = todayXP(g);
  return `<div class="gstats">
    <span class="gchip" title="${T('Ketma-ket kunlar', 'Дней подряд')}">🔥 <b>${st}</b> ${T('kun', 'дн.')}</span>
    <span class="gchip" title="${T('Bugungi XP', 'XP сегодня')}">⚡ <b>${t}</b>/${GOAL} XP</span>
    <span class="gchip" title="${T('Jami XP', 'Всего XP')}">💎 <b>${g.xp}</b></span></div>`;
}
function gamePage() {
  const g = P.g, due = dueWords().length, t = todayXP(g);
  let cur = ALL[GLV].units.find(u => unlocked(u.n) && !crowns(u.n)); cur = cur ? cur.n : 0;
  return `${appbar(`<a class="ib" href="#level-${LV}">← ${T('Unitlar', 'Юниты')}</a><span class="crumb"><span class="lv">${esc(ALL[GLV].name)}</span>🎮 ${T("O'yin", 'Игра')}</span>`)}
  <main class="wrap game">
    ${gameStats()}
    <div class="goal"><div class="bar"><i style="width:${Math.min(100, t / GOAL * 100)}%"></i></div><small>${t >= GOAL ? T('🎯 Kunlik maqsad bajarildi!', '🎯 Дневная цель выполнена!') : T(`Kunlik maqsad: ${GOAL} XP`, `Цель на день: ${GOAL} XP`)}</small></div>
    <div class="gacts">
      <button class="gbtn" data-gact="review">🔁 ${T('Xatolarni takrorlash', 'Повторить ошибки')}${due ? `<em>${due}</em>` : ''}</button>
      <button class="gbtn" data-gact="speed">⏱️ ${T('Tezlik o\'yini', 'Игра на скорость')}${g.sp ? `<em class="lt">${T('rekord', 'рекорд')} ${g.sp}</em>` : ''}</button>
      <a class="gbtn" href="#board">🏆 ${T('Haftalik reyting', 'Рейтинг недели')}</a></div>
    <div class="levels" role="tablist">${[...LEVELS, ['c', '🧩 Collocations']].map(([c, n]) => `<button class="lvl" data-glevel="${c}" aria-selected="${c === GLV}"><b>${n}</b><small>${ALL[c].units.filter(u => crowns(u.n, c)).length}/${UNITS(c)}</small></button>`).join('')}</div>
    <div class="path">${ALL[GLV].units.map(u => {
      const c = crowns(u.n), open = unlocked(u.n), x = Math.round(Math.sin(u.n * 0.85) * 34);
      return `<button class="node ${c >= 3 ? 'gold' : c ? 'done' : open ? 'open' : 'lock'} ${u.n === cur ? 'cur' : ''}" data-lesson="${u.n}" style="--x:${x}%">
        ${u.n === cur ? `<span class="start">${T('BOSHLASH', 'НАЧАТЬ')}</span>` : ''}
        <span class="disc">${open ? picHTML(u.pic || u.words[0].pic) : '🔒'}</span>
        <span class="crowns">${'★'.repeat(c)}${'☆'.repeat(3 - c)}</span>
        <small>${u.n}. ${esc(u.en)}</small></button>`; }).join('')}</div>
    <p class="hint" style="text-align:center;margin:20px 0 40px">${T("Har bir dars — 10 ta savol va 3 ta ❤️. Darsni 3 marta o'tsangiz ★★★ bo'ladi, har safar qiyinroq. Yangi dars — 20 XP gacha, ★★★ darsni takrorlash — kuniga bir marta 5 XP. Xato qilgan so'zlar «Takrorlash»ga tushadi.", 'Каждый урок — 10 вопросов и 3 ❤️. Пройдите урок 3 раза — ★★★, каждый раз сложнее. Новый урок — до 20 XP, повтор урока ★★★ — 5 XP раз в день. Слова с ошибками попадают в «Повторение».')}</p>
  </main>`;
}
const QTITLE = {
  pic: ["Bu nima? To'g'ri so'zni tanlang", 'Что это? Выберите слово'],
  tr: ["Tarjimasini tanlang", 'Выберите перевод'],
  rev: ["Inglizchasini tanlang", 'Выберите английское слово'],
  listen: ["Eshiting va tanlang", 'Послушайте и выберите'],
  fill: ["Bo'sh joyni to'ldiring", 'Заполните пропуск'],
  type: ["Inglizcha yozing", 'Напишите по-английски'],
  hear: ["Eshitganingizni yozing", 'Напишите, что слышите'],
  tiles: ["Harflardan so'z tuzing", 'Составьте слово из букв'],
  match: ["Juftlarini toping", 'Найдите пары'],
  gap: ["Tushib qolgan so'zni tanlang", 'Выберите пропущенное слово'],
  gapt: ["Tushib qolgan so'zni yozing", 'Впишите пропущенное слово'] };
function qHTML(q) {
  const u = ALL[q.lv].units[q.n - 1], w = u.words[q.i], dis = G.state !== 'ask' ? 'disabled' : '';
  const head = `<h2 class="qt">${T(...QTITLE[q.t])}</h2>`;
  const opts = (show = x => esc(x)) => `<div class="gopts">${q.opts.map((o, k) => {
    const cls = G.state === 'ask' ? (G.sel === k ? 'sel' : '') : o === q.ans ? 'right' : G.sel === k ? 'wrongo' : '';
    return `<button class="gopt ${cls}" data-gopt="${k}" ${dis}><span class="kb">${k + 1}</span>${show(o)}</button>`; }).join('')}</div>`;
  const sayBtn = (big) => `<button class="say ${big ? 'big' : ''}" data-say="${esc(q.say)}" aria-label="Listen">🔊</button>`;
  switch (q.t) {
    case 'pic': return head + `<div class="qbig pic">${picHTML(w.pic)}</div>` + opts();
    case 'tr': return head + `<div class="qbig">${sayBtn()}<b>${esc(q.say)}</b></div>` + opts();
    case 'rev': return head + `<div class="qbig"><b>${esc(tr(w))}</b></div>` + opts();
    case 'listen': return head + `<div class="qbig">${sayBtn(1)}<button class="say slow" data-sayslow="${esc(q.say)}">🐢</button></div>` + opts();
    case 'fill': return head + `<div class="qsent">${esc(q.pre)}<span class="blank">${G.sel != null ? esc(q.opts[G.sel]) : '_____'}</span>${esc(q.post)}</div><p class="hint">${esc(tr(w))}</p>` + opts();
    case 'type': return head + `<div class="qbig"><b>${esc(q.prompt)}</b></div><input id="gin" class="gin" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(G.typed)}" ${dis} placeholder="${T('Inglizcha yozing…', 'Пишите по-английски…')}">`;
    case 'hear': return head + `<div class="qbig">${sayBtn(1)}<button class="say slow" data-sayslow="${esc(q.say)}">🐢</button></div><input id="gin" class="gin" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(G.typed)}" ${dis} placeholder="${T('Eshitganingizni yozing…', 'Напишите, что слышите…')}">`;
    case 'tiles': return head + `<div class="qbig"><b>${esc(q.prompt)}</b></div>
      <div class="tline">${G.pickd.map((k, j) => `<button class="tile2" data-gundo="${j}" ${dis}>${esc(q.tiles[k])}</button>`).join('') || '&nbsp;'}</div>
      <div class="tbank">${q.tiles.map((c, k) => `<button class="tile2 ${G.pickd.includes(k) ? 'used' : ''}" data-gtile="${k}" ${dis || (G.pickd.includes(k) ? 'disabled' : '')}>${esc(c)}</button>`).join('')}</div>`;
    case 'gap': return head + `<div class="qsent">${esc(q.pre)}<span class="blank">${G.sel != null ? esc(q.opts[G.sel]) : '_____'}</span>${esc(q.post)}</div><p class="hint">${esc(tr(w))}</p>` + opts();
    case 'gapt': return head + `<div class="qsent">${esc(q.pre)}<span class="blank">_____</span>${esc(q.post)}</div><p class="hint">${esc(tr(w))}</p><input id="gin" class="gin" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(G.typed)}" ${dis} placeholder="${T("So'zni yozing…", 'Впишите слово…')}">`;
    case 'match': return head + `<div class="mgrid"><div>${q.ids.map(i => `<button class="gopt ${G.matched.includes(i) ? 'gone' : G.ml === i ? 'sel' : ''} ${G.mbad && G.mbad[0] === i ? 'wrongo' : ''}" data-gl="${i}" ${G.matched.includes(i) ? 'disabled' : ''}>${esc(base(u.words[i].en))}</button>`).join('')}</div>
      <div>${q.right.map(i => `<button class="gopt ${G.matched.includes(i) ? 'gone' : ''} ${G.mbad && G.mbad[1] === i ? 'wrongo' : ''}" data-gr="${i}" ${G.matched.includes(i) ? 'disabled' : ''}>${esc(tr(u.words[i]))}</button>`).join('')}</div></div>`;
  }
}
function playPage() {
  if (!G) { view.page = 'game'; return gamePage(); }
  const quit = `<button class="ib x" data-gact="quit" aria-label="${T('Chiqish', 'Выйти')}">✕</button>`;
  if (G.mode === 'speed') {
    if (G.res) return resultHTML('⏱️', T(`${G.pts} ball`, `${G.pts} очков`),
      [[`+${G.res.xp}`, 'XP'], [G.score, T("to'g'ri", 'верно')], [G.wrong, T('xato', 'ошибок')], [P.g.sp, T('rekord', 'рекорд')]],
      (G.res.best ? T('🎉 Yangi rekord!', '🎉 Новый рекорд!') : '') + `<small class="rwarn">${T("Ball = to'g'ri − xato. Taxmin qilib bosish foyda bermaydi.", 'Очки = верно − ошибки. Угадывать бесполезно.')}${G.note ? '<br>' + esc(G.note) : ''}</small>`);
    const left = Math.max(0, 60 - (Date.now() - G.t0) / 1000);
    return `<div class="play"><div class="ptop">${quit}<div class="pbar2 time"><i id="sptime" style="width:${left / 60 * 100}%"></i></div><b class="spn">⏱ <span id="spsec">${Math.ceil(left)}</span></b></div>
      <div class="pq speed ${G.flash || ''}"><h2 class="qt">${T("Tarjima to'g'rimi?", 'Перевод верный?')}</h2>
        <div class="qbig pic">${picHTML(G.cur.pic)}</div><div class="qbig"><b>${esc(G.cur.en)}</b></div><div class="qbig sub">= ${esc(G.cur.shown)}</div>
        <div class="spbtns"><button class="gbig no" data-gact="sp-no">✗ ${T("Noto'g'ri", 'Неверно')}</button><button class="gbig yes" data-gact="sp-yes">✓ ${T("To'g'ri", 'Верно')}</button></div>
        <p class="hint" style="text-align:center">${T('Ball', 'Очки')}: <b>${Math.max(0, G.score - G.wrong)}</b> · ✓${G.score} ✗${G.wrong} · ← / →</p></div></div>`;
  }
  if (G.res) {
    if (G.res.fail) return resultHTML('💔', T('Jonlar tugadi', 'Жизни закончились'), [[G.correct, T("to'g'ri", 'верно')], [G.wrong, T('xato', 'ошибок')]],
      T("Xavotir olmang — xato so'zlar «Takrorlash»ga qo'shildi.", 'Не страшно — слова с ошибками добавлены в «Повторение».'), true);
    if (G.mode === 'ctest') return resultHTML(G.score >= 8 ? '🎉' : G.score >= 5 ? '👍' : '📝', T(`Natija: ${G.score}/10`, `Результат: ${G.score}/10`),
      [[G.score + '/10', T('birinchi urinishda', 'с первой попытки')], [(P.g.cx[G.n].b) + '/10', T('eng yaxshi', 'лучший')], [P.g.cx[G.n].n, T('marta ishlandi', 'попыток')]],
      `<small class="rwarn">${esc(G.res.note)}</small>`, false, true);
    return resultHTML('🎉', G.mode === 'review' ? T('Takrorlash tugadi!', 'Повторение завершено!') : T('Dars tugadi!', 'Урок пройден!'),
      [[`+${G.res.xp}`, 'XP'], [G.res.acc + '%', T('aniqlik', 'точность')], ['🔥 ' + streakOf(P.g), T('kun ketma-ket', 'дней подряд')]],
      (G.mode === 'lesson' ? `${'★'.repeat(crowns(G.n, G.lv))}${'☆'.repeat(3 - crowns(G.n, G.lv))}` : '') + (G.res.note ? `<small class="rwarn">${esc(G.res.note)}</small>` : ''));
  }
  const q = curQ(), pct = G.done / G.total * 100;
  const hearts = G.mode === 'lesson' ? `<b class="hearts">${'❤️'.repeat(Math.max(0, G.hearts))}${'🤍'.repeat(3 - Math.max(0, G.hearts))}</b>` : '';
  const u = ALL[q.lv].units[q.n - 1], w = u.words[q.i];
  const foot = G.state === 'ask'
    ? (q.t === 'match' ? `<span class="hint">${T("Inglizcha so'zni, keyin tarjimasini bosing", 'Нажмите английское слово, затем перевод')}</span>` : `<button class="btn or gcheck" data-gact="check">${T('Tekshirish', 'Проверить')}</button>`)
    : `<div class="fb"><b>${G.state === 'ok' ? T("✅ Barakalla!", '✅ Отлично!') : T("❌ To'g'ri javob:", '❌ Правильный ответ:')}</b>
        ${G.state === 'bad' || q.t !== 'match' ? `<span>${esc(base(w.en))} — ${esc(tr(w))}</span>` : ''}</div>
       <button class="btn ${G.state === 'ok' ? 'or' : 'no'} gcheck" data-gact="next">${T('Davom etish', 'Дальше')}</button>`;
  return `<div class="play"><div class="ptop">${quit}<div class="pbar2"><i style="width:${pct}%"></i></div>${hearts}</div>
    <div class="pq">${qHTML(q)}</div>
    <div class="pfoot ${G.state}"><div class="wrap2">${foot}</div></div></div>`;
}
function resultHTML(icon, title, cards, note, retry) {
  return `<div class="play res"><div class="pq"><div class="ricon">${icon}</div><h2>${title}</h2>
    ${note ? `<p class="rnote">${note}</p>` : ''}
    <div class="rcards">${cards.map(([v, l]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join('')}</div>
    <div class="row" style="justify-content:center">${retry || G.mode === 'ctest' ? `<button class="btn" data-gact="again">↻ ${T('Qaytadan', 'Заново')}</button>` : G.mode === 'speed' ? `<button class="btn" data-gact="speed">↻ ${T('Yana', 'Ещё раз')}</button>` : ''}
      <button class="btn or" data-gact="quit">${T('Davom etish', 'Продолжить')}</button></div></div></div>`;
}
let board = null;
function boardPage() {
  if (!board) { board = 'loading'; backend.listBoard(weekNo(dayNo())).then(r => { board = r; render(); }).catch(() => { board = 'err'; render(); }); }
  const wk = weekNo(dayNo()), endDay = new Date((wk * 7 + 3) * 864e5 + new Date().getTimezoneOffset() * 6e4);
  const daysLeft = wk * 7 + 3 - dayNo();
  let list = Array.isArray(board) ? [...board] : [];
  const mine = { uid: me.uid, ...boardRow(), wxp: weekXP(P.g) };
  list = list.filter(r => r.uid !== me.uid && r.wxp > 0); if (!isAdmin()) list.push(mine);
  list.sort((a, b) => b.wxp - a.wxp);
  return `${appbar(`<a class="ib" href="#game">← 🎮 ${T("O'yin", 'Игра')}</a><span class="crumb">🏆 ${T('Haftalik reyting', 'Рейтинг недели')}</span>`)}
  <main class="wrap game" style="max-width:640px">
    ${gameStats()}
    <p class="hint" style="text-align:center">${T(`Har dushanba reyting yangilanadi. Hafta tugashiga ${daysLeft} kun qoldi.`, `Рейтинг обнуляется каждый понедельник. До конца недели: ${daysLeft} дн.`)}</p>
    ${board === 'loading' ? `<p class="empty">${T('Yuklanmoqda…', 'Загрузка…')}</p>` : board === 'err' ? `<p class="empty">${T("Reytingni yuklab bo'lmadi. O'qituvchi Firestore qoidalarini yangilashi kerak.", 'Не удалось загрузить рейтинг. Учителю нужно обновить правила Firestore.')}</p>` : ''}
    <ol class="board">${list.map((r, k) => `<li class="${r.uid === me.uid ? 'me' : ''}"><span class="rk">${['🥇', '🥈', '🥉'][k] || k + 1}</span><b>${esc(r.name)}</b>
      <span class="hint">🔥 ${r.last >= dayNo() - 1 ? r.st || 0 : 0}</span><span class="xp">${r.wxp} XP</span></li>`).join('')}</ol>
  </main>`;
}
function gameClick(d, t) {
  if (d.lesson) { startPlay('lesson', +d.lesson); return true; }
  if (d.glevel) { if (d.glevel === 'c') GLV = 'c'; else setLevel(d.glevel); if (location.hash === '#game') render(); else location.hash = 'game'; return true; }
  if (d.ctest) { startPlay('ctest', +d.ctest, 'c'); return true; }
  if (d.clesson) { GLV = 'c'; startPlay('lesson', +d.clesson, 'c'); return true; }
  if (!d.gact && !('gopt' in d) && !('gtile' in d) && !('gundo' in d) && !('gl' in d) && !('gr' in d)) return false;
  if ('gopt' in d) { if (G.state === 'ask') { G.sel = +d.gopt; const q = curQ(); if (q.t === 'rev' || q.t === 'pic' || q.t === 'listen') speak(q.opts[G.sel]); render(); } return true; }
  if ('gtile' in d) { if (G.state === 'ask') { G.pickd.push(+d.gtile); render(); } return true; }
  if ('gundo' in d) { if (G.state === 'ask') { G.pickd.splice(+d.gundo, 1); render(); } return true; }
  if ('gl' in d) { G.ml = +d.gl; G.mbad = null; speak(base(ALL[curQ().lv].units[curQ().n - 1].words[+d.gl].en)); render(); return true; }
  if ('gr' in d) {
    const q = curQ(); if (G.ml == null) return true;
    if (+d.gr === G.ml) { G.matched.push(G.ml); G.ml = null; G.mbad = null; if (G.matched.length === q.ids.length) { G.state = 'ok'; G.correct++; sfx('ok'); } else sfx('tap'); }
    else { G.mbad = [G.ml, +d.gr]; G.wrong++; G.ml = null; sfx('bad'); }
    render(); return true;
  }
  switch (d.gact) {
    case 'check': gCheck(); break;
    case 'next': gNext(); break;
    case 'quit': {
      clearInterval(startPlay.timer); const back = G && G.mode === 'ctest' ? '#col-' + G.n : '#game'; G = null;
      if (location.hash !== back) location.hash = back.slice(1); else { route(); }
      break; }
    case 'again': startPlay(G.mode, G.n, G.lv); break;
    case 'review': startPlay('review'); break;
    case 'speed': startPlay('speed'); break;
    case 'sp-yes': speedAnswer(true); break;
    case 'sp-no': speedAnswer(false); break;
  }
  return true;
}
function gameKey(e) {
  if (view.page !== 'play' || !G || !$('#modal').hidden) return false;
  if (G.mode === 'speed') { if (e.key === 'ArrowRight') speedAnswer(true); else if (e.key === 'ArrowLeft') speedAnswer(false); return true; }
  if (e.key === 'Enter') { e.preventDefault(); if (G.res) { gameClick({ gact: 'quit' }); } else if (G.state === 'ask') gCheck(); else gNext(); return true; }
  const q = curQ(); if (!q || G.state !== 'ask') return false;
  if (q.opts && /^[1-4]$/.test(e.key) && !e.target.matches('input')) { G.sel = +e.key - 1; render(); return true; }
  return false;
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
      <button class="chip" data-say="Hello! How are you? My name is Ali.">▶ ${T("Sinab ko'rish", 'Проверить')}</button>
      <button class="chip" data-act="sfx" aria-pressed="${L.sfx !== false}">🔔 ${T('Ovoz effektlari', 'Звуковые эффекты')}</button></div>
    ${enVoices().length ? '' : `<p class="msg err">${T("Bu brauzerda inglizcha ovoz topilmadi, shuning uchun so'zlar boshqa tilda (masalan, ruscha) o'qilyapti. Saytni <b>Google Chrome</b> yoki <b>Microsoft Edge</b>'da oching.",
      'В этом браузере нет английского голоса, поэтому слова читаются с другим акцентом. Откройте сайт в <b>Google Chrome</b> или <b>Microsoft Edge</b>.')}</p>`}
    <p class="hint">${T("★ — shu qurilmadagi eng tabiiy ovoz. Chrome'da «Google US English» eng yaxshisi.",
      '★ — самый естественный голос на этом устройстве. В Chrome лучший — «Google US English».')}</p>
    <div class="rules"><h3 style="margin:16px 0 4px">📖 ${T("O'qilishi qoidalari", 'Правила чтения')}</h3><p class="hint">${T("Amerika talaffuzi, o'zbek lotin harflarida.", 'Американское произношение, русскими буквами.')}</p>
      <dl>${rules.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div>
    ${backend.demo ? `<button class="btn sm" data-act="reset-demo">🧪 ${T("Demo ma'lumotlarini tozalash", 'Сбросить демо-данные')}</button>` : ''}
  </div>`;
  m.hidden = false; loadVoices();
}
function toggleMenu(btn) {
  const old = $('.menu'); if (old) { old.remove(); btn && btn.setAttribute('aria-expanded', 'false'); return; }
  const div = document.createElement('div'); div.className = 'menu';
  div.innerHTML = `<div class="who"><b>${esc(me.profile.firstName)} ${esc(me.profile.lastName)}</b><small>${esc(shownLogin(me.email))}</small></div>
    ${view.page === 'admin' ? `<a href="#level-${LV}">📘 ${T("O'quv sahifasi", 'Учебная страница')}</a>` : ''}
    ${isAdmin() && view.page !== 'admin' ? `<a href="#admin">🛠️ Admin panel</a>` : ''}
    ${view.page !== 'admin' ? `<a href="#game">🎮 ${T("O'yin", 'Игра')}</a><a href="#board">🏆 ${T('Reyting', 'Рейтинг')}</a>` : ''}
    <button data-lang="${LANG === 'ru' ? 'uz' : 'ru'}">🌐 ${LANG === 'ru' ? "O'zbekcha" : 'Русский'}</button>
    <button data-act="settings">⚙️ ${T('Sozlamalar', 'Настройки')}</button><button data-act="chpass">🔑 ${T("Parolni o'zgartirish", 'Сменить пароль')}</button><button data-act="logout">🚪 ${T('Chiqish', 'Выйти')}</button>`;
  $('.appbar').appendChild(div); btn && btn.setAttribute('aria-expanded', 'true');
}

// ----- admin -----
async function loadAdmin() {
  admin.loading = true;
  try { [admin.users, admin.logins] = await Promise.all([backend.listUsers(), backend.listLogins(300)]); }
  catch (e) { admin.users = []; admin.logins = []; toast(errText(e)); }
  if (!loadAdmin.filled && admin.users.length) { loadAdmin.filled = true; backend.backfillAccounts(admin.users).catch(() => { loadAdmin.filled = false; }); }
  admin.loading = false; if (view.page === 'admin') render();
}
function students() {
  return (admin.users || []).filter(u => !ADMINS.includes((u.email || '').toLowerCase())).map(u => ({ ...u, s: stats(u.learned, u.ex), g: fixG(u.g) }));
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
    loginCount: u.loginCount || 0, b: u.s.b.pct, e: u.s.e.pct, p: u.s.p.pct, i: u.s.i.pct, all: u.s.all.pct, n: u.s.all.n, sh: u.s.all.s, xp: u.g.xp, st: streakOf(u.g) }[k]);
  const rows = list.filter(u => !q || norm(`${u.firstName} ${u.lastName} ${shownLogin(u.email)} ${u.email}`).includes(q))
    .sort((a, b) => { const x = val(a, admin.sort), y = val(b, admin.sort); return (x > y ? 1 : x < y ? -1 : 0) * admin.dir; });
  const th = (k, l, num) => `<th class="${num ? 'num' : ''}"><button data-sort="${k}">${l}${admin.sort === k ? (admin.dir > 0 ? ' ▲' : ' ▼') : ''}</button></th>`;
  return `<div class="cards">
      <div class="stat"><b>${list.length}</b><span>Jami o'quvchilar</span></div>
      <div class="stat"><b>${today}</b><span>Bugun kirgan</span></div>
      <div class="stat"><b>${week}</b><span>7 kunda faol</span></div>
      <div class="stat"><b>${avg}%</b><span>O'rtacha progress</span></div></div>
    <div class="toolbar"><input id="aq" type="search" placeholder="Ism, familiya yoki email bo'yicha qidirish" value="${esc(admin.q)}">
      <button class="btn" data-act="csv">⬇️ Excel (CSV)</button></div>
    ${rows.length ? `<div class="scroll"><table class="t st-list"><thead><tr>${th('name', 'Familiya, ism')}${th('email', 'Email')}${th('createdAt', "Ro'yxatdan o'tgan")}${th('lastLogin', 'Oxirgi kirish')}${th('loginCount', 'Kirishlar', 1)}${th('b', 'Beginner')}${th('e', 'Elementary')}${th('p', 'Pre-Int')}${th('i', 'Intermed.')}${th('all', 'Umumiy')}${th('n', 'Urinishlar', 1)}${th('sh', 'Javob ko\'rdi', 1)}${th('xp', '💎 XP', 1)}${th('st', '🔥', 1)}</tr></thead>
    <tbody>${rows.map(u => `<tr data-student="${esc(u.uid)}">
      <td class="c-name"><span class="dot ${u.lastLogin && t - u.lastLogin < day ? '' : 'off'}"></span><b>${esc(u.lastName)} ${esc(u.firstName)}</b></td>
      <td class="c-email">${esc(shownLogin(u.email))}</td><td class="c-reg" data-l="Ro'yxatdan:">${fmtDate(u.createdAt)}</td><td class="c-last" data-l="Oxirgi kirish:" title="${fmtTime(u.lastLogin)}">${ago(u.lastLogin)}</td>
      <td class="num c-cnt" data-l="Kirishlar:">${u.loginCount || 0}</td><td data-l="Beginner">${pbar(u.s.b.pct)}</td><td data-l="Elementary">${pbar(u.s.e.pct)}</td><td data-l="Pre-Int">${pbar(u.s.p.pct)}</td><td data-l="Intermed.">${pbar(u.s.i.pct)}</td><td class="c-all" data-l="Umumiy">${pbar(u.s.all.pct)}</td><td class="num" data-l="Urinishlar:">${u.s.all.n}</td><td class="num${u.s.all.s > u.s.all.n / 2 && u.s.all.s > 2 ? ' warn' : ''}" data-l="Javob ko'rdi:">${u.s.all.s}</td><td class="num" data-l="XP:">${u.g.xp}</td><td class="num" data-l="Streak:">${streakOf(u.g)}</td></tr>`).join('')}</tbody></table></div>`
    : `<p class="empty">${list.length ? 'Hech kim topilmadi.' : "Hali hech kim ro'yxatdan o'tmagan. Saytingiz linkini o'quvchilarga yuboring."}</p>`}
    <p class="hint">Foiz = (o'rganilgan so'zlar ulushi + mashqlar ballari ulushi) / 2. Mashq bali — har bir variantning faqat birinchi tekshiruvi (javoblarni ko'rgandan keyingi urinishlar hisoblanmaydi). «Javob ko'rdi» — o'quvchi necha marta javoblarni ochgani. Eski tizimdagi ballar hisobga olinmaydi. Qatorni bosing — unitlar bo'yicha batafsil.</p>`;
}
function studentDetail(uid) {
  const u = students().find(x => x.uid === uid); if (!u) return;
  const m = $('#modal');
  m.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><button class="btn sm x" data-act="close">✕</button>
    <h2>${esc(u.lastName)} ${esc(u.firstName)}</h2><p class="hint">${esc(shownLogin(u.email))} · ro'yxatdan o'tgan: ${fmtDate(u.createdAt)} · oxirgi kirish: ${fmtTime(u.lastLogin)} · kirishlar: ${u.loginCount || 0}</p>
    <div class="cards">${LEVELS.map(([c, n]) => `<div class="stat"><b>${u.s[c].pct}%</b><span>${n}: ${u.s[c].w}/${WORDS(c)} so'z · ${u.s[c].x}/${POINTS(c)} ball · ${u.s[c].n} urinish · ${u.s[c].s} marta javob ko'rdi</span></div>`).join('')}
      <div class="stat"><b>${u.s.all.pct}%</b><span>Umumiy</span></div></div>
    <div class="cards"><div class="stat"><b>🎤 ${Object.values(u.g.sk || {}).filter(x => x.done).length}/${SPN}</b><span>Speaking: tugatilgan darslar${Object.keys(u.g.sk || {}).length ? ' · boshlangan ' + Object.keys(u.g.sk).length : ''}</span></div>
      <div class="stat"><b>🧩 ${Object.keys(u.g.cx || {}).length}/${COLN}</b><span>Collocations: test ishlangan mavzular${Object.keys(u.g.cx || {}).length ? ' · o\'rtacha ' + Math.round(Object.values(u.g.cx).reduce((s, x) => s + (x.b || 0), 0) / Object.keys(u.g.cx).length * 10) + '%' : ''}</span></div></div>
    <div class="cards"><div class="stat"><b>💎 ${u.g.xp}</b><span>Jami XP · bu hafta ${weekXP(u.g)}</span></div><div class="stat"><b>🔥 ${streakOf(u.g)}</b><span>kun ketma-ket</span></div>
      <div class="stat"><b>🎮 ${u.g.ls || 0}</b><span>o'yin darsi o'tilgan</span></div><div class="stat"><b>⏱️ ${u.g.sp || 0}</b><span>tezlik rekordi · ${Object.keys(u.g.rv || {}).length} so'z takrorlashda</span></div></div>
    ${LEVELS.map(([c, n]) => `<h3 style="margin:14px 0 0">${n}</h3><div class="ugrid">${ALL[c].units.map(un => {
      const w = ALL[c].units[un.n - 1].words.filter((_, i) => u.learned && u.learned[key(un.n, i, c)]).length, e = (u.ex && u.ex[bkey(un.n, c)]) || {}, b = e.b;
      const pct = (w / 20 + (b || 0) / 15) / 2, bg = pct ? `color-mix(in srgb, var(--or) ${Math.round(15 + pct * 75)}%, var(--paper))` : 'var(--paper)';
      return `<div class="ucell" style="background:${bg};${pct > .55 ? 'color:#fff' : ''}" title="${esc(un.en)}"><b>${un.n}</b>${w}/20 so'z<br>${b != null ? b + '/15 ball' : '— mashq'}${e.n ? `<br><small>${e.n} urin.${e.s ? ` · 👁${e.s}` : ''}</small>` : ''}</div>`; }).join('')}</div>`).join('')}
    <div class="row" style="margin-top:10px"><button class="btn sm no" data-del="${esc(u.uid)}">🗑️ Ro'yxatdan o'chirish</button></div></div>`;
  m.hidden = false;
}
function adminProgress() {
  const list = students(), lv = admin.plv, n = list.length || 1;
  const rows = ALL[lv].units.map(un => {
    let w = 0, x = 0, done = 0, started = 0;
    for (const s of list) {
      const lw = ALL[lv].units[un.n - 1].words.filter((_, i) => s.learned && s.learned[key(un.n, i, lv)]).length, b = s.ex && s.ex[bkey(un.n, lv)] && s.ex[bkey(un.n, lv)].b;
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
      ${logs.map(l => `<tr data-student="${esc(l.uid)}"><td>${fmtTime(l.at)}</td><td><b>${esc(l.name)}</b></td><td>${esc(shownLogin(l.email))}</td></tr>`).join('')}</tbody></table></div>`
    : `<p class="empty">Hali kirishlar yo'q.</p>`}`;
}
function downloadCSV() {
  const list = students();
  const head = ['Familiya', 'Ism', 'Email', "Ro'yxatdan o'tgan", 'Oxirgi kirish', 'Kirishlar soni',
    'Beginner %', 'Beginner so\'zlar', 'Elementary %', 'Elementary so\'zlar', 'Pre-Int %', 'Pre-Int so\'zlar', 'Intermediate %', 'Intermediate so\'zlar', 'Umumiy %', 'Mashq urinishlari', 'Javob ko\'rgan', 'XP', 'Streak'];
  const cell = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [head.map(cell).join(';')].concat(list.map(u => [u.lastName, u.firstName, shownLogin(u.email), fmtDate(u.createdAt), fmtTime(u.lastLogin), u.loginCount || 0,
    u.s.b.pct, u.s.b.w, u.s.e.pct, u.s.e.w, u.s.p.pct, u.s.p.w, u.s.i.pct, u.s.i.w, u.s.all.pct, u.s.all.n, u.s.all.s, u.g.xp, streakOf(u.g)].map(cell).join(';')));
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = 'oquvchilar-' + new Date().toISOString().slice(0, 10) + '.csv';
  document.body.appendChild(a); a.click(); a.remove();
}

// ---------- events ----------
document.addEventListener('submit', e => { e.preventDefault(); onSubmit(e.target); });
document.addEventListener('change', e => {
  if (e.target.matches('[data-spact=hide]')) { view.hideB = e.target.checked; render(); return; }
  if (e.target.matches('[data-act=showpass]')) e.target.closest('form').querySelectorAll('input[name^=pass],input[name^=new],input[name=old]').forEach(i => i.type = e.target.checked ? 'text' : 'password');
});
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
  if (speakClick(d, t)) return;
  if (gameClick(d, t)) return;
  if (d.lang) { setLang(d.lang); $('.menu')?.remove(); render(); if (!$('#modal').hidden) openSettings(); return; }
  if (d.auth) {
    const f = $('.auth-form form'); if (f) { const v = Object.fromEntries(new FormData(f)); authKeep = { first: v.first, last: v.last, login: v.login || v.email }; }
    authMode = d.auth; authMsg = null; render(); refill(); return; }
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
    try { await backend.deleteUser(d.del, (admin.users.find(u => u.uid === d.del) || {}).email); $('#modal').hidden = true; admin.users = admin.users.filter(u => u.uid !== d.del); render(); toast("O'chirildi"); } catch (err) { toast(errText(err)); }
    return;
  }
  switch (d.act) {
    case 'menu': toggleMenu(t); break;
    case 'settings': $('.menu')?.remove(); openSettings(); break;
    case 'install': doInstall(); break;
    case 'hardreload': (async () => { try { const ks = await caches.keys(); await Promise.all(ks.map(k => caches.delete(k))); const rs = await navigator.serviceWorker?.getRegistrations?.() || []; await Promise.all(rs.map(r => r.update())); } catch (x) {} location.reload(); })(); break;
    case 'copylink': {
      const url = location.origin + location.pathname;
      try { await navigator.clipboard.writeText(url); toast(T('✅ Havola nusxalandi. Endi Chrome\'ni ochib, manzil qatoriga qo\'ying.', '✅ Ссылка скопирована. Откройте Chrome и вставьте в адресную строку.')); }
      catch (x) { prompt(T('Havolani nusxalang:', 'Скопируйте ссылку:'), url); }
      break; }
    case 'noinstall': try { localStorage.setItem('evb-noinstall', Date.now() + 14 * 864e5); } catch (x) {} render(); break;
    case 'chpass': {
      $('.menu')?.remove(); const m = $('#modal');
      m.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><button class="btn sm x" data-act="close">✕</button>
        <form class="form" id="f-chpass" novalidate style="box-shadow:none;padding:0;max-width:none"><h2>🔑 ${T("Parolni o'zgartirish", 'Смена пароля')}</h2>
        <div class="msg" hidden></div>
        <label>${T('Hozirgi parol', 'Текущий пароль')}<input name="old" type="password" autocomplete="current-password" required></label>
        <label>${T('Yangi parol', 'Новый пароль')}<input name="new1" type="password" autocomplete="new-password" required minlength="6" placeholder="${T('kamida 6 ta belgi', 'минимум 6 символов')}"></label>
        <label>${T('Yangi parolni takrorlang', 'Повторите новый пароль')}<input name="new2" type="password" autocomplete="new-password" required></label>
        ${showPass()}<button class="btn or" type="submit">${T('Saqlash', 'Сохранить')}</button></form></div>`;
      m.hidden = false; break; }
    case 'close': $('#modal').hidden = true; break;
    case 'slow': L.slow = !L.slow; saveLocal(); t.setAttribute('aria-pressed', L.slow); break;
    case 'sfx': L.sfx = L.sfx === false; saveLocal(); t.setAttribute('aria-pressed', L.sfx !== false); if (L.sfx) sfx('ok'); break;
    case 'logout': await flush(); try { sessionStorage.removeItem('evb-login'); } catch (x) {} $('.menu')?.remove(); await backend.logout(); break;
    case 'flip': view.flip = !view.flip; t.classList.toggle('flip', view.flip); break;
    case 'shuffle': view.order = [...Array(20).keys()].sort(() => Math.random() - .5); view.card = 0; view.flip = false; render(); break;
    case 'check': check(false); break;
    case 'show': check(true); break;
    case 'reset': view.v = null; render(); break;
    case 'reload': admin.users = null; render(); break;
    case 'csv': downloadCSV(); break;
    case 'reset-demo': backend.resetDemo(); $('#modal').hidden = true; toast('Demo tozalandi'); break;
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { $('#modal').hidden = true; $('.menu')?.remove(); }
  if (gameKey(e)) return;
  if (view.page !== 'unit' || view.tab !== 'cards' || e.target.matches('input,select') || !$('#modal').hidden) return;
  if (e.key === 'ArrowRight') { view.card = (view.card + 1) % 20; view.flip = false; render(); }
  else if (e.key === 'ArrowLeft') { view.card = (view.card + 19) % 20; view.flip = false; render(); }
  else if (e.key === ' ') { e.preventDefault(); view.flip = !view.flip; $('.card')?.classList.toggle('flip', view.flip); }
});

// ---------- start ----------
(async () => {
  try { backend = await createBackend(CFG, ALL); }
  catch (e) { $('#app').innerHTML = `<p class="empty">Firebase yuklanmadi: ${esc(e.message)}. config.js ni tekshiring.</p>`; return; }
  document.title = CFG.title || 'EnglishUp';
  backend.onAuth(async u => {
    if (registering) return;
    if (!u) { me = null; authMode = 'login'; authKeep = {}; P = { learned: {}, ex: {}, g: fixG() }; admin.users = null; render(); return; }
    await startSession(u.uid, u.email);
  });
  render();
})();
