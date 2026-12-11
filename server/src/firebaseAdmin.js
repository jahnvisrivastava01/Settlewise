import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import fs from 'fs';
import path from 'path';
import 'dotenv/config';

if (!getApps().length) {
  const keyPath = process.env.FIREBASE_SERVICE_ACCOUNT || './serviceAccountKey.json';
  const resolved = path.resolve(process.cwd(), keyPath);

  if (fs.existsSync(resolved)) {
    const serviceAccount = JSON.parse(fs.readFileSync(resolved, 'utf8'));
    initializeApp({
      credential: cert(serviceAccount)
    });
  } else {
    initializeApp({
      projectId: process.env.FIREBASE_PROJECT_ID
    });
  }
}

export const firebaseAuth = getAuth();