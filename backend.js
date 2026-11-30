// Backend: Firebase (real) or Demo (this browser only).
// Both expose the same functions, so the app does not care which one runs.

const FB_VER = '10.12.2';
const now = () => Date.now();
const toMs = t => (t && typeof t.toMillis === 'function') ? t.toMillis() : (typeof t === 'number' ? t : null);
const randomPassword = () => {
  const a = new Uint32Array(4); crypto.getRandomValues(a);
  return Array.from(a, x => x.toString(36)).join('') + 'A1!';
};

// ---------------------------------------------------------------- Firebase
async function firebaseBackend(cfg) {
  const base = `https://www.gstatic.com/firebasejs/${FB_VER}/`;
  const [{ initializeApp }, A, F] = await Promise.all([
    import(base + 'firebase-app.js'), import(base + 'firebase-auth.js'), import(base + 'firebase-firestore.js')]);
  const app = initializeApp(cfg.firebase);
  const auth = A.getAuth(app);
  auth.languageCode = cfg.emailLanguage || 'ru';
  const db = F.getFirestore(app);
  const userDoc = uid => F.doc(db, 'users', uid);
  const plain = (id, d) => ({ uid: id, ...d, createdAt: toMs(d.createdAt), lastLogin: toMs(d.lastLogin), updatedAt: toMs(d.updatedAt) });

  return {
    demo: false,
    onAuth(cb) { A.onAuthStateChanged(auth, u => cb(u ? { uid: u.uid, email: (u.email || '').toLowerCase() } : null)); },
    async register({ firstName, lastName, email }) {
      const cred = await A.createUserWithEmailAndPassword(auth, email, randomPassword());
      await F.setDoc(userDoc(cred.user.uid), {
        firstName, lastName, email: cred.user.email, createdAt: F.serverTimestamp(),
        lastLogin: null, loginCount: 0, learned: {}, best: {}
      });
      await A.sendPasswordResetEmail(auth, email);
      await A.signOut(auth);
      return { emailSent: true };
    },
    login: (email, pass) => A.signInWithEmailAndPassword(auth, email, pass),
    async resetPassword(email) { await A.sendPasswordResetEmail(auth, email); return { emailSent: true }; },
    logout: () => A.signOut(auth),
    async getProfile(uid) { const s = await F.getDoc(userDoc(uid)); return s.exists() ? plain(s.id, s.data()) : null; },
    async createProfile(uid, email, p) {
      await F.setDoc(userDoc(uid), { ...p, email, createdAt: F.serverTimestamp(), lastLogin: null, loginCount: 0, learned: {}, best: {} });
    },
    async touchLogin(uid, profile) {
      await F.updateDoc(userDoc(uid), { lastLogin: F.serverTimestamp(), loginCount: F.increment(1) });
      await F.addDoc(F.collection(db, 'logins'), {
        uid, email: profile.email, name: `${profile.firstName} ${profile.lastName}`, at: F.serverTimestamp() });
    },
    saveProgress: (uid, learned, best) =>
      F.setDoc(userDoc(uid), { learned, best, updatedAt: F.serverTimestamp() }, { merge: true }),
    async listUsers() { const s = await F.getDocs(F.collection(db, 'users')); return s.docs.map(d => plain(d.id, d.data())); },
    async listLogins(n = 300) {
      const q = F.query(F.collection(db, 'logins'), F.orderBy('at', 'desc'), F.limit(n));
      const s = await F.getDocs(q);
      return s.docs.map(d => ({ id: d.id, ...d.data(), at: toMs(d.data().at) }));
    },
    async deleteUser(uid) { await F.deleteDoc(userDoc(uid)); }
  };
}

