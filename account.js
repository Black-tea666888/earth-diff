// Saved places and comparison history, with optional Google sign-in.
//
// Without signing in, everything is kept in this browser (localStorage).
// Signing in with Google syncs the same lists across devices through
// Firestore. It uses Nick's existing Firebase project (shared with 廢墟回收隊):
// the data lives in users/{uid}/save/earth-diff, which the project's rules
// already restrict to its owner, so no rule change is needed.
//
// Firebase is only downloaded when someone signs in, or on later visits by
// someone who signed in before, so the page stays light on phones.

const FIREBASE = {
  apiKey: 'AIzaSyALZALthpWkonz2QVdlqCGIANkRM-lgfYQ',
  authDomain: 'ruins-recovery-team.firebaseapp.com',
  projectId: 'ruins-recovery-team',
  appId: '1:307577807603:web:16aa3851df35b987cbcd86',
};
// Google Identity Services client, used when the site runs as a home-screen
// app: iOS blocks Firebase's popup there.
const GOOGLE_CLIENT_ID = '307577807603-hndsrc91lsl2da4lrqvpl47eh2ohhicr.apps.googleusercontent.com';
const SDK = 'https://www.gstatic.com/firebasejs/10.14.1';
const LS_DATA = 'earth-diff-places';
const LS_SIGNED = 'earth-diff-signed-in';
const MAX_SAVED = 100, MAX_HISTORY = 30;

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* blocked */ } },
};

function readLocal() {
  try {
    const d = JSON.parse(store.get(LS_DATA) || '{}');
    return { saved: Array.isArray(d.saved) ? d.saved : [], history: Array.isArray(d.history) ? d.history : [] };
  } catch { return { saved: [], history: [] }; }
}

let data = readLocal();
let user = null;          // { uid, name, email, photo }
let fb = null;            // loaded Firebase modules + instances
let fbLoading = null;
let pushTimer = null;
let syncing = false;
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn());

// Newest first, one entry per hash.
function merge(...lists) {
  const byHash = new Map();
  for (const e of lists.flat()) {
    if (!e || typeof e.hash !== 'string') continue;
    const old = byHash.get(e.hash);
    if (!old || (e.t || 0) > (old.t || 0)) byHash.set(e.hash, e);
  }
  return [...byHash.values()].sort((a, b) => (b.t || 0) - (a.t || 0));
}

function commit() {
  data.saved = data.saved.slice(0, MAX_SAVED);
  data.history = data.history.slice(0, MAX_HISTORY);
  store.set(LS_DATA, JSON.stringify(data));
  emit();
  if (user && fb) {
    clearTimeout(pushTimer);
    pushTimer = setTimeout(push, 600);
  }
}

async function push() {
  if (!user || !fb) return;
  const { doc, setDoc } = fb.fs;
  try {
    await setDoc(doc(fb.db, 'users', user.uid, 'save', 'earth-diff'),
      { saved: data.saved, history: data.history, updated: Date.now() });
  } catch (e) { console.warn('sync failed', e); }
}

async function pull() {
  const { doc, getDoc } = fb.fs;
  syncing = true; emit();
  try {
    const snap = await getDoc(doc(fb.db, 'users', user.uid, 'save', 'earth-diff'));
    const cloud = snap.exists() ? snap.data() : {};
    // Places saved on this device before signing in join the account.
    data = { saved: merge(data.saved, cloud.saved || []), history: merge(data.history, cloud.history || []) };
    syncing = false;
    commit();
    push();
  } catch (e) {
    syncing = false; emit();
    console.warn('load failed', e);
  }
}

function loadFirebase() {
  fbLoading ??= (async () => {
    const [app, auth, fs] = await Promise.all([
      import(`${SDK}/firebase-app.js`), import(`${SDK}/firebase-auth.js`), import(`${SDK}/firebase-firestore.js`)]);
    const a = app.initializeApp(FIREBASE, 'earth-diff');
    fb = { auth, fs, a: auth.getAuth(a), db: fs.getFirestore(a) };
    auth.onAuthStateChanged(fb.a, (u) => {
      const was = user?.uid;
      user = u ? { uid: u.uid, name: u.displayName || u.email || 'Google', email: u.email || '', photo: u.photoURL || '' } : null;
      store.set(LS_SIGNED, user ? '1' : null);
      emit();
      if (user && user.uid !== was) pull();
    });
    return fb;
  })().catch((e) => { fbLoading = null; throw e; });
  return fbLoading;
}

export const standalone = () => {
  try { return !!(navigator.standalone || matchMedia('(display-mode: standalone)').matches); } catch { return false; }
};

export const account = {
  get user() { return user; },
  get saved() { return data.saved; },
  get history() { return data.history; },
  get syncing() { return syncing; },
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },

  // Restore a previous session without making first-time visitors download Firebase.
  init() { if (store.get(LS_SIGNED)) loadFirebase().catch((e) => console.warn(e)); },

  async signIn() {
    const { auth, a } = await loadFirebase();
    return auth.signInWithPopup(a, new auth.GoogleAuthProvider());
  },

  // Home-screen app: draw Google's own button into el (popups are blocked there).
  async googleButton(el, onError) {
    try {
      const { auth, a } = await loadFirebase();
      if (!window.google?.accounts?.id) {
        await new Promise((ok, fail) => {
          const s = document.createElement('script');
          s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = ok; s.onerror = fail;
          document.head.append(s);
        });
      }
      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID, use_fedcm_for_prompt: false,
        callback: (r) => auth.signInWithCredential(a, auth.GoogleAuthProvider.credential(r.credential)).catch(onError),
      });
      el.textContent = '';
      window.google.accounts.id.renderButton(el, { theme: 'outline', size: 'large', text: 'signin_with', width: 260 });
    } catch (e) { onError(e); }
  },

  // Remove this account's saved places and history from the cloud and this browser.
  async deleteCloud() {
    if (user && fb) {
      const { doc, deleteDoc } = fb.fs;
      await deleteDoc(doc(fb.db, 'users', user.uid, 'save', 'earth-diff'));
    }
    clearTimeout(pushTimer);
    data = { saved: [], history: [] };
    store.set(LS_DATA, null);
    emit();
  },

  async signOut() {
    if (fb) await fb.auth.signOut(fb.a);
    store.set(LS_SIGNED, null);
  },

  isSaved(hash) { return data.saved.some((e) => e.hash === hash); },
  save(entry) { data.saved = merge([{ ...entry, t: Date.now() }], data.saved); commit(); },
  unsave(hash) { data.saved = data.saved.filter((e) => e.hash !== hash); commit(); },
  rename(hash, title) {
    data.saved = data.saved.map((e) => (e.hash === hash ? { ...e, title: String(title).slice(0, 40) } : e));
    commit();
  },
  addHistory(entry) { data.history = merge([{ ...entry, t: Date.now() }], data.history); commit(); },
  clearHistory() { data.history = []; commit(); },
};
