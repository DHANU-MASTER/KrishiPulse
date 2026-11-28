import { Firestore } from '@google-cloud/firestore';
import { env } from '../config/env.js';

let firestoreClient = null;
let cachedSignature = '';

export function isFirestoreEnabled() {
  return env.isFirestoreEnabled();
}

/**
 * Lazily returns a cached Google Cloud Firestore instance configured via
 * Application Default Credentials (Cloud Run IAM / GOOGLE_APPLICATION_CREDENTIALS).
 */
export function getFirestoreClient() {
  if (!isFirestoreEnabled()) {
    throw new Error('Firestore is not enabled. Set FIRESTORE_ENABLED=true or FIRESTORE_PROJECT_ID.');
  }

  const projectId = env.getFirestoreProjectId();
  const databaseId = env.getFirestoreDatabaseId();
  const signature = `${projectId}|${databaseId}`;

  if (!firestoreClient || cachedSignature !== signature) {
    const options = { ignoreUndefinedProperties: true };
    if (projectId) options.projectId = projectId;
    if (databaseId) options.databaseId = databaseId;
    firestoreClient = new Firestore(options);
    cachedSignature = signature;
  }

  return firestoreClient;
}

export async function checkFirestoreHealth() {
  try {
    const db = getFirestoreClient();
    await db.collection('farmers').limit(1).get();
    return {
      backend: 'firestore',
      connected: true,
    };
  } catch (err) {
    return {
      backend: 'firestore',
      connected: false,
      error: err.message,
    };
  }
}

export async function closeFirestoreClient() {
  if (firestoreClient) {
    const closing = firestoreClient;
    firestoreClient = null;
    cachedSignature = '';
    await closing.terminate().catch(() => {});
  }
}
