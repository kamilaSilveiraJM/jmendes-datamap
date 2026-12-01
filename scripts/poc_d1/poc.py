"""POC D1 (#9, AV-24): carga sintética, vizinhança do grafo (CTE) e busca FTS5.

Uso (na raiz do repositório):
  python3 -I scripts/poc_d1/poc.py local                       # 1k, 10k e 50k ativos em SQLite local
  python3 -I scripts/poc_d1/poc.py gerar 10000 carga.sql       # SQL de carga para importar no D1
  python3 -I scripts/poc_d1/poc.py remoto 10000 <banco> <cfg>  # mede no D1 remoto (wrangler)

Dados 100% fictícios: nenhum nome de pessoa, e-mail ou conteúdo operacional.
"""
import glob, json, os, random, sqlite3, statistics, subprocess, sys, time

CENARIOS = [1_000, 10_000, 50_000]
DIST = {'indicador': .20, 'dado': .35, 'sistema': .03, 'processo': .10,
        'relatorio': .12, 'planilha': .12, 'integracao': .08}
TERMOS = ['Receita', 'Custo', 'Margem', 'Análise', 'Previsão', 'Orçamento', 'Produção',
          'Manutenção', 'Segurança', 'Logística', 'Contratação', 'Faturamento', 'Estoque',
          'Inspeção', 'Frota', 'Obra', 'Medição', 'Conformidade', 'Despesa', 'Execução']
QUALIF = ['mensal', 'diária', 'por área', 'consolidada', 'operacional', 'acumulada',
          'por contrato', 'por projeto', 'realizada', 'planejada']


def _skew(n, rnd):
    """Índice com viés para os primeiros itens (hubs realistas: poucos sistemas muito usados)."""
    return int(n * rnd.random() ** 2)


