import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { CHARACTER_STYLES, PLAYER_COLORS } from './shared/gameTypes.ts';
import type { CharacterStyle, WorldDefinition } from './shared/gameTypes.ts';
import { sanitizeWorldDefinition } from './shared/mapPresets.ts';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

// Validation constants synchronized with firebase-blueprint.json
export const LOGIN_USERNAME_MIN = 2;
export const LOGIN_USERNAME_MAX = 20;
export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 16;
export const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export interface UserProfileData {
  uid: string;
  loginUsername: string;
  displayName: string;
  color: string;
  style: CharacterStyle;
  totalScore: number;
  bestScore: number;
  gamesPlayed: number;
}

export class AuthActionError extends Error {
  needsProviderSetup?: boolean;
  constructor(message: string, needsProviderSetup = false) {
    super(message);
    this.needsProviderSetup = needsProviderSetup;
  }
}

export function loginUsernameToSyntheticEmail(loginUsername: string): string {
  const normalized = loginUsername.trim().toLowerCase();
  const bytes = new TextEncoder().encode(normalized);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return `u_${hex}@cacaotheft.app`;
}

function sanitizeColorForBlueprint(raw: string): string {
  return HEX_COLOR_REGEX.test(raw) ? raw : PLAYER_COLORS[0].hex;
}

function sanitizeStyleForBlueprint(raw: string): CharacterStyle {
  return CHARACTER_STYLES.some((s) => s.id === raw) ? (raw as CharacterStyle) : 'jacket';
}

function mapAuthError(error: unknown): AuthActionError {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';

  if (code === 'auth/email-already-in-use') {
    return new AuthActionError('Ez a belépési felhasználónév már foglalt.');
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return new AuthActionError('Hibás belépési felhasználónév vagy jelszó.');
  }
  if (code === 'auth/weak-password') {
    return new AuthActionError('A jelszó legalább 6 karakter hosszú legyen.');
  }
  if (code === 'auth/too-many-requests') {
    return new AuthActionError('Túl sok sikertelen próbálkozás. Próbáld újra később.');
  }
  if (code === 'auth/operation-not-allowed') {
    return new AuthActionError(
      'Az Email/Password bejelentkezés még nincs engedélyezve a Firebase konzolban.',
      true
    );
  }
  return new AuthActionError('Nem sikerült a hitelesítés. Próbáld újra!');
}

