/**
 * Treino junto: dois celulares na mesma academia fazendo o mesmo treino. Funções puras; quem fala
 * com o servidor é src/nuvem/dupla.ts.
 *
 * Cada celular grava só quando uma série termina (ou o treino acaba), para caber no plano grátis.
 */
import type { SharedRecord } from './grupos.ts';

export const DUO_PAGE = 'https://heitoranglada.github.io/gym-app/junto/';
/** O convite serve para quem está do lado: vale pouco. */
export const DUO_HOURS = 2;
/** Depois disto a dupla de um treino esquecido é encerrada. */
export const DUO_STALE_HOURS = 12;
/** Sem série nova há este tempo: a tela diz que não chega sinal. */
const QUIET_MS = 15 * 60_000;

export interface DuoPerson {
  uid: string;
  name: string;
  photo: string | null;
}

/** Quem chamou grava em `a`; quem entrou, em `b`. */
export type DuoSide = 'a' | 'b';

export interface DuoSet {
  /** Igual nos dois celulares para o mesmo exercício. */
  key: string;
  name: string;
  /** Série `n` de `of`. */
  n: number;
  of: number;
  /** Fim da série, em ms. */
  at: number;
}

export interface DuoEnd {
  /** "saiu": cancelou o treino ou parou de treinar junto. */
  how: 'fim' | 'saiu';
  exercises: number;
  minutes: number;
  records: SharedRecord[];
}

/** O que um mostra para o outro. Cargas, só as de um recorde e só se a pessoa deixou. */
export interface DuoProgress {
  sets: number;
  last: DuoSet | null;
  /** Nome do exercício em que está. null = fez todas as séries. */
  next: string | null;
  end: DuoEnd | null;
  /** Mandou força no fim. */
  cheer: boolean;
}

/** O que precisa ter mudado para valer uma gravação no servidor. */
export const duoSignature = (p: DuoProgress) => JSON.stringify([p.sets, p.last?.key, p.last?.n, p.end, p.cheer]);

/** Como está o meu treino, para saber de quem é a vez no aparelho. */
export interface DuoMine {
  /** Exercício da tela. */
  key: string | null;
  inSet: boolean;
  /** Fim da minha última série, em ms. */
  lastAt: number | null;
  lastKey: string | null;
}

export interface DuoLine {
  title: string;
  detail: string;
  /** O amigo acabou de sair do aparelho que eu vou usar. */
  myTurn: boolean;
  /** Para a notificação e o relógio. */
  short: string;
}

const first = (name: string) => name.split(' ')[0];

export function ago(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  return sec < 60 ? 'agora' : `há ${Math.floor(sec / 60)} min`;
}

export function duoLine(friend: string, p: DuoProgress | null, mine: DuoMine, now: number): DuoLine {
  const name = first(friend);
  const line = (title: string, detail: string, short: string, myTurn = false): DuoLine => ({ title, detail, short, myTurn });
  if (p?.end) return p.end.how === 'fim' ? line(`${name} terminou o treino`, `${p.sets} ${p.sets === 1 ? 'série' : 'séries'}`, `${name} terminou`) : line(`${name} saiu do treino`, 'o seu continua normal', `${name} saiu`);
  if (!p?.last) return line(`${name} está com você`, 'ainda não terminou a primeira série', `com ${name}`);
  const { last } = p;
  const title = `${name} · fez ${last.n} de ${last.of}`;
  const short = `${name} ${last.n}/${last.of}`;
  const same = last.key === mine.key;
  if (now - last.at > QUIET_MS) return line(title, `sem série nova ${ago(now - last.at)}`, short);
  // vale a série dele que terminou depois da minha: se a minha foi a última, a vez é dele
  if (same && !mine.inSet && last.at > (mine.lastAt ?? 0)) return line(title, 'aparelho livre, sua vez', `${name} ${last.n}/${last.of}, sua vez`, true);
  if (same && !mine.inSet && mine.lastKey === last.key && last.n < last.of) return line(title, `vez de ${name}`, short);
  const where = p.next == null ? 'fez todas as séries' : p.next === last.name ? (same ? 'no mesmo exercício' : last.name) : `indo para ${p.next}`;
  return line(title, `${where} · ${ago(now - last.at)}`, short);
}

// ---------- convite ----------

export const duoLink = (code: string) => `${DUO_PAGE}#${code}`;

export const duoMessage = (treino: string, code: string) => `Bora treinar junto no kargo? Treino ${treino}\n\nToque para entrar:\n${duoLink(code)}`;

/** Só aceita o endereço do treino junto: um convite de grupo tem o mesmo tamanho. */
export const findDuo = (text: string): string | null => text.match(/\/junto\/?#([A-Z2-7]{26})(?![A-Z2-7])/)?.[1] ?? null;
