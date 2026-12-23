import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
};

const app =
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.authDomain
    ? getApps().length
      ? getApp()
      : initializeApp(firebaseConfig)
    : null;
export const auth = app ? getAuth(app) : null;
export const googleAuthProvider = new GoogleAuthProvider();

export const signInWithGoogle = () => signInWithPopup(auth!, googleAuthProvider);
export const logOutFirebase = () => (auth ? signOut(auth) : Promise.resolve());

// In-memory bearer token for email/password sessions (never stored in localStorage)
let memorySessionToken: string | null = null;

export function setMemorySessionToken(token: string | null) {
  memorySessionToken = token;
}

export function getMemorySessionToken(): string | null {
  return memorySessionToken;
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'VOYANTA-SPA');

  await auth?.authStateReady();
  const firebaseUser = auth?.currentUser;
  if (firebaseUser) {
    const token = await firebaseUser.getIdToken();
    headers.set('Authorization', `Bearer ${token}`);
  } else if (memorySessionToken) {
    headers.set('Authorization', `Bearer ${memorySessionToken}`);
  }

  return fetch(input, {
    ...init,
    headers,
    credentials: 'include',
  });
}
