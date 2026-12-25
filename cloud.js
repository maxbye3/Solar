import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import { getFirestore, doc, runTransaction, serverTimestamp, getDocFromServer, onSnapshot } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
import { sessionPatch } from './model.js?v=3';

export function connectCloud({ onData, onStatus }) {
  const app = initializeApp({ apiKey:'AIzaSyAYu4teVOnU2Hzg_ImPRGxMIiCu7gMOwQg', authDomain:'maxbye-b0852.firebaseapp.com', projectId:'maxbye-b0852', storageBucket:'maxbye-b0852.firebasestorage.app', messagingSenderId:'57012876259', appId:'1:57012876259:web:c028eede6f0ddaa015a6d6' });
  const auth = getAuth(app), db = getFirestore(app), target = doc(db, 'calendar', 'calendar');
  const owner = user => user?.email?.toLowerCase() === 'maxbye@gmail.com' && user.emailVerified;
  let ready = false, busy = false, generation = 0, unsubscribe;
  function status(error = '') {
    onStatus({ signedIn: owner(auth.currentUser), ready, busy, online: navigator.onLine,
      message: error || (!navigator.onLine ? 'Offline.' : !ready ? 'Connecting…' : auth.currentUser && !owner(auth.currentUser) ? 'Use your verified Max account to save.' : '') });
  }
  function apply(snapshot) { ready = true; onData(snapshot.data() || {}); status(); }
  async function connect() {
    const token = ++generation;
    unsubscribe?.(); ready = false; status();
    try {
      const snapshot = await getDocFromServer(target);
      if (token !== generation) return;
      apply(snapshot);
      unsubscribe = onSnapshot(target, { includeMetadataChanges: true }, snapshot => {
        if (token === generation && !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) apply(snapshot);
      }, () => { if (token === generation) { ready = false; status('Could not sync the calendar.'); } });
    } catch (error) { if (token === generation) status(error.code === 'permission-denied' ? 'Calendar access denied.' : 'Could not connect. Retry when online.'); }
  }
  onAuthStateChanged(auth, connect, () => { generation++; ready = false; status('Could not sign in.'); });
  window.addEventListener('online', connect);
  window.addEventListener('offline', () => status());
  return {
    async login() {
      if (owner(auth.currentUser)) return connect();
      try {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account', login_hint: 'maxbye@gmail.com' });
        await signInWithPopup(auth, provider);
      } catch { status('Could not sign in. Please try again.'); }
    },
    async logout() { if (!busy) await signOut(auth).catch(() => status('Could not sign out.')); },
    async save(session) {
      if (!owner(auth.currentUser) || !ready || !navigator.onLine || busy) return false;
      const token = generation, uid = auth.currentUser.uid;
      busy = true; status();
      let errorMessage = '';
      try {
        await runTransaction(db, async transaction => {
          const snapshot = await transaction.get(target);
          if (token !== generation || auth.currentUser?.uid !== uid || !owner(auth.currentUser)) throw new Error('Account changed');
          const patch = sessionPatch(snapshot.data() || {}, session);
          if (patch) transaction.set(target, { ...patch, updatedAt: serverTimestamp() }, { merge: true });
        });
        const confirmed = await getDocFromServer(target);
        if (token !== generation || !confirmed.data()?.solarSessions?.[session.id]) return false;
        apply(confirmed);
        return true;
      } catch (error) {
        errorMessage = error.code === 'permission-denied' ? 'Save denied. Session kept for retry.' : 'Could not confirm the save. Session kept for retry.';
        return false;
      } finally { busy = false; status(errorMessage); }
    },
  };
}
