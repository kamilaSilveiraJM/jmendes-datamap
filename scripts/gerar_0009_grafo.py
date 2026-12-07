"""Gera db/migrations/0009_grafo_aresta.sql (#29): tabela de arestas materializada (POC #9)
mantida por gatilhos que espelham as fontes de vw_grafo_arestas (0002). Rodar: python3 -I scripts/gerar_0009_grafo.py"""

# (tabela, (origem_tipo, origem_id, destino_tipo, destino_id, relacao), coluna anulável que cria a aresta ou None)
# Expressões usam {r} no lugar de NEW/OLD.
REL = [
    ('indicador_dado', ("'INDICADOR'", '{r}.indicador_id', "'DADO'", '{r}.dado_id', "'COMPOSTO_POR'"), None),
    ('indicador_consumidor', ("'INDICADOR'", '{r}.indicador_id', "'AREA'", '{r}.area_id', "'CONSUMIDO_POR'"), None),
    ('indicador_relatorio', ("'INDICADOR'", '{r}.indicador_id', "'RELATORIO'", '{r}.relatorio_id', "'EXIBIDO_EM'"), None),
    ('indicador_processo', ("'INDICADOR'", '{r}.indicador_id', "'PROCESSO'", '{r}.processo_id', "'APOIA'"), None),
    ('indicador_planilha', ("'INDICADOR'", '{r}.indicador_id', "'PLANILHA'", '{r}.planilha_id', "'USA_PLANILHA'"), None),
    ('dado_sistema', ("'DADO'", '{r}.dado_id', "'SISTEMA'", '{r}.sistema_id', '{r}.papel'), None),
    ('dado_planilha', ("'DADO'", '{r}.dado_id', "'PLANILHA'", '{r}.planilha_id', "'ARMAZENADO_EM'"), None),
    ('dado_integracao', ("'DADO'", '{r}.dado_id', "'INTEGRACAO'", '{r}.integracao_id', "'TRAFEGA_EM'"), None),
    ('relatorio_dado', ("'RELATORIO'", '{r}.relatorio_id', "'DADO'", '{r}.dado_id', "'CONSOME'"), None),
    ('planilha_sistema', ("'PLANILHA'", '{r}.planilha_id', "'SISTEMA'", '{r}.sistema_id', "'LIGADA_A'"), None),
    ('sistema_processo', ("'SISTEMA'", '{r}.sistema_id', "'PROCESSO'", '{r}.processo_id', "'SUPORTA'"), None),
    ('ativo_responsavel', ('{r}.tipo_ativo', '{r}.ativo_id', "'PESSOA'", '{r}.pessoa_id', '{r}.papel'), None),
    ('integracao', ("'INTEGRACAO'", '{r}.id', "'SISTEMA'", '{r}.sistema_origem_id', "'ORIGEM'"), 'sistema_origem_id'),
    ('integracao', ("'INTEGRACAO'", '{r}.id', "'SISTEMA'", '{r}.sistema_destino_id', "'DESTINO'"), 'sistema_destino_id'),
    ('relatorio', ("'RELATORIO'", '{r}.id', "'SISTEMA'", '{r}.sistema_id', "'EXECUTA_EM'"), 'sistema_id'),
    *[(t, (f"'{t.upper()}'", '{r}.id', "'AREA'", '{r}.area_id', "'PERTENCE_A'"), 'area_id')
      for t in ('indicador', 'dado', 'sistema', 'processo', 'relatorio', 'planilha')],
    ('pessoa', ("'PESSOA'", '{r}.id', "'AREA'", '{r}.area_id', "'LOTADO_EM'"), 'area_id'),
]
COLS = ('origem_tipo', 'origem_id', 'destino_tipo', 'destino_id', 'relacao')

def expr(e, r):
    return [x.format(r=r) for x in e]

L = ['-- 0009 (#29) tabela de arestas materializada para o Mapa (decisão da POC #9 / AV-24).',
     '-- Gerada por scripts/gerar_0009_grafo.py. vw_grafo_arestas continua sendo a definição;',
     '-- os gatilhos abaixo mantêm grafo_aresta igual a ela (teste de consistência em api/test/grafo.test.ts).',
     '',
     'CREATE TABLE grafo_aresta (',
     '  origem_tipo TEXT NOT NULL, origem_id TEXT NOT NULL,',
     '  destino_tipo TEXT NOT NULL, destino_id TEXT NOT NULL,',
     '  relacao TEXT NOT NULL',
     ');',
     'CREATE INDEX ix_grafo_aresta_origem ON grafo_aresta(origem_tipo, origem_id);',
     'CREATE INDEX ix_grafo_aresta_destino ON grafo_aresta(destino_tipo, destino_id);',
     'INSERT INTO grafo_aresta SELECT origem_tipo, origem_id, destino_tipo, destino_id, relacao FROM vw_grafo_arestas;',
     '']
vistos = {}
for tab, e, col in REL:
    n = vistos[tab] = vistos.get(tab, 0) + 1
    nome = f'tg_ga_{tab}_{n}'
    novo, velho = expr(e, 'NEW'), expr(e, 'OLD')
    ins = f"INSERT INTO grafo_aresta ({', '.join(COLS)}) SELECT {', '.join(novo)}" + (f' WHERE NEW.{col} IS NOT NULL' if col else '') + ';'
    rm = 'DELETE FROM grafo_aresta WHERE ' + ' AND '.join(f'{c} = {v}' for c, v in zip(COLS, velho)) + ';'
    # UPDATE: só nas colunas que formam a aresta (em tabelas de relação, qualquer coluna).
    quando = f' OF {col}' if col else ''
    L += [f'CREATE TRIGGER {nome}_ai AFTER INSERT ON {tab} BEGIN {ins} END;',
          f'CREATE TRIGGER {nome}_au AFTER UPDATE{quando} ON {tab} BEGIN {rm} {ins} END;',
          f'CREATE TRIGGER {nome}_ad AFTER DELETE ON {tab} BEGIN {rm} END;', '']
open('db/migrations/0009_grafo_aresta.sql', 'w', encoding='utf-8', newline='\n').write('\n'.join(L))
print(len(REL), 'fontes,', len(REL) * 3, 'gatilhos')