def gerar(n, seed=42):
    """Devolve dict tabela -> (colunas, linhas)."""
    rnd = random.Random(seed)
    q = {t: max(5, int(n * p)) for t, p in DIST.items()}
    n_area, n_pessoa = max(20, n // 250), max(50, n // 20)
    ids = {t: [f'{t[:3]}-{i:06d}' for i in range(k)] for t, k in q.items()}
    areas = [f'are-{i:04d}' for i in range(n_area)]
    pessoas = [f'pes-{i:05d}' for i in range(n_pessoa)]
    pick = lambda t: ids[t][_skew(len(ids[t]), rnd)]
    area = lambda: rnd.choice(areas)
    nome = lambda i: f'{rnd.choice(TERMOS)} {rnd.choice(QUALIF)} {i}'
    T = {}
    T['area'] = (['id', 'nome', 'tipo'], [(a, f'Área fictícia {i}', 'AREA') for i, a in enumerate(areas)])
    T['pessoa'] = (['id', 'nome', 'area_id'], [(p, f'Pessoa fictícia {i}', area()) for i, p in enumerate(pessoas)])
    T['sistema'] = (['id', 'nome', 'area_id', 'status'], [(s, f'Sistema {i}', area(), 'PUBLICADO') for i, s in enumerate(ids['sistema'])])
    T['processo'] = (['id', 'nome', 'area_id', 'status'], [(p, nome(i), area(), 'PUBLICADO') for i, p in enumerate(ids['processo'])])
    T['relatorio'] = (['id', 'nome', 'area_id', 'sistema_id', 'status'],
                      [(r, nome(i), area(), pick('sistema'), 'PUBLICADO') for i, r in enumerate(ids['relatorio'])])
    T['planilha'] = (['id', 'nome', 'area_id', 'status'], [(p, nome(i), area(), 'PUBLICADO') for i, p in enumerate(ids['planilha'])])
    T['integracao'] = (['id', 'nome', 'sistema_origem_id', 'sistema_destino_id', 'status'],
                       [(x, f'Integração {i}', pick('sistema'), pick('sistema'), 'PUBLICADO') for i, x in enumerate(ids['integracao'])])
    T['indicador'] = (['id', 'nome', 'descricao', 'area_id', 'status'],
                      [(x, nome(i), f'Indicador de {rnd.choice(TERMOS).lower()} {rnd.choice(QUALIF)}', area(), 'PUBLICADO')
                       for i, x in enumerate(ids['indicador'])])
    T['dado'] = (['id', 'nome', 'descricao', 'area_id', 'processo_id', 'status'],
                 [(x, nome(i), f'Dado de {rnd.choice(TERMOS).lower()}', area(), pick('processo'), 'PUBLICADO')
                  for i, x in enumerate(ids['dado'])])

    def rel(tabela, cols, pares):
        T[tabela] = (cols, sorted(set(pares)))

    rel('indicador_dado', ['indicador_id', 'dado_id'], [(i, pick('dado')) for i in ids['indicador'] for _ in range(3)])
    rel('indicador_consumidor', ['indicador_id', 'area_id'], [(i, area()) for i in ids['indicador'] for _ in range(rnd.randint(1, 2))])
    rel('indicador_relatorio', ['indicador_id', 'relatorio_id'], [(i, pick('relatorio')) for i in ids['indicador']])
    rel('indicador_processo', ['indicador_id', 'processo_id'], [(i, pick('processo')) for i in ids['indicador']])
    rel('indicador_planilha', ['indicador_id', 'planilha_id'], [(i, pick('planilha')) for i in ids['indicador'] if rnd.random() < .3])
    rel('dado_sistema', ['dado_id', 'sistema_id', 'papel', 'fonte_oficial'],
        [(d, pick('sistema'), 'ORIGEM', 1) for d in ids['dado']] +
        [(d, pick('sistema'), 'CONSUMO', 0) for d in ids['dado'] if rnd.random() < .5])
    rel('dado_planilha', ['dado_id', 'planilha_id'], [(d, pick('planilha')) for d in ids['dado'] if rnd.random() < .2])
    rel('dado_integracao', ['dado_id', 'integracao_id'], [(d, pick('integracao')) for d in ids['dado'] if rnd.random() < .3])
    rel('relatorio_dado', ['relatorio_id', 'dado_id'], [(r, pick('dado')) for r in ids['relatorio'] for _ in range(3)])
    rel('planilha_sistema', ['planilha_id', 'sistema_id'], [(p, pick('sistema')) for p in ids['planilha']])
    rel('sistema_processo', ['sistema_id', 'processo_id'], [(pick('sistema'), p) for p in ids['processo'] for _ in range(rnd.randint(1, 2))])
    rel('ativo_responsavel', ['tipo_ativo', 'ativo_id', 'pessoa_id', 'papel'],
        [(t.upper(), x, rnd.choice(pessoas), papel) for t in ids for x in ids[t] for papel in ('DONO', 'CURADOR')])
    fts = []
    for t in ('indicador', 'dado', 'processo', 'relatorio', 'planilha'):
        cols, linhas = T[t]
        idesc = cols.index('descricao') if 'descricao' in cols else None
        fts += [(t.upper(), r[0], r[1], r[idesc] if idesc else None) for r in linhas]
    T['busca_fts'] = (['tipo', 'id', 'nome', 'descricao'], fts)
    return T


def _lit(v):
    if v is None:
        return 'NULL'
    if isinstance(v, int):
        return str(v)
    return "'" + str(v).replace("'", "''") + "'"


def sql_carga(T, lote=200):
    out = []
    for tabela, (cols, linhas) in T.items():
        for i in range(0, len(linhas), lote):
            vals = ','.join('(' + ','.join(_lit(v) for v in r) + ')' for r in linhas[i:i + lote])
            out.append(f'INSERT INTO {tabela} ({",".join(cols)}) VALUES {vals};')
    return '\n'.join(out) + '\n'


# ===== Consultas medidas =====
# A: vizinhança sobre a view vw_grafo_arestas (modelo atual, ADR 005/006).
# B: mesma consulta sobre uma tabela de arestas materializada e indexada nos dois sentidos.
def q_vizinhanca(fonte, tipo, id_, prof):
    return f"""
WITH RECURSIVE
arestas(a_tipo, a_id, b_tipo, b_id) AS (
  SELECT origem_tipo, origem_id, destino_tipo, destino_id FROM {fonte}
  UNION ALL SELECT destino_tipo, destino_id, origem_tipo, origem_id FROM {fonte}),
viz(tipo, id, nivel) AS (
  SELECT '{tipo}', '{id_}', 0
  UNION
  SELECT e.b_tipo, e.b_id, v.nivel + 1 FROM viz v
  JOIN arestas e ON e.a_tipo = v.tipo AND e.a_id = v.id
  WHERE v.nivel < {prof} AND (v.nivel = 0 OR v.tipo NOT IN ('AREA', 'PESSOA')))
SELECT tipo, id, MIN(nivel) AS nivel FROM viz GROUP BY tipo, id"""


def q_vizinhanca_2s(fonte, tipo, id_, prof):
    """Mesma regra, mas com dois passos recursivos (um por sentido): permite usar índice em cada ponta."""
    filtro = f"v.nivel < {prof} AND (v.nivel = 0 OR v.tipo NOT IN ('AREA', 'PESSOA'))"
    return f"""
WITH RECURSIVE viz(tipo, id, nivel) AS (
  SELECT '{tipo}', '{id_}', 0
  UNION
  SELECT e.destino_tipo, e.destino_id, v.nivel + 1 FROM viz v
  JOIN {fonte} e ON e.origem_tipo = v.tipo AND e.origem_id = v.id WHERE {filtro}
  UNION
  SELECT e.origem_tipo, e.origem_id, v.nivel + 1 FROM viz v
  JOIN {fonte} e ON e.destino_tipo = v.tipo AND e.destino_id = v.id WHERE {filtro})
SELECT tipo, id, MIN(nivel) AS nivel FROM viz GROUP BY tipo, id"""


SQL_MATERIALIZAR = """
DROP TABLE IF EXISTS poc_aresta;
CREATE TABLE poc_aresta AS SELECT * FROM vw_grafo_arestas;
CREATE INDEX ix_poc_aresta_o ON poc_aresta(origem_tipo, origem_id);
CREATE INDEX ix_poc_aresta_d ON poc_aresta(destino_tipo, destino_id);
"""


def consultas(T):
    ind = T['indicador'][1][len(T['indicador'][1]) // 2][0]  # indicador comum
    hub = T['sistema'][1][0][0]                               # sistema mais conectado
    qs = {}
    variantes = (('A view, CTE atual', q_vizinhanca, 'vw_grafo_arestas'),
                 ('B view, 2 sentidos', q_vizinhanca_2s, 'vw_grafo_arestas'),
                 ('C materializada, 2 sentidos', q_vizinhanca_2s, 'poc_aresta'))
    for rot, fn, fonte in variantes:
        qs[f'{rot} | indicador prof 2'] = fn(fonte, 'INDICADOR', ind, 2)
        qs[f'{rot} | indicador prof 3'] = fn(fonte, 'INDICADOR', ind, 3)
        qs[f'{rot} | sistema-hub prof 2'] = fn(fonte, 'SISTEMA', hub, 2)
    qs['FTS | prefixo "receit*"'] = "SELECT tipo, id, nome FROM busca_fts WHERE busca_fts MATCH 'receit*' ORDER BY rank LIMIT 50"
    qs['FTS | "analise previsao" sem acento'] = "SELECT tipo, id, nome FROM busca_fts WHERE busca_fts MATCH 'analise previsao' ORDER BY rank LIMIT 50"
    qs['Dashboard resumo'] = 'SELECT * FROM vw_dashboard_resumo'
    return qs


def _ms(xs):
    xs = sorted(xs)
    return statistics.median(xs), xs[min(len(xs) - 1, int(len(xs) * .95))]


def medir_local(n, repeticoes=15):
    T = gerar(n)
    caminho = os.path.join(os.environ.get('TMPDIR', '.'), f'poc_d1_{n}.sqlite')
    if os.path.exists(caminho):
        os.remove(caminho)
    c = sqlite3.connect(caminho)
    c.setlimit(sqlite3.SQLITE_LIMIT_COMPOUND_SELECT, 5)  # limite do D1
    for f in sorted(glob.glob('db/migrations/*.sql')):
        c.executescript(open(f, encoding='utf-8').read())
    t0 = time.perf_counter()
    c.executescript('BEGIN;' + sql_carga(T) + 'COMMIT;')
    carga_s = time.perf_counter() - t0
    c.executescript(SQL_MATERIALIZAR)
    linhas = sum(len(v[1]) for v in T.values())
    arestas = c.execute('SELECT COUNT(*) FROM poc_aresta').fetchone()[0]
    res = {}
    for rot, sql in consultas(T).items():
        tempos, k = [], 0
        for _ in range(repeticoes):
            t = time.perf_counter(); k = len(c.execute(sql).fetchall()); tempos.append((time.perf_counter() - t) * 1000)
        res[rot] = (*_ms(tempos), k)
    c.close()
    return {'n': n, 'linhas': linhas, 'arestas': arestas, 'carga_s': carga_s,
            'mb': os.path.getsize(caminho) / 1e6, 'res': res}


def wrangler(args, cfg):
    cmd = ['npx', 'wrangler', *args, '-c', cfg]
    r = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8', shell=(os.name == 'nt'))
    if r.returncode:
        raise RuntimeError(r.stderr[-2000:] or r.stdout[-2000:])
    return r.stdout


def medir_remoto(n, banco, cfg, repeticoes=5):
    """Mede no D1 remoto já carregado; usa meta.duration (tempo de SQL no servidor D1)."""
    T = gerar(n)
    res = {}
    for rot, sql in consultas(T).items():
        tempos, k = [], 0
        for _ in range(repeticoes):
            t = time.perf_counter()
            out = wrangler(['d1', 'execute', banco, '--remote', '--json', '--command', ' '.join(sql.split())], cfg)
            total = (time.perf_counter() - t) * 1000
            j = json.loads(out[out.index('['):])[0]
            k = len(j['results'])
            tempos.append((j['meta']['duration'], total))
        res[rot] = (statistics.median(x[0] for x in tempos), max(x[0] for x in tempos),
                    statistics.median(x[1] for x in tempos), k)
    return res


def main(argv):
    if argv[:1] == ['local']:
        print('| Ativos | Linhas | Arestas | Banco (MB) | Carga (s) |')
        print('|---:|---:|---:|---:|---:|')
        todos = [medir_local(n) for n in CENARIOS]
        for r in todos:
            print(f"| {r['n']:,} | {r['linhas']:,} | {r['arestas']:,} | {r['mb']:.1f} | {r['carga_s']:.1f} |")
        print('\n| Consulta | ' + ' | '.join(f"{r['n']:,} p50/p95 (ms)" for r in todos) + ' | Resultados (50k) |')
        print('|---|' + '---:|' * (len(todos) + 1))
        for rot in todos[0]['res']:
            cel = [f"{r['res'][rot][0]:.1f} / {r['res'][rot][1]:.1f}" for r in todos]
            print(f'| {rot} | ' + ' | '.join(cel) + f" | {todos[-1]['res'][rot][2]} |")
    elif argv[:1] == ['gerar']:
        n, destino = int(argv[1]), argv[2]
        T = gerar(n)
        with open(destino, 'w', encoding='utf-8') as f:
            f.write(sql_carga(T) + SQL_MATERIALIZAR)
        print(destino, sum(len(v[1]) for v in T.values()), 'linhas')
    elif argv[:1] == ['remoto']:
        n, banco, cfg = int(argv[1]), argv[2], argv[3]
        print(f'| Consulta ({n:,} ativos, D1 remoto) | SQL p50 (ms) | SQL máx (ms) | Ida e volta via CLI p50 (ms) | Resultados |')
        print('|---|---:|---:|---:|---:|')
        for rot, (p50, mx, cli, k) in medir_remoto(n, banco, cfg).items():
            print(f'| {rot} | {p50:.1f} | {mx:.1f} | {cli:.0f} | {k} |')
    else:
        print(__doc__)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
