/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { getFirestore, doc, getDoc, setDoc, updateDoc, arrayUnion } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const googleProvider = new GoogleAuthProvider();
googleProvider.addScope('https://www.googleapis.com/auth/youtube.readonly');

export async function signIn() {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    return {
      user: result.user,
      accessToken: credential?.accessToken
    };
  } catch (error) {
    console.error("Auth Error:", error);
    throw error;
  }
}

export async function saveMemory(userId: string, content: string) {
  const memoryRef = doc(db, 'memories', userId);
  const snap = await getDoc(memoryRef);
  
  const memoryEntry = {
    content,
    timestamp: new Date().toISOString()
  };

  if (!snap.exists()) {
    await setDoc(memoryRef, {
      userId,
      memories: [memoryEntry],
      lastInteraction: new Date().toISOString()
    });
  } else {
    await updateDoc(memoryRef, {
      memories: arrayUnion(memoryEntry),
      lastInteraction: new Date().toISOString()
    });
  }
}

export async function getMemories(userId: string) {
  const memoryRef = doc(db, 'memories', userId);
  const snap = await getDoc(memoryRef);
  if (snap.exists()) {
    return snap.data().memories || [];
  }
  return [];
}
