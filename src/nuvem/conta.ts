/**
 * Conta Google (só para os grupos e o treino junto) e a conexão com o Firebase do kargo. O treino não depende
 * de nada daqui.
 */
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import AsyncStorage from 'expo-sqlite/kv-store';
import { initializeApp } from 'firebase/app';
import * as FirebaseAuth from 'firebase/auth';
import { getFirestore } from 'firebase/firestore/lite';
import { useSyncExternalStore } from 'react';

import { shortName } from '../domain/grupos.ts';
import { GroupError, isDenied, type Me } from './grupos.ts';

// Identificação pública do projeto (vai dentro de qualquer APK). Quem protege os dados são as
// regras em firestore.rules, não esta chave.
export const cloudApp = initializeApp({
  apiKey: 'AIzaSyA9OW2R7S-kGRttgGuwjOfl1HH3G87YBks',
  projectId: 'kargo-ec2a1',
  appId: '1:927024214002:android:c236e90daded842b41856b',
});
const WEB_CLIENT_ID = '927024214002-1pqlqp1qbp0m9f6ejbr4mkunqeumq09r.apps.googleusercontent.com';

// só existe na versão do pacote para React Native, que os tipos padrão não mostram
const { getReactNativePersistence } = FirebaseAuth as unknown as { getReactNativePersistence: (s: typeof AsyncStorage) => FirebaseAuth.Persistence };
const auth = FirebaseAuth.initializeAuth(cloudApp, { persistence: getReactNativePersistence(AsyncStorage) });
export const cloud = getFirestore(cloudApp);

GoogleSignin.configure({ webClientId: WEB_CLIENT_ID });

/** As regras só aceitam foto hospedada no Google. */
const GOOGLE_PHOTO = /^https:\/\/[a-z0-9]+\.googleusercontent\.com\/.{1,440}$/;

function toMe(user: FirebaseAuth.User | null): Me | null {
  if (!user) return null;
  return { uid: user.uid, name: shortName(user.displayName), photo: user.photoURL && GOOGLE_PHOTO.test(user.photoURL) ? user.photoURL : null };
}

// ---------- quem está usando ----------

/** undefined enquanto o aparelho ainda não leu a conta guardada. */
let me: Me | null | undefined;
const listeners = new Set<() => void>();
FirebaseAuth.onAuthStateChanged(auth, (user) => {
  me = toMe(user);
  for (const l of listeners) l();
});
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const useMe = () => useSyncExternalStore(subscribe, () => me);

export async function currentMe(): Promise<Me | null> {
  await auth.authStateReady();
  return toMe(auth.currentUser);
}

// ---------- entrar e sair ----------

/** Escolha da conta Google. null quando a pessoa desistiu. */
async function askGoogle(): Promise<FirebaseAuth.OAuthCredential | null> {
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const res = await GoogleSignin.signIn();
  if (res.type !== 'success') return null;
  if (!res.data.idToken) throw new GroupError('O Google não confirmou a sua conta. Tente de novo.');
  return FirebaseAuth.GoogleAuthProvider.credential(res.data.idToken);
}

/** Entra com a conta Google; já entrou, devolve quem é. null quando a pessoa desistiu. */
export async function signIn(): Promise<Me | null> {
  const already = await currentMe();
  if (already) return already;
  const credential = await askGoogle();
  return credential && toMe((await FirebaseAuth.signInWithCredential(auth, credential)).user);
}

export async function signOut() {
  await FirebaseAuth.signOut(auth);
  await GoogleSignin.signOut().catch(() => {}); // para poder escolher outra conta depois
}

/**
 * Apaga a conta. O Firebase exige login recente: confirma antes de `cleanup` (sair dos grupos),
 * para não parar no meio. Devolve false quando a pessoa desistiu.
 */
export async function deleteAccount(cleanup: () => Promise<void>): Promise<boolean> {
  const user = auth.currentUser;
  if (!user) return false;
  const credential = await askGoogle();
  if (!credential) return false;
  await FirebaseAuth.reauthenticateWithCredential(user, credential);
  await cleanup();
  await FirebaseAuth.deleteUser(user);
  await GoogleSignin.revokeAccess().catch(() => {});
  await GoogleSignin.signOut().catch(() => {});
  return true;
}

/** Texto de erro para a tela. */
export function cloudError(e: unknown): string {
  if (e instanceof GroupError) return e.message;
  const code = String((e as { code?: unknown })?.code ?? '');
  if (code === 'auth/user-mismatch') return 'Escolha a mesma conta que você usa no kargo.';
  if (isDenied(e)) return 'O servidor não autorizou. Se continuar, avise quem cuida do app.';
  if (code === 'resource-exhausted') return 'Os grupos passaram do limite de uso de hoje. Amanhã voltam ao normal.';
  // 10 = o Google não reconheceu a assinatura deste APK
  if (code === '10' || code === 'DEVELOPER_ERROR') return 'O login do Google não reconheceu esta versão do app.';
  return 'Confira a internet e tente de novo.';
}
