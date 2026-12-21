/**
 * Base temporal para tests. Debe ser el PRIMER import del archivo de test:
 * `db.ts` lee `FINANZAS_DB` al importarse y abre la conexión ahí mismo.
 *
 * Por eso este módulo no importa `@/lib/db` de forma estática: los imports se
 * evalúan antes que el cuerpo y se abriría la base real.
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after } from "node:test";
import type { DatabaseSync } from "node:sqlite";

export const TEST_DB_PATH = path.join(
  os.tmpdir(),
  `finanzas-test-${process.pid}-${randomBytes(4).toString("hex")}.db`,
);

type GlobalWithDb = typeof globalThis & { __finanzasDb?: DatabaseSync };

if ((globalThis as GlobalWithDb).__finanzasDb) {
  throw new Error('Importa "@/test/db" antes que cualquier módulo que use la base');
}
process.env.FINANZAS_DB = TEST_DB_PATH;

/** Deja la base como recién creada: solo ajustes y categorías por defecto. */
export async function resetDb(): Promise<void> {
  const { db, DB_PATH, seedDefaults } = await import("@/lib/db");
  // Última barrera antes de borrar: nunca vaciar una base que no sea la del test.
  if (DB_PATH !== TEST_DB_PATH) {
    throw new Error(`resetDb solo corre sobre la base temporal, no sobre ${DB_PATH}`);
  }
  const tables = db
    .prepare(
      `SELECT name FROM sqlite_master
       WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != 'categories'`,
    )
    .all() as Array<{ name: string }>;
  // Sin llaves foráneas el orden de borrado no importa y una tabla nueva entra sola.
  db.exec("PRAGMA foreign_keys = OFF");
  try {
    for (const { name } of tables) db.exec(`DELETE FROM "${name}"`);
  } finally {
    db.exec("PRAGMA foreign_keys = ON");
  }
  seedDefaults(db);
}

after(() => {
  (globalThis as GlobalWithDb).__finanzasDb?.close();
  for (const suffix of ["", "-wal", "-shm"]) {
    fs.rmSync(TEST_DB_PATH + suffix, { force: true });
  }
});
