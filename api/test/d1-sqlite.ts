// D1 em memória para testes: node:sqlite (Node 22.5+) com as migrations reais de db/migrations.
// process.getBuiltinModule evita que o Vite tente resolver 'node:sqlite' e não mistura tipos do Node no Worker.
type Row = Record<string, unknown>;
type SqliteStmt = { get(...p: unknown[]): Row | undefined; all(...p: unknown[]): Row[]; run(...p: unknown[]): { changes: number } };
type SqliteDb = { exec(sql: string): void; prepare(sql: string): SqliteStmt };

// biome-ignore lint/suspicious/noExplicitAny: módulos nativos do Node sem tipos neste projeto
const nodeProcess = (globalThis as any).process;
const { DatabaseSync } = nodeProcess.getBuiltinModule('node:sqlite');
const fs = nodeProcess.getBuiltinModule('node:fs');
const path = nodeProcess.getBuiltinModule('node:path');

const MIGRATIONS = path.resolve(nodeProcess.cwd(), nodeProcess.cwd().endsWith('api') ? '../db/migrations' : 'db/migrations');

class Stmt {
  constructor(private db: SqliteDb, private sql: string, private params: unknown[] = []) {}
  bind(...params: unknown[]) {
    return new Stmt(this.db, this.sql, params);
  }
  async first<T = Row>(col?: string): Promise<T | null> {
    const r = this.db.prepare(this.sql).get(...this.params);
    if (!r) return null;
    return (col ? r[col] : { ...r }) as T;
  }
  async all<T = Row>() {
    return { results: this.db.prepare(this.sql).all(...this.params).map((r) => ({ ...r })) as T[], success: true };
  }
  async run() {
    const { changes } = this.db.prepare(this.sql).run(...this.params);
    return { success: true, meta: { changes } };
  }
}

export function criarD1(): { d1: D1Database; sql: SqliteDb } {
  const sql: SqliteDb = new DatabaseSync(':memory:');
  for (const f of (fs.readdirSync(MIGRATIONS) as string[]).filter((f) => f.endsWith('.sql')).sort()) {
    sql.exec(fs.readFileSync(path.join(MIGRATIONS, f), 'utf8'));
  }
  const d1 = {
    prepare: (q: string) => new Stmt(sql, q),
    async batch(stmts: Stmt[]) {
      sql.exec('BEGIN');
      try {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        sql.exec('COMMIT');
        return out;
      } catch (e) {
        sql.exec('ROLLBACK');
        throw e;
      }
    },
  };
  return { d1: d1 as unknown as D1Database, sql };
}
