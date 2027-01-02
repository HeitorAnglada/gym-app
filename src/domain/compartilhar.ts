/**
 * Compartilhar uma ficha sem servidor: a ficha inteira vai dentro do próprio link (ou do QR code).
 *
 * O código é binário em base32 (A–Z e 2–7): cabe num QR pequeno e o WhatsApp não estraga
 * (nada de "_" ou "-", que ele lê como formatação). Vai depois do "#", parte do link que o
 * navegador não manda para o servidor.
 *
 * Exercício do catálogo vai como um número de 2 bytes tirado da key, que nunca muda; exercício
 * criado pela pessoa vai com nome, grupo e equipamento. Cargas e histórico não vão.
 *
 * Mudou o formato? Suba FORMAT: um app antigo avisa que precisa atualizar em vez de ler errado.
 */
import { CATALOG, type Equipment, type ExerciseKind, type MuscleGroup } from '../data/catalog.ts';

export const SHARE_PAGE = 'https://heitoranglada.github.io/gym-app/';

const FORMAT = 1;

export type SharedExercise =
  | { key: string }
  | { name: string; muscle: MuscleGroup; equipment: Equipment; kind: ExerciseKind };

export interface SharedSlot {
  main: SharedExercise;
  subs: SharedExercise[];
  sets: number;
  repsMin: number;
  repsMax: number;
  restSec: number;
  priority: boolean;
}

export interface SharedRoutine {
  code: string;
  name: string;
  weekday: number | null;
  slots: SharedSlot[];
}

export interface SharedProgram {
  name: string;
  routines: SharedRoutine[];
}

const NAME_BY_KEY = new Map(CATALOG.map((c) => [c.key, c.name]));
export const exerciseName = (e: SharedExercise) => ('key' in e ? (NAME_BY_KEY.get(e.key) ?? e.key) : e.name);

/** Erro com texto pronto para a tela. */
export class ShareError extends Error {}

// A posição nestas listas vai no código: só acrescente no fim, nunca mude a ordem.
const MUSCLES: MuscleGroup[] = ['peito', 'costas', 'ombro', 'biceps', 'triceps', 'antebraco', 'quadriceps', 'posterior', 'gluteo', 'panturrilha', 'core'];
const EQUIPMENT: Equipment[] = ['barra', 'halteres', 'maquina', 'polia', 'smith', 'peso_corporal', 'outro'];
const KINDS: ExerciseKind[] = ['carga', 'tempo'];

/** Números a partir daqui apontam para a lista de exercícios criados pela pessoa. */
const CUSTOM_BASE = 0xff00;
const MAX_CUSTOM = 0xff;
const NO_WEEKDAY = 7;
const PRIORITY_BIT = 0x80;