// ---------------------------------------------------------------- Demo
function demoBackend(cfg, ALL) {
  const KEY = 'evb-demo-db';
  let D;
  try { D = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { D = null; }
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (e) {} };
  if (!D) { D = seed(cfg, ALL); persist(); }
  let listener = null, current = null;
  try { current = JSON.parse(sessionStorage.getItem('evb-demo-session') || 'null'); } catch (e) {}
  const emit = () => { try { sessionStorage.setItem('evb-demo-session', JSON.stringify(current)); } catch (e) {} listener && listener(current); };
  const err = code => Object.assign(new Error(code), { code });
  const byEmail = e => Object.values(D.users).find(u => u.email === e);
  const pin = () => String(100000 + Math.floor(Math.random() * 900000));

  return {
    demo: true,
    onAuth(cb) { listener = cb; setTimeout(() => cb(current), 0); },
    async register({ firstName, lastName, email }) {
      if (byEmail(email)) throw err('auth/email-already-in-use');
      const uid = 'u' + now().toString(36) + Math.random().toString(36).slice(2, 6), password = pin();
      D.users[uid] = { uid, firstName, lastName, email, password, createdAt: now(), lastLogin: null, loginCount: 0, learned: {}, best: {} };
      persist();
      return { emailSent: false, demoPassword: password };
    },
    async login(email, pass) {
      const u = byEmail(email);
      if (!u || u.password !== pass) throw err('auth/invalid-credential');
      current = { uid: u.uid, email: u.email }; emit();
    },
    async resetPassword(email) {
      const u = byEmail(email);
      if (!u) return { emailSent: false };
      u.password = pin(); persist();
      return { emailSent: false, demoPassword: u.password };
    },
    async logout() { current = null; emit(); },
    async getProfile(uid) { return D.users[uid] ? { ...D.users[uid] } : null; },
    async createProfile(uid, email, p) { D.users[uid] = { uid, email, ...p, createdAt: now(), loginCount: 0, learned: {}, best: {} }; persist(); },
    async touchLogin(uid, profile) {
      const u = D.users[uid]; u.lastLogin = now(); u.loginCount = (u.loginCount || 0) + 1;
      D.logins.unshift({ id: 'l' + now(), uid, email: u.email, name: `${u.firstName} ${u.lastName}`, at: now() });
      D.logins = D.logins.slice(0, 500); persist();
    },
    async saveProgress(uid, learned, best) { const u = D.users[uid]; if (u) { u.learned = learned; u.best = best; u.updatedAt = now(); persist(); } },
    async listUsers() { return Object.values(D.users).map(u => ({ ...u })); },
    async listLogins(n = 300) { return D.logins.slice(0, n); },
    async deleteUser(uid) { delete D.users[uid]; persist(); },
    resetDemo() { D = seed(cfg, ALL); persist(); current = null; emit(); }
  };
}

// Sample students so the admin panel has something to show in demo mode.
function seed(cfg, ALL) {
  const D = { users: {}, logins: [] };
  const day = 864e5, t = now();
  const admin = (cfg.adminEmails && cfg.adminEmails[0]) || 'admin@demo.uz';
  D.users.admin = { uid: 'admin', firstName: 'Admin', lastName: "O'qituvchi", email: admin, password: 'admin123',
    createdAt: t - 20 * day, lastLogin: t - 3600e3, loginCount: 12, learned: {}, best: {} };
  const people = [['Aziz', 'Karimov', 0.9, 'b'], ['Dilnoza', 'Rahimova', 0.75, 'e'], ['Jasur', 'Toshmatov', 0.4, 'b'],
    ['Madina', 'Yusupova', 0.95, 'p'], ['Sardor', 'Aliyev', 0.15, 'b'], ['Nilufar', 'Ergasheva', 0.6, 'e'], ['Bekzod', 'Nazarov', 0.05, 'b']];
  let r = 7; const rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280;
  people.forEach(([f, l, skill, upto], k) => {
    const uid = 'demo' + k, learned = {}, best = {};
    for (const lv of ['b', 'e', 'p']) {
      if ('bep'.indexOf(lv) > 'bep'.indexOf(upto)) break;
      const pre = lv === 'b' ? '' : lv, units = Math.round(24 * (lv === upto ? skill : 1));
      for (let u = 1; u <= units; u++) {
        for (let i = 0; i < 20; i++) if (rnd() < 0.55 + skill * 0.4) learned[pre + u + ':' + i] = true;
        if (rnd() < 0.85) best[pre + u] = Math.min(15, Math.round(6 + skill * 9 * (0.7 + rnd() * 0.4)));
      }
    }
    const last = t - Math.floor(rnd() * 6 * day) - Math.floor(rnd() * 8) * 3600e3;
    const count = 2 + Math.floor(rnd() * 25);
    D.users[uid] = { uid, firstName: f, lastName: l, email: `${f.toLowerCase()}.${l.toLowerCase()}@mail.uz`, password: 'demo123',
      createdAt: t - (10 + Math.floor(rnd() * 30)) * day, lastLogin: last, loginCount: count, learned, best, updatedAt: last };
    for (let j = 0; j < Math.min(count, 6); j++)
      D.logins.push({ id: uid + j, uid, email: D.users[uid].email, name: `${f} ${l}`, at: last - j * (1 + rnd() * 2) * day });
  });
  D.logins.sort((a, b) => b.at - a.at);
  return D;
}

export async function createBackend(cfg, ALL) {
  if (cfg && cfg.firebase && cfg.firebase.apiKey) return firebaseBackend(cfg);
  return demoBackend(cfg || {}, ALL);
}
