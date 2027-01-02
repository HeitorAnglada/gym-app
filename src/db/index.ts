import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import { catalogRows, isBackup, type Backup, type Row } from './backup.ts';
import { MIGRATIONS, SCHEMA_VERSION, SINGLE_SET_COUNT_SQL, TABLES } from './schema.ts';

export const DATABASE_NAME = 'kargo.db';

export const newId = () => Crypto.randomUUID();
export const nowIso = () => new Date().toISOString();

/** Quanto uma escrita espera outra terminar antes de desistir com "database is locked". */
const BUSY_TIMEOUT_MS = 5000;

/**
 * Transação. O expo-sqlite abre uma conexão só para ela; sem espera configurada, uma escrita
 * que cruzasse com outra (dois toques rápidos em ↑↓, por exemplo) falharia na hora.
 */
export async function transaction(db: SQLiteDatabase, task: (tx: SQLiteDatabase) => Promise<void>): Promise<void> {
  await db.withExclusiveTransactionAsync(async (tx) => {
    await tx.execAsync(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
    await task(tx);
  });
}

/** Roda as migrações pendentes e completa o catálogo. Passado ao SQLiteProvider como onInit. */
export async function initDatabase(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS};`);
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  while (version < SCHEMA_VERSION) {
    const sql = MIGRATIONS[version];
    await transaction(db, async (tx) => {
      await tx.execAsync(sql);
      await tx.execAsync(`PRAGMA user_version = ${version + 1}`);
    });
    version += 1;
  }
  await addMissingCatalog(db);
  await seedTutorial(db);
}

/**
 * Decide uma vez só se o tutorial abre sozinho: sim no app vazio, não para quem já usava o kargo e
 * atualizou. Fica gravado porque, no primeiro uso, a ficha de um amigo pode entrar (por link) antes.
 */
async function seedTutorial(db: SQLiteDatabase): Promise<void> {
  const now = nowIso();
  await db.runAsync(
    `INSERT INTO setting (id, created_at, updated_at, key, value)
     SELECT ?, ?, ?, 'tutorialSeen', CASE WHEN EXISTS (SELECT 1 FROM program) OR EXISTS (SELECT 1 FROM workout) THEN 'true' ELSE 'false' END
     WHERE NOT EXISTS (SELECT 1 FROM setting WHERE key = 'tutorialSeen')`,
    newId(), now, now,
  );
}

/**
 * Coloca no banco os exercícios do catálogo que ele ainda não tem: todos no primeiro uso, só os novos
 * depois de uma atualização do app ou de importar um backup antigo. Os que já existem (mesmo com
 * outro nome ou apagados) ficam como estão.
 */
async function addMissingCatalog(db: SQLiteDatabase): Promise<void> {
  const rows = await db.getAllAsync<{ builtin_key: string }>('SELECT builtin_key FROM exercise WHERE builtin_key IS NOT NULL');
  const have = new Set(rows.map((r) => r.builtin_key));
  const missing = catalogRows(newId, nowIso()).filter((r) => !have.has(r.builtin_key as string));
  if (missing.length > 0) await transaction(db, (tx) => insertRows(tx, 'exercise', missing));
}

async function insertRows(db: SQLiteDatabase, table: string, rows: Row[]): Promise<void> {
  if (rows.length === 0) return;
  const cols = Object.keys(rows[0]);
  const stmt = await db.prepareAsync(
    `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
  );
  try {
    for (const r of rows) await stmt.executeAsync(cols.map((c) => r[c] ?? null));
  } finally {
    await stmt.finalizeAsync();
  }
}

/** Todas as tabelas num objeto, para salvar como arquivo. */
export async function exportBackup(db: SQLiteDatabase): Promise<Backup> {
  const tables = {} as Backup['tables'];
  for (const t of TABLES) tables[t] = await db.getAllAsync<Row>(`SELECT * FROM ${t}`);
  return { format: 'kargo-backup', schemaVersion: SCHEMA_VERSION, exportedAt: nowIso(), tables };
}

/** Troca todos os dados do aparelho pelos do backup. A tela pede confirmação antes. */
export async function importBackup(db: SQLiteDatabase, data: unknown): Promise<void> {
  if (!isBackup(data)) throw new Error('Esse arquivo não é um backup do kargo.');
  if (data.schemaVersion > SCHEMA_VERSION) {
    throw new Error('Esse backup é de uma versão mais nova do kargo. Atualize o app e tente de novo.');
  }
  // foreign_keys só muda fora de transação no SQLite.
  await db.execAsync('PRAGMA foreign_keys = OFF;');
  try {
    await transaction(db, async (tx) => {
      for (const t of [...TABLES].reverse()) await tx.execAsync(`DELETE FROM ${t}`);
      for (const t of TABLES) await insertRows(tx, t, data.tables[t] ?? []);
      // backup de antes da série única ainda traz faixas ("3 a 4")
      await tx.execAsync(SINGLE_SET_COUNT_SQL);
    });
    await addMissingCatalog(db);
  } finally {
    await db.execAsync('PRAGMA foreign_keys = ON;');
  }
}