function fnv1a(bytes: Iterable<number>): number {
  let h = 0x811c9dc5;
  for (const b of bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h;
}

/** Número de 2 bytes de um exercício do catálogo. O teste garante que não há dois iguais. */
export function exerciseNumber(key: string): number {
  return fnv1a(utf8(key)) % CUSTOM_BASE;
}

const KEY_BY_NUMBER = new Map(CATALOG.map((c) => [exerciseNumber(c.key), c.key]));

// ---------- ficha → código ----------

export function encodeProgram(program: SharedProgram): string {
  const customs: Extract<SharedExercise, { name: string }>[] = [];
  const customIndex = new Map<string, number>();
  const body: number[] = [];
  const out = { u8: (n: number) => body.push(clamp(n, 0xff)), u16: (n: number) => { const v = clamp(n, 0xffff); body.push(v >> 8, v & 0xff); } };
  const text = (s: string, to: number[]) => {
    const bytes = utf8(s, 0xff);
    to.push(bytes.length, ...bytes);
  };
  const count = (n: number) => {
    if (n > 0xff) throw new ShareError('Essa ficha é grande demais para compartilhar.');
    body.push(n);
  };
  const exercise = (e: SharedExercise) => {
    if ('key' in e) return out.u16(exerciseNumber(e.key));
    const id = JSON.stringify([e.name, e.muscle, e.equipment, e.kind]);
    let i = customIndex.get(id);
    if (i === undefined) {
      i = customs.push(e) - 1;
      if (i >= MAX_CUSTOM) throw new ShareError('Essa ficha tem exercícios criados demais para compartilhar.');
      customIndex.set(id, i);
    }
    out.u16(CUSTOM_BASE + i);
  };

  count(program.routines.length);
  for (const r of program.routines) {
    text(r.code, body);
    text(r.name, body);
    out.u8(r.weekday ?? NO_WEEKDAY);
    count(r.slots.length);
    for (const s of r.slots) {
      const subs = s.subs.slice(0, PRIORITY_BIT - 1);
      exercise(s.main);
      out.u8(s.sets);
      out.u8(s.repsMin);
      out.u8(s.repsMax);
      out.u16(s.restSec);
      out.u8((s.priority ? PRIORITY_BIT : 0) | subs.length);
      subs.forEach(exercise);
    }
  }

  const head: number[] = [FORMAT];
  text(program.name, head);
  head.push(customs.length);
  for (const c of customs) {
    text(c.name, head);
    head.push(MUSCLES.indexOf(c.muscle), EQUIPMENT.indexOf(c.equipment), KINDS.indexOf(c.kind));
  }
  const all = [...head, ...body];
  const sum = fnv1a(all);
  return toBase32([...all, (sum >>> 8) & 0xff, sum & 0xff]);
}

export const shareLink = (code: string) => `${SHARE_PAGE}#${code}`;

export function shareMessage(program: SharedProgram, code: string): string {
  const routines = program.routines.map((r) => r.code).join(' → ');
  return `Minha ficha no kargo: ${program.name} (${routines})\n\nToque para abrir no app:\n${shareLink(code)}`;
}

// ---------- código → ficha ----------

export function decodeProgram(code: string): SharedProgram {
  const bytes = fromBase32(code);
  if (!hasValidSum(bytes)) throw new ShareError('Esse link está incompleto. Peça para mandarem de novo.');
  if (bytes[0] !== FORMAT) throw new ShareError('Essa ficha é de uma versão mais nova do kargo. Atualize o app e tente de novo.');

  let at = 1;
  const end = bytes.length - 2;
  const u8 = () => {
    if (at >= end) throw new ShareError('Não consegui ler essa ficha.');
    return bytes[at++];
  };
  const u16 = () => (u8() << 8) | u8();
  const text = () => fromUtf8(Array.from({ length: u8() }, u8));
  const pick = <T,>(list: T[]): T => {
    const v = list[u8()];
    if (v === undefined) throw new ShareError('Não consegui ler essa ficha.');
    return v;
  };
  const list = <T,>(n: number, read: () => T): T[] => Array.from({ length: n }, read);

  const name = text().trim() || 'Ficha';
  const customs = list(u8(), () => ({ name: text().trim() || 'Exercício', muscle: pick(MUSCLES), equipment: pick(EQUIPMENT), kind: pick(KINDS) }));
  const exercise = (): SharedExercise => {
    const n = u16();
    if (n >= CUSTOM_BASE) {
      const c = customs[n - CUSTOM_BASE];
      if (!c) throw new ShareError('Não consegui ler essa ficha.');
      return c;
    }
    const key = KEY_BY_NUMBER.get(n);
    if (!key) throw new ShareError('Essa ficha usa um exercício que o seu kargo ainda não tem. Atualize o app e tente de novo.');
    return { key };
  };
  const routines = list(u8(), () => {
    const code = text().trim();
    const routineName = text().trim();
    const weekday = u8();
    const slots = list(u8(), () => {
      const main = exercise();
      const sets = Math.max(1, u8());
      const a = Math.max(1, u8());
      const b = Math.max(1, u8());
      const restSec = u16();
      const flags = u8();
      return {
        main, sets, repsMin: Math.min(a, b), repsMax: Math.max(a, b), restSec,
        priority: (flags & PRIORITY_BIT) !== 0,
        subs: list(flags & (PRIORITY_BIT - 1), exercise),
      };
    });
    return { code, name: routineName, weekday: weekday < NO_WEEKDAY ? weekday : null, slots };
  });
  return { name, routines };
}

/** Acha o código da ficha num link ou na mensagem inteira do WhatsApp colada. */
export function findCode(text: string): string | null {
  const candidates = text.match(/[A-Z2-7]{16,}/g) ?? [];
  const byLength = [...candidates].sort((a, b) => b.length - a.length);
  return byLength.find((c) => hasValidSum(fromBase32(c))) ?? byLength[0] ?? null;
}

// ---------- bytes ----------

const clamp = (n: number, max: number) => Math.min(max, Math.max(0, Math.round(n)));

function hasValidSum(bytes: number[]): boolean {
  if (bytes.length < 5) return false;
  const sum = fnv1a(bytes.slice(0, -2));
  return bytes[bytes.length - 2] === ((sum >>> 8) & 0xff) && bytes[bytes.length - 1] === (sum & 0xff);
}

/** Texto em UTF-8 com até `max` bytes, sem partir uma letra ao meio. */
function utf8(s: string, max = Infinity): number[] {
  const out: number[] = [];
  for (const ch of s) {
    // emoji cortado ao meio (limite de caracteres do campo) não tem UTF-8: fica de fora
    if (/^[\uD800-\uDFFF]$/.test(ch)) continue;
    const bytes = encodeURIComponent(ch).match(/%..|./g)!.map((t) => (t.length > 1 ? parseInt(t.slice(1), 16) : t.charCodeAt(0)));
    if (out.length + bytes.length > max) break;
    out.push(...bytes);
  }
  return out;
}

function fromUtf8(bytes: number[]): string {
  try {
    return decodeURIComponent(bytes.map((b) => `%${b.toString(16).padStart(2, '0')}`).join(''));
  } catch {
    throw new ShareError('Não consegui ler essa ficha.');
  }
}

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function toBase32(bytes: number[]): string {
  let out = '';
  let acc = 0;
  let bits = 0;
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += B32[(acc >>> bits) & 31];
    }
    acc &= (1 << bits) - 1;
  }
  return bits ? out + B32[(acc << (5 - bits)) & 31] : out;
}

function fromBase32(code: string): number[] {
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const ch of code) {
    const v = B32.indexOf(ch);
    if (v < 0) return [];
    acc = (acc << 5) | v;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >>> bits) & 0xff);
    }
    acc &= (1 << bits) - 1;
  }
  return out;
}
