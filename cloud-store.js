/* =============================================================================
 * cloud-store.js — Shared state, backed by Firebase Realtime Database
 * -----------------------------------------------------------------------------
 * The database pushes every change to every signed-in device; this module keeps
 * an in-memory copy and tells the UI when it changes.
 *
 *   public            member count + average (home screen, no names)
 *   coaches/<uid>     true for the coach (set in the Firebase console only)
 *   access/<uid>      which member a signed-in account may open
 *   codes/<pid>       login code per member (coach only)
 *   members/<pid>     profile, workouts, plans, reports, links
 *   ranks/<pid>       the member's rank, published by the coach's device
 *   files/<pid>/<fid> report photos, PDFs, attachments (loaded only on demand)
 *   chat/<pid>/<mid>  messages
 *
 * Who may read or write what is enforced by database.rules.json, not here.
 * ========================================================================== */

const Store = (() => {
  const COLLECTIONS = ["trainingPlans", "monthlyReports", "workouts", "links", "attachments"];
  const MAX_FILE = 5 * 1024 * 1024;

  let app, auth, db;
  let session = null;               // null | {role:"coach"} | {role:"member", id}
  let state = { players: [] };
  let raw = { members: null, codes: {}, chat: {}, ranks: {} };
  let pub = null;                   // {members, avg}
  let online = false;
  let stops = [];                   // active database listeners
  const listeners = new Set();
  const fileCache = new Map();

  /* -------------------------------- Boot --------------------------------- */

  async function init() {
    app = firebase.initializeApp(FIREBASE_CONFIG);
    auth = app.auth();
    db = app.database();
    db.ref(".info/connected").on("value", (s) => { online = s.val() === true; });
    db.ref("public").on("value", (s) => { pub = s.val(); notify("public"); }, () => {});

    // Stay signed in between visits. Never hang on the splash without internet.
    const user = await new Promise((resolve) => {
      const stop = auth.onAuthStateChanged((u) => { setTimeout(() => stop(), 0); resolve(u); });
    });
    if (user) {
      try { await withTimeout(openSession(user), 8000); } catch (e) { closeListeners(); }
    }
    return session;
  }

  function withTimeout(promise, ms) {
    let timer;
    return Promise.race([
      promise,
      new Promise((_, no) => { timer = setTimeout(() => no(fail("offline")), ms); }),
    ]).finally(() => clearTimeout(timer));
  }

  function fail(code) {
    const e = new Error(code);
    e.code = code;
    return e;
  }

  /* ------------------------------- Session ------------------------------- */

  // A member's code is turned into a Firebase account behind the scenes, so
  // Firebase checks it (and slows down guessing) instead of this page.
  const codeEmail = (code) => `code-${code}@fitness-life-62b2c.firebaseapp.com`;
  const codePass = (code) => `fitness-life-${code}`;

  /** Member login. Resolves to the member id, or throws {code}. */
  async function loginMember(code) {
    if (!/^\d{4}$/.test(code)) throw fail("bad-code");
    await signIn(codeEmail(code), codePass(code), "bad-code");
    if (!session || session.role !== "member" || !getPlayer(session.id)) {
      await logout();
      throw fail("bad-code");
    }
    return session.id;
  }

  /** Coach login with the coach's own e-mail and password. */
  async function loginCoach(email, password) {
    await signIn(email.trim(), password, "bad-login");
    if (!session || session.role !== "coach") {
      await logout();
      throw fail("not-coach");
    }
  }

  async function signIn(email, password, wrong) {
    let cred;
    try {
      cred = await withTimeout(auth.signInWithEmailAndPassword(email, password), 15000);
    } catch (e) { throw authError(e, wrong); }
    try {
      await withTimeout(openSession(cred.user), 15000);
    } catch (e) {
      await logout();
      throw fail("offline");
    }
  }

  function resetCoachPassword(email) {
    return auth.sendPasswordResetEmail(email.trim());
  }

  function authError(e, otherwise) {
    if (e.code === "offline" || e.code === "auth/network-request-failed") return fail("offline");
    if (e.code === "auth/too-many-requests") return fail("too-many");
    return fail(otherwise);
  }

  async function openSession(user) {
    closeListeners();
    const isCoach = (await db.ref("coaches/" + user.uid).get()).val() === true;
    if (isCoach) {
      session = { role: "coach" };
      await Promise.all([listen("members", "members"), listen("codes", "codes"), listen("chat", "chat")]);
      return;
    }
    const pid = (await db.ref("access/" + user.uid).get()).val();
    if (!pid) return;
    session = { role: "member", id: pid };
    await Promise.all([
      listen("members/" + pid, "members", pid),
      listen("ranks/" + pid, "ranks", pid),
      listen("chat/" + pid, "chat", pid),
    ]);
    // The coach changed this member's code or removed them: end this session.
    const ref = db.ref("access/" + user.uid);
    const h = ref.on("value", (s) => { if (s.val() !== pid) kicked(); }, kicked);
    stops.push(() => ref.off("value", h));
  }

  /** Mirror a database path into `raw[slot]`; resolves after the first value. */
  function listen(path, slot, key) {
    return new Promise((resolve, reject) => {
      const ref = db.ref(path);
      const h = ref.on("value", (s) => {
        if (key) raw[slot] = { [key]: s.val() };
        else raw[slot] = s.val() || {};
        rebuild();
        notify(slot);
        resolve();
      }, (e) => { reject(e); if (session && session.role === "member") kicked(); });
      stops.push(() => ref.off("value", h));
    });
  }

  function closeListeners() {
    stops.forEach((f) => f());
    stops = [];
    session = null;
    raw = { members: null, codes: {}, chat: {}, ranks: {} };
    state = { players: [] };
    fileCache.clear();
  }

  async function kicked() {
    if (!session) return;
    await logout();
    notify("signed-out");
  }

  async function logout() {
    closeListeners();
    await auth.signOut();
  }

  /* -------------------------- Database -> UI shape ------------------------ */

  const byOrder = (a, b) => (a.n || 0) - (b.n || 0) || (a.id < b.id ? -1 : 1);
  const toList = (map) => Object.entries(map || {}).map(([id, v]) => ({ ...v, id }));

  function rebuild() {
    state.players = Object.entries(raw.members || {}).filter(([, m]) => m && m.name).map(([id, m]) => {
      const p = { ...m, id, photo: m.photo || null, coachNotes: m.coachNotes || "" };
      COLLECTIONS.forEach((c) => (p[c] = toList(m[c]).sort(byOrder)));
      p.workouts.forEach((w) => { w.rows = Object.values(w.rows || {}); w.completed = !!w.completed; });
      p.monthlyReports.forEach((r) => { r.photos = Object.values(r.photos || {}); r.month = r.month || ""; });
      p.activity = toList(m.activity)
        .sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 20);
      p.pin = (raw.codes[id] || {}).pin || "";
      p.chat = toList(raw.chat[id]).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
      return p;
    });
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function notify(kind) {
    [...listeners].forEach((fn) => fn(kind));
  }

  /* --------------------------------- Write -------------------------------- */

  /** Multi-path write: everything lands together or nothing does. */
  async function write(updates) {
    // Firebase would queue silently while offline and the button would hang.
    if (!online) throw fail("offline");
    try {
      await withTimeout(db.ref().update(updates), 60000);
    } catch (e) {
      throw e.code === "offline" ? e : fail("save-failed");
    }
  }

  function uid(prefix) {
    return prefix + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  /** Publish ranks and the home-screen totals after the coach changes scores. */
  async function publishRanks() {
    const list = ranked();
    const ranks = {};
    list.forEach((p) => (ranks[p.id] = p._rank));
    await write({
      ranks: list.length ? ranks : null,
      public: {
        members: list.length,
        avg: list.length ? Math.round(list.reduce((s, p) => s + overall(p), 0) / list.length) : 0,
      },
    });
  }

  /* ---------------------------- Derived getters --------------------------- */

  function stat(v) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
  }
  const statSum = (p) => stat(p.strength) + stat(p.endurance) + stat(p.mobility);
  const overall = (p) => Math.round(statSum(p) / 3);

  function completion(p) {
    if (!p.workouts || !p.workouts.length) return 0;
    return Math.round((p.workouts.filter((w) => w.completed).length / p.workouts.length) * 100);
  }

  function ranked() {
    const list = [...state.players].sort((a, b) =>
      overall(b) - overall(a) || statSum(b) - statSum(a) || (a.id < b.id ? -1 : 1));
    list.forEach((p, i) => (p._rank = i + 1));
    return list;
  }

  const getPlayer = (id) => state.players.find((p) => p.id === id) || null;

  function rankOf(id) {
    if (session && session.role === "member") return raw.ranks[id] || "-";
    const r = ranked().find((p) => p.id === id);
    return r ? r._rank : "-";
  }

  /* ---------------------------------- Codes -------------------------------- */

  function genPin() {
    const used = new Set(Object.values(raw.codes).map((c) => c.pin));
    let pin;
    do {
      pin = String(1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000));
    } while (used.has(pin));
    return pin;
  }

  function pinProblem(pin, playerId) {
    const code = String(pin).trim();
    if (!/^\d{4}$/.test(code)) return "The code must be exactly 4 digits";
    const taken = Object.entries(raw.codes).some(([id, c]) => id !== playerId && c.pin === code);
    return taken ? "That code is already in use — choose another" : "";
  }

  /** Make sure a login account exists for a code; returns its uid. Uses a second
      app instance so the coach stays signed in. */
  async function accountFor(code) {
    const helper = firebase.apps.find((a) => a.name === "codes") ||
      firebase.initializeApp(FIREBASE_CONFIG, "codes");
    const a = helper.auth();
    await a.setPersistence(firebase.auth.Auth.Persistence.NONE);
    let cred;
    try {
      try {
        cred = await a.createUserWithEmailAndPassword(codeEmail(code), codePass(code));
      } catch (e) {
        if (e.code !== "auth/email-already-in-use") throw e;
        cred = await a.signInWithEmailAndPassword(codeEmail(code), codePass(code)); // code used before
      }
    } catch (e) { throw authError(e, "save-failed"); }
    const id = cred.user.uid;
    await a.signOut();
    return id;
  }

  async function codeUpdates(pid, pin) {
    const old = raw.codes[pid];
    const accountId = await accountFor(pin);
    const updates = {};
    if (old && old.uid && old.uid !== accountId) updates["access/" + old.uid] = null;
    updates["access/" + accountId] = pid;
    updates["codes/" + pid] = { pin, uid: accountId };
    return updates;
  }

  /* -------------------------------- Members -------------------------------- */

  async function updatePlayer(id, patch) {
    const updates = {};
    const { pin, ...fields } = patch;
    if (pin && pin !== (raw.codes[id] || {}).pin) Object.assign(updates, await codeUpdates(id, pin));
    Object.entries(fields).forEach(([k, v]) => (updates[`members/${id}/${k}`] = v));
    await write(updates);
    if (session && session.role === "coach") await publishRanks();
  }

  const setPhoto = (id, dataUrl) => write({ [`members/${id}/photo`]: dataUrl });

  async function toggleWorkout(playerId, workoutId) {
    const p = getPlayer(playerId);
    const w = p && p.workouts.find((x) => x.id === workoutId);
    if (!w) return;
    const done = !w.completed;
    const base = `members/${playerId}/workouts/${workoutId}/`;
    await write({
      [base + "completed"]: done,
      [base + "completedDate"]: done ? new Date().toISOString() : null,
      [`members/${playerId}/activity/${uid("ac")}`]: {
        text: ((done ? "Completed workout: " : "Reopened workout: ") + w.title).slice(0, 290),
        date: new Date().toISOString(),
      },
    });
  }

  async function createPlayer(data) {
    const id = uid("pl");
    const { pin, ...fields } = data;
    const updates = await codeUpdates(id, pin);
    updates["members/" + id] = {
      ...fields,
      avatarSeed: state.players.length,
      activity: { [uid("ac")]: { text: "Joined Coach John's gym", date: new Date().toISOString() } },
    };
    await write(updates);
    await publishRanks();
    return id;
  }

  async function deletePlayer(id) {
    const c = raw.codes[id];
    const updates = {};
    ["members/", "codes/", "ranks/", "files/", "chat/"].forEach((k) => (updates[k + id] = null));
    if (c && c.uid) updates["access/" + c.uid] = null;
    await write(updates);
    await publishRanks();
  }

  /** Add members in the older on-device format (sample set, or data saved in
      this browser by a previous version). Everyone gets a new private code. */
  async function importPlayers(players, onStep) {
    let i = 0;
    for (const p of players) {
      const id = uid("pl");
      const updates = await codeUpdates(id, genPin());
      const m = {};
      ["age", "height", "weight", "strength", "endurance", "mobility", "avatarSeed"]
        .forEach((k) => (m[k] = Number(p[k]) || 0));
      m.name = String(p.name || "Member").slice(0, 40);
      m.coachNotes = p.coachNotes || "";
      if (p.photo && p.photo.startsWith("data:image/")) m.photo = p.photo;
      COLLECTIONS.forEach((c) => {
        (p[c] || []).forEach((item, n) => {
          const { id: _old, ...rest } = item;
          const { clean, files } = pack(c, rest);
          Object.entries(files).forEach(([fid, d]) => (updates[`files/${id}/${fid}`] = d));
          (m[c] = m[c] || {})[uid(c.slice(0, 2))] = { ...clean, n };
        });
      });
      (p.activity || []).slice(0, 20).forEach((a) => {
        (m.activity = m.activity || {})[uid("ac")] = { text: String(a.text).slice(0, 290), date: a.date };
      });
      updates["members/" + id] = m;
      await write(updates);
      if (onStep) onStep(++i, players.length);
    }
    await publishRanks();
  }

  /** Members saved in this browser by the earlier offline version, if any. */
  async function localPlayers() {
    try {
      const old = await DB.get();
      return (old && old.schema >= 2 && old.players) || [];
    } catch (e) { return []; }
  }

  /* ----------- Workouts, plans, reports, links, attachments ---------------- */

  /** Split file contents out of an item so lists stay light to download. */
  function pack(collection, item) {
    const files = {};
    const put = (data) => {
      if (!String(data).startsWith("data:")) return data; // already stored
      if (data.length > MAX_FILE * 1.37) throw fail("too-big");
      const fid = uid("fi");
      files[fid] = data;
      return fid;
    };
    const clean = { ...item };
    if (collection === "monthlyReports") {
      clean.photos = (item.photos || []).map(put);
      clean.pdf = item.pdf ? { name: item.pdf.name, file: put(item.pdf.file || item.pdf.dataUrl) } : null;
    }
    if (collection === "attachments") {
      clean.file = put(item.file || item.dataUrl);
      delete clean.dataUrl;
    }
    return { clean, files };
  }

  function filesIn(item) {
    if (!item) return [];
    return [...(item.photos || []), item.pdf && item.pdf.file, item.file].filter(Boolean);
  }

  async function addItem(pid, collection, item) {
    const id = uid(collection.slice(0, 2));
    const { clean, files } = pack(collection, item);
    const updates = { [`members/${pid}/${collection}/${id}`]: { ...clean, n: Date.now() } };
    Object.entries(files).forEach(([fid, d]) => (updates[`files/${pid}/${fid}`] = d));
    await write(updates);
    return id;
  }

  const findItem = (pid, collection, itemId) =>
    ((getPlayer(pid) || {})[collection] || []).find((x) => x.id === itemId);

  async function updateItem(pid, collection, itemId, patch) {
    const old = findItem(pid, collection, itemId);
    if (!old) return;
    const { clean, files } = pack(collection, patch);
    const updates = {};
    Object.entries(clean).forEach(([k, v]) => (updates[`members/${pid}/${collection}/${itemId}/${k}`] = v));
    Object.entries(files).forEach(([fid, d]) => (updates[`files/${pid}/${fid}`] = d));
    const keep = new Set(filesIn(clean));
    filesIn(old).filter((f) => !keep.has(f)).forEach((f) => (updates[`files/${pid}/${f}`] = null));
    await write(updates);
  }

  async function removeItem(pid, collection, itemId) {
    const updates = { [`members/${pid}/${collection}/${itemId}`]: null };
    filesIn(findItem(pid, collection, itemId)).forEach((f) => (updates[`files/${pid}/${f}`] = null));
    await write(updates);
  }

  /** Contents of a stored file as a data URL (fetched once, then cached). */
  function getFile(pid, ref) {
    if (String(ref).startsWith("data:")) return Promise.resolve(ref);
    const key = pid + "/" + ref;
    if (!fileCache.has(key)) {
      const job = withTimeout(db.ref("files/" + key).get(), 60000).then((s) => s.val());
      job.catch(() => fileCache.delete(key));
      fileCache.set(key, job);
    }
    return fileCache.get(key);
  }

  /* ----------------------------------- Chat -------------------------------- */

  const messages = (pid) => (getPlayer(pid) || { chat: [] }).chat;

  async function sendMessage(pid, side, text) {
    const body = String(text || "").trim().slice(0, 1000);
    if (!body) return false;
    await write({
      [`chat/${pid}/${uid("ms")}`]: {
        from: side, text: body, at: firebase.database.ServerValue.TIMESTAMP, read: false,
      },
    });
    return true;
  }

  const unreadList = (pid, side) => messages(pid).filter((m) => m.from !== side && !m.read);
  const unread = (pid, side) => unreadList(pid, side).length;
  const unreadForCoach = () => state.players.reduce((n, p) => n + unread(p.id, "coach"), 0);

  async function markRead(pid, side) {
    const list = unreadList(pid, side);
    if (!list.length || !online) return;
    const updates = {};
    list.forEach((m) => (updates[`chat/${pid}/${m.id}/read`] = true));
    await write(updates);
  }

  /** Plain-language text for an error thrown by this module. */
  function explain(e) {
    return {
      offline: "No internet connection. Please try again.",
      "too-many": "Too many tries. Wait a few minutes, then try again.",
      "too-big": "That file is too big. The limit is 5 MB.",
      "bad-code": "Incorrect code — try again",
      "bad-login": "Wrong email or password",
      "not-coach": "This account is not a coach account",
    }[e && e.code] || "That didn't save. Please try again.";
  }

  return {
    init, subscribe, explain,
    get state() { return state; },
    get session() { return session; },
    get publicStats() { return pub; },
    loginMember, loginCoach, resetCoachPassword, logout,
    overall, statSum, completion, ranked, getPlayer, rankOf,
    updatePlayer, setPhoto, toggleWorkout, createPlayer, deletePlayer,
    importPlayers, localPlayers,
    addItem, updateItem, removeItem, getFile,
    genPin, pinProblem,
    messages, sendMessage, unread, unreadForCoach, markRead,
  };
})();
