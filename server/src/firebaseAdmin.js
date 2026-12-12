import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import fs from 'fs';
import path from 'path';
import 'dotenv/config';

function loadServiceAccount() {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT || '').trim();

  // 1) Raw JSON in env var (recommended for Render)
  if (raw.startsWith('{')) {
    return JSON.parse(raw);
  }

  // 2) Base64-encoded JSON in env var (optional alternative)
  if (process.env.FIREBASE_SERVICE_ACCOUNT_BASE64) {
    const decoded = Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT_BASE64, 'base64').toString('utf8');
    return JSON.parse(decoded);
  }

  // 3) File path (local development)
  const keyPath = raw || './serviceAccountKey.json';
  const resolved = path.resolve(process.cwd(), keyPath);
  if (fs.existsSync(resolved)) {
    return JSON.parse(fs.readFileSync(resolved, 'utf8'));
  }

  return null;
}

if (!getApps().length) {
  const serviceAccount = loadServiceAccount();

  if (serviceAccount) {
    // Env vars can turn real newlines into literal "\n"; restore them
    if (serviceAccount.private_key) {
      serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, '\n');
    }
    initializeApp({ credential: cert(serviceAccount) });
    console.log('Firebase Admin initialized with service account');
  } else if (process.env.FIREBASE_PROJECT_ID) {
    // Enough for verifying ID tokens
    initializeApp({ projectId: process.env.FIREBASE_PROJECT_ID });
    console.log('Firebase Admin initialized with project ID only');
  } else {
    throw new Error(
      'Firebase Admin is not configured. Set FIREBASE_SERVICE_ACCOUNT (JSON) or FIREBASE_PROJECT_ID.'
    );
  }
}

export const firebaseAuth = getAuth();