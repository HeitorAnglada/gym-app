/**
 * Grupos no Firestore. Quem pode o quê está em firestore.rules; aqui as escritas seguem o
 * formato que as regras exigem (entrar e sair mexem em memberCount na mesma gravação).
 *
 *   users/{uid}/groups/{gid}   de quais grupos a pessoa participa (só ela lê)
 *   groups/{gid}               nome, dono, quantas pessoas, convite que vale agora
 *   groups/{gid}/members/{uid} nome, foto e números da pessoa
 *   groups/{gid}/events/{uid}_{treino}  atividade
 *   invites/{código}           a que grupo o convite leva
 */
import {
  collection, deleteDoc, deleteField, doc, getDoc, getDocs, increment, limit, orderBy, query, serverTimestamp, setDoc, Timestamp,
  updateDoc, where, writeBatch, type Firestore,
} from 'firebase/firestore/lite';

import type { GroupRef } from '../db/grupos.ts';
import { INVITE_DAYS, type EventData, type Member, type MemberStats } from '../domain/grupos.ts';

export interface Me {
  uid: string;
  name: string;
  photo: string | null;
}

export interface Group {
  id: string;
  name: string;
  ownerId: string;
  memberCount: number;
  invite: string | null;
  inviteExpires: number;
}

export interface GroupEvent extends EventData {
  id: string;
  uid: string;
  likes: string[];
}

export interface Invite {
  code: string;
  groupId: string;
  groupName: string;
  by: string;
  expired: boolean;
}

/** Erro com texto pronto para a tela. */
export class GroupError extends Error {}

const groupDoc = (fs: Firestore, gid: string) => doc(fs, 'groups', gid);
const memberDoc = (fs: Firestore, gid: string, uid: string) => doc(fs, 'groups', gid, 'members', uid);
const eventDoc = (fs: Firestore, gid: string, uid: string, workoutId: string) => doc(fs, 'groups', gid, 'events', `${uid}_${workoutId}`);
const mineDoc = (fs: Firestore, uid: string, gid: string) => doc(fs, 'users', uid, 'groups', gid);
const ms = (v: unknown) => (v instanceof Timestamp ? v.toMillis() : 0);
export const isDenied = (e: unknown) => (e as { code?: string })?.code === 'permission-denied';

// ---------- ler ----------

export async function fetchMyGroups(fs: Firestore, uid: string): Promise<GroupRef[]> {
  const snap = await getDocs(collection(fs, 'users', uid, 'groups'));
  return snap.docs.map((d) => ({ id: d.id, name: String(d.data().name), joinedAt: ms(d.data().joinedAt) })).sort((a, b) => a.joinedAt - b.joinedAt);
}

/** null quando o grupo acabou ou a pessoa foi tirada dele. */
export async function fetchGroup(fs: Firestore, gid: string): Promise<Group | null> {
  try {
    const d = await getDoc(groupDoc(fs, gid));
    if (!d.exists()) return null;
    const v = d.data();
    return { id: gid, name: v.name, ownerId: v.ownerId, memberCount: v.memberCount, invite: v.invite ?? null, inviteExpires: ms(v.inviteExpires) };
  } catch (e) {
    if (isDenied(e)) return null;
    throw e;
  }
}

export async function fetchMembers(fs: Firestore, gid: string): Promise<Member[]> {
  const snap = await getDocs(collection(fs, 'groups', gid, 'members'));
  return snap.docs.map((d) => {
    const v = d.data();
    return {
      uid: d.id, name: v.name, photo: v.photo ?? null, joinedAt: ms(v.joinedAt), week: v.week, days: v.days, weekCount: v.weekCount,
      month: v.month, monthCount: v.monthCount, streak: v.streak, goal: v.goal, record: v.record ?? null,
    };
  });
}

export async function fetchEvents(fs: Firestore, gid: string, max = 30): Promise<GroupEvent[]> {
  const snap = await getDocs(query(collection(fs, 'groups', gid, 'events'), orderBy('at', 'desc'), limit(max)));
  return snap.docs.map((d) => {
    const v = d.data();
    return {
      id: d.id, uid: v.uid, workoutId: v.workoutId, code: v.code ?? null, exercises: v.exercises, minutes: v.minutes, records: v.records,
      at: ms(v.at), likes: Object.keys(v.likes ?? {}),
    };
  });
}

export async function fetchInvite(fs: Firestore, code: string): Promise<Invite> {
  const d = await getDoc(doc(fs, 'invites', code));
  if (!d.exists()) throw new GroupError('Esse convite não vale mais. Peça um novo.');
  const v = d.data();
  return { code, groupId: v.groupId, groupName: v.groupName, by: v.by, expired: ms(v.expires) <= Date.now() };
}

// ---------- entrar e sair ----------

const memberData = (me: Me, stats: MemberStats) => ({ name: me.name, photo: me.photo, ...stats });

