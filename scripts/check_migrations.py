"""Valida que todas as migrations aplicam em SQLite com os limites do D1."""
import sqlite3, glob, sys
c = sqlite3.connect(':memory:')
# D1 limita SELECT composto (UNION/UNION ALL) a 5 termos; reproduz o limite aqui (Python 3.11+).
c.setlimit(sqlite3.SQLITE_LIMIT_COMPOUND_SELECT, 5)
for f in sorted(glob.glob('db/migrations/*.sql')):
    c.executescript(open(f, encoding='utf-8').read()); print('ok', f)
tabelas = c.execute("select count(*) from sqlite_master where type='table'").fetchone()[0]
print('tabelas:', tabelas)
sys.exit(0 if tabelas > 30 else 1)
