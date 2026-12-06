import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

export const firebaseAuth = getAuth(app);
export { firebaseConfig };

export function formatFirebaseAuthError(err: unknown, fallback: string): string {
  const code = typeof (err as { code?: unknown })?.code === 'string' ? (err as { code: string }).code : '';
  const rawMessage = err instanceof Error && err.message ? err.message : '';

  if (!code.startsWith('auth/')) {
    return rawMessage || fallback;
  }

  switch (code) {
    case 'auth/operation-not-allowed':
      return `Firebase authentication rejected Email/Password (${code})${
        rawMessage ? `: ${rawMessage}` : '.'
      } Verify that Email/Password sign-in and "Enable create (sign-up)" are active for project "${firebaseConfig.projectId}" (not only Email link or Google).`;
    case 'auth/invalid-email':
      return `Please enter a valid email address. (${code})`;
    case 'auth/weak-password':
      return `Password must be at least 8 characters long. (${code})`;
    case 'auth/too-many-requests':
      return `Too many verification requests right now. Please wait a moment and try again. (${code})`;
    case 'auth/network-request-failed':
      return `Network error while contacting Firebase Authentication. Check your connection and try again. (${code})`;
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return `Incorrect email or password. (${code})`;
    case 'auth/unauthorized-domain':
      return `This domain (${typeof window !== 'undefined' ? window.location.hostname : 'current host'}) is not in Firebase Authorized Domains. (${code})`;
    default:
      return rawMessage ? `${rawMessage} (${code})` : `${fallback} (${code})`;
  }
}