export async function createGroup(fs: Firestore, me: Me, name: string, stats: MemberStats): Promise<GroupRef> {
  const ref = doc(collection(fs, 'groups'));
  const batch = writeBatch(fs);
  batch.set(ref, { name: name.trim(), ownerId: me.uid, memberCount: 1, createdAt: serverTimestamp(), invite: null, inviteExpires: null });
  batch.set(memberDoc(fs, ref.id, me.uid), { ...memberData(me, stats), invite: null, joinedAt: serverTimestamp() });
  batch.set(mineDoc(fs, me.uid, ref.id), { name: name.trim(), joinedAt: serverTimestamp() });
  await batch.commit();
  return { id: ref.id, name: name.trim(), joinedAt: Date.now() };
}

export async function joinGroup(fs: Firestore, me: Me, invite: Invite, stats: MemberStats): Promise<GroupRef> {
  const batch = writeBatch(fs);
  batch.update(groupDoc(fs, invite.groupId), { memberCount: increment(1) });
  batch.set(memberDoc(fs, invite.groupId, me.uid), { ...memberData(me, stats), invite: invite.code, joinedAt: serverTimestamp() });
  batch.set(mineDoc(fs, me.uid, invite.groupId), { name: invite.groupName, joinedAt: serverTimestamp() });
  try {
    await batch.commit();
  } catch (e) {
    if (isDenied(e)) throw new GroupError('Esse convite não vale mais ou o grupo já está cheio. Peça um novo.');
    throw e;
  }
  return { id: invite.groupId, name: invite.groupName, joinedAt: Date.now() };
}

async function deleteEventsOf(fs: Firestore, gid: string, uid: string) {
  const snap = await getDocs(query(collection(fs, 'groups', gid, 'events'), where('uid', '==', uid)));
  for (let i = 0; i < snap.docs.length; i += 200) {
    const batch = writeBatch(fs);
    for (const d of snap.docs.slice(i, i + 200)) batch.delete(d.ref);
    await batch.commit();
  }
}

/**
 * Sai do grupo e apaga o que a pessoa tinha nele. O dono passa o grupo para quem está há mais
 * tempo; se era a última pessoa, o grupo acaba.
 */
export async function leaveGroup(fs: Firestore, uid: string, gid: string) {
  const group = await fetchGroup(fs, gid);
  if (!group) {
    await deleteDoc(mineDoc(fs, uid, gid));
    return;
  }
  const others = (await fetchMembers(fs, gid)).filter((m) => m.uid !== uid).sort((a, b) => a.joinedAt - b.joinedAt);
  await deleteEventsOf(fs, gid, uid);
  const batch = writeBatch(fs);
  batch.delete(memberDoc(fs, gid, uid));
  batch.delete(mineDoc(fs, uid, gid));
  if (others.length === 0) {
    if (group.invite) batch.delete(doc(fs, 'invites', group.invite));
    batch.delete(groupDoc(fs, gid));
  } else {
    batch.update(groupDoc(fs, gid), { memberCount: increment(-1), ...(group.ownerId === uid ? { ownerId: others[0].uid } : {}) });
  }
  await batch.commit();
}

/** Só o dono. O convite antigo para de valer, para a pessoa não voltar por ele. */
export async function removeMember(fs: Firestore, group: Group, uid: string) {
  await deleteEventsOf(fs, group.id, uid);
  const batch = writeBatch(fs);
  batch.delete(memberDoc(fs, group.id, uid));
  batch.update(groupDoc(fs, group.id), { memberCount: increment(-1), invite: null, inviteExpires: null });
  await batch.commit();
}

/** O convite que vale agora, ou um novo quando não há ou está para vencer. */
export async function currentInvite(fs: Firestore, me: Me, group: Group, newCode: () => string): Promise<string> {
  if (group.invite && group.inviteExpires > Date.now() + 86400_000) return group.invite;
  const code = newCode();
  const expires = Timestamp.fromMillis(Date.now() + INVITE_DAYS * 86400_000);
  const batch = writeBatch(fs);
  batch.update(groupDoc(fs, group.id), { invite: code, inviteExpires: expires });
  batch.set(doc(fs, 'invites', code), { groupId: group.id, groupName: group.name, by: me.name, expires });
  if (group.invite) batch.delete(doc(fs, 'invites', group.invite));
  await batch.commit();
  return code;
}

// ---------- mandar o próprio progresso ----------

export async function sendStats(fs: Firestore, me: Me, gid: string, stats: MemberStats) {
  await updateDoc(memberDoc(fs, gid, me.uid), memberData(me, stats));
}

export async function sendEvent(fs: Firestore, uid: string, gid: string, e: EventData) {
  const { at, ...rest } = e;
  const data = { uid, ...rest, at: Timestamp.fromMillis(at) };
  // o treino pode já estar lá (corrigido depois, ou outro celular da pessoa): não mexe nas forças
  await setDoc(eventDoc(fs, gid, uid, e.workoutId), data, { merge: true });
}

export async function deleteEvent(fs: Firestore, uid: string, gid: string, workoutId: string) {
  await deleteDoc(eventDoc(fs, gid, uid, workoutId));
}

export async function setLike(fs: Firestore, uid: string, gid: string, eventId: string, on: boolean) {
  await updateDoc(doc(fs, 'groups', gid, 'events', eventId), { [`likes.${uid}`]: on ? true : deleteField() });
}