export async function loadUserProfile(uid: string): Promise<UserProfileData | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      uid: String(data.uid || uid),
      loginUsername: String(data.loginUsername || 'Játékos'),
      displayName: String(data.displayName || data.loginUsername || 'Játékos').slice(
        0,
        DISPLAY_NAME_MAX
      ),
      color: sanitizeColorForBlueprint(String(data.color || PLAYER_COLORS[0].hex)),
      style: sanitizeStyleForBlueprint(String(data.style || 'jacket')),
      totalScore: Math.max(0, Math.round(Number(data.totalScore) || 0)),
      bestScore: Math.max(0, Math.round(Number(data.bestScore) || 0)),
      gamesPlayed: Math.max(0, Math.round(Number(data.gamesPlayed) || 0)),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function registerAccount(
  rawLoginUsername: string,
  password: string
): Promise<UserProfileData> {
  const cleanedLogin = rawLoginUsername.trim().slice(0, LOGIN_USERNAME_MAX);
  if (cleanedLogin.length < LOGIN_USERNAME_MIN) {
    throw new AuthActionError(
      `A belépési felhasználónév legalább ${LOGIN_USERNAME_MIN} karakter legyen.`
    );
  }
  if (password.length < 6) {
    throw new AuthActionError('A jelszó legalább 6 karakter hosszú legyen.');
  }

  let uid = '';
  try {
    const email = loginUsernameToSyntheticEmail(cleanedLogin);
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    uid = cred.user.uid;
  } catch (error) {
    throw mapAuthError(error);
  }

  const initialDisplayName = cleanedLogin.slice(0, DISPLAY_NAME_MAX);
  const finalDisplayName =
    initialDisplayName.length >= DISPLAY_NAME_MIN ? initialDisplayName : 'Játékos';
  const defaultColor = PLAYER_COLORS[0].hex;
  const defaultStyle: CharacterStyle = 'jacket';

  const path = `users/${uid}`;
  try {
    await setDoc(doc(db, 'users', uid), {
      uid,
      loginUsername: cleanedLogin,
      displayName: finalDisplayName,
      color: defaultColor,
      style: defaultStyle,
      totalScore: 0,
      bestScore: 0,
      gamesPlayed: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return {
    uid,
    loginUsername: cleanedLogin,
    displayName: finalDisplayName,
    color: defaultColor,
    style: defaultStyle,
    totalScore: 0,
    bestScore: 0,
    gamesPlayed: 0,
  };
}

export async function loginAccount(
  rawLoginUsername: string,
  password: string
): Promise<UserProfileData> {
  const cleanedLogin = rawLoginUsername.trim().slice(0, LOGIN_USERNAME_MAX);
  if (cleanedLogin.length < LOGIN_USERNAME_MIN || password.length < 1) {
    throw new AuthActionError('Add meg a belépési felhasználónevet és a jelszót.');
  }

  let uid = '';
  try {
    const email = loginUsernameToSyntheticEmail(cleanedLogin);
    const cred = await signInWithEmailAndPassword(auth, email, password);
    uid = cred.user.uid;
  } catch (error) {
    throw mapAuthError(error);
  }

  const existing = await loadUserProfile(uid);
  if (existing) return existing;

  const fallbackDisplayName = cleanedLogin.slice(0, DISPLAY_NAME_MAX);
  const path = `users/${uid}`;
  try {
    await setDoc(doc(db, 'users', uid), {
      uid,
      loginUsername: cleanedLogin,
      displayName: fallbackDisplayName,
      color: PLAYER_COLORS[0].hex,
      style: 'jacket',
      totalScore: 0,
      bestScore: 0,
      gamesPlayed: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return {
    uid,
    loginUsername: cleanedLogin,
    displayName: fallbackDisplayName,
    color: PLAYER_COLORS[0].hex,
    style: 'jacket',
    totalScore: 0,
    bestScore: 0,
    gamesPlayed: 0,
  };
}

export async function saveUserCustomization(
  uid: string,
  updates: { displayName: string; color: string; style: CharacterStyle }
): Promise<{ displayName: string; color: string; style: CharacterStyle }> {
  const cleanName = updates.displayName.trim().slice(0, DISPLAY_NAME_MAX);
  const safeName = cleanName.length >= DISPLAY_NAME_MIN ? cleanName : 'Játékos';
  const safeColor = sanitizeColorForBlueprint(updates.color);
  const safeStyle = sanitizeStyleForBlueprint(updates.style);

  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: safeName,
      color: safeColor,
      style: safeStyle,
      updatedAt: serverTimestamp(),
    });
    return { displayName: safeName, color: safeColor, style: safeStyle };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncLiveScoreStats(
  uid: string,
  earnedDelta: number,
  peakScore: number,
  addGamesCount: number,
  current: UserProfileData
): Promise<UserProfileData> {
  const safeDelta = Math.max(0, Math.min(10_000_000, Math.round(earnedDelta)));
  const safePeak = Math.max(0, Math.min(10_000_000, Math.round(peakScore)));
  const safeGamesDelta = addGamesCount > 0 ? 1 : 0;
  const nextTotal = Math.min(100_000_000, current.totalScore + safeDelta);
  const nextBest = Math.max(current.bestScore, safePeak);
  const nextGames = Math.min(1_000_000, current.gamesPlayed + safeGamesDelta);

  if (
    nextTotal === current.totalScore &&
    nextBest === current.bestScore &&
    nextGames === current.gamesPlayed
  ) {
    return current;
  }

  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      totalScore: nextTotal,
      bestScore: nextBest,
      gamesPlayed: nextGames,
      updatedAt: serverTimestamp(),
    });
    return {
      ...current,
      totalScore: nextTotal,
      bestScore: nextBest,
      gamesPlayed: nextGames,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

const LOCAL_WORLDS_KEY_PREFIX = 'szikra_custom_worlds_';

function readLocalCustomWorlds(uid: string): WorldDefinition[] {
  try {
    const raw = localStorage.getItem(`${LOCAL_WORLDS_KEY_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => sanitizeWorldDefinition(item, 'budapest'));
  } catch {
    return [];
  }
}

function writeLocalCustomWorlds(uid: string, worlds: WorldDefinition[]): void {
  try {
    localStorage.setItem(`${LOCAL_WORLDS_KEY_PREFIX}${uid}`, JSON.stringify(worlds));
  } catch {
    // ignore storage errors
  }
}

export async function loadUserCustomWorlds(uid: string): Promise<WorldDefinition[]> {
  const path = `users/${uid}/worlds`;
  try {
    const q = query(
      collection(db, 'users', uid, 'worlds'),
      orderBy('updatedAt', 'desc'),
      limit(25)
    );
    const snap = await getDocs(q);
    const worlds: WorldDefinition[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      try {
        const parsed = JSON.parse(String(data.worldJson || '{}')) as unknown;
        const sanitized = sanitizeWorldDefinition(parsed, 'budapest');
        worlds.push({
          ...sanitized,
          id: docSnap.id,
          name: String(data.name || sanitized.name).slice(0, 28),
          isCustom: true,
        });
      } catch {
        // skip corrupted record
      }
    });
    writeLocalCustomWorlds(uid, worlds);
    return worlds;
  } catch (error) {
    console.warn('Could not load Firestore custom worlds, using cache:', error);
    void path;
    return readLocalCustomWorlds(uid);
  }
}

export async function saveUserCustomWorld(
  uid: string,
  world: WorldDefinition
): Promise<WorldDefinition> {
  const sanitized = sanitizeWorldDefinition(world, world.theme);
  const safeId = sanitized.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || `w_${Date.now()}`;
  const normalized: WorldDefinition = {
    ...sanitized,
    id: safeId,
    isCustom: true,
  };
  const worldJson = JSON.stringify(normalized);
  if (worldJson.length > 23500) {
    throw new Error('A világ túl sok elemet tartalmaz a felhőmentéshez.');
  }

  const ref = doc(db, 'users', uid, 'worlds', safeId);
  const path = `users/${uid}/worlds/${safeId}`;
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        name: normalized.name,
        theme: normalized.theme,
        worldJson,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: safeId,
        ownerUid: uid,
        name: normalized.name,
        theme: normalized.theme,
        worldJson,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  const cached = readLocalCustomWorlds(uid).filter((w) => w.id !== normalized.id);
  writeLocalCustomWorlds(uid, [normalized, ...cached].slice(0, 25));
  return normalized;
}

export async function deleteUserCustomWorld(uid: string, worldId: string): Promise<void> {
  const safeId = worldId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  if (!safeId) return;
  const path = `users/${uid}/worlds/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'worlds', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  const cached = readLocalCustomWorlds(uid).filter((w) => w.id !== safeId);
  writeLocalCustomWorlds(uid, cached);
}

export async function logoutAccount(): Promise<void> {
  await signOut(auth);
}

export function subscribeAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}
