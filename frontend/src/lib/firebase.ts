import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  OAuthProvider,
  type Auth,
} from 'firebase/auth';

const firebaseConfig = {
  apiKey: (import.meta.env?.VITE_FIREBASE_API_KEY || '').trim(),
  authDomain: (import.meta.env?.VITE_FIREBASE_AUTH_DOMAIN || '').trim(),
  projectId: (import.meta.env?.VITE_FIREBASE_PROJECT_ID || '').trim(),
  storageBucket: (import.meta.env?.VITE_FIREBASE_STORAGE_BUCKET || '').trim(),
  messagingSenderId: (import.meta.env?.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim(),
  appId: (import.meta.env?.VITE_FIREBASE_APP_ID || '').trim(),
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.authDomain &&
    firebaseConfig.projectId &&
    firebaseConfig.apiKey !== 'mock-api-key'
);

export const isAppleLoginEnabled =
  isFirebaseConfigured &&
  String(import.meta.env?.VITE_ENABLE_APPLE_LOGIN || '').toLowerCase() === 'true';

export const isWhatsAppOtpEnabled =
  String(import.meta.env?.VITE_ENABLE_WHATSAPP_OTP || 'true').toLowerCase() !== 'false';

let app: FirebaseApp | null = null;
let auth: Auth | null = null;

if (isFirebaseConfigured) {
  app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
  auth = getAuth(app);
}

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
export const googleAuthProvider = googleProvider;

export const appleProvider = new OAuthProvider('apple.com');
appleProvider.addScope('email');
appleProvider.addScope('name');

export { app, auth };
