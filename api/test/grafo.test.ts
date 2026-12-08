import { beforeEach, describe, expect, it } from 'vitest';
import { MAX_NOS } from '../src/grafo';
import { criarAmbiente } from './apoio';

let amb: Awaited<ReturnType<typeof criarAmbiente>>;
const sql = (s: string) => amb.db.sql.exec(s);

/** Arestas como texto ordenado, para comparar tabela materializada e view. */
const arestas = (fonte: string) =>
  (amb.db.sql.prepare(`SELECT origem_tipo, origem_id, destino_tipo, destino_id, relacao FROM ${fonte}`).all() as Record<string, string>[])
    .map((a) => `${a.origem_tipo}:${a.origem_id}>${a.destino_tipo}:${a.destino_id}:${a.relacao}`)
    .sort();
const grafo = (caminho: string) => amb.chamar('GET', `/grafo/${caminho}`, undefined, 'leitor');
const ids = (r: { json: { nos: { tipo: string; id: string }[] } }) => r.json.nos.map((n) => `${n.tipo}:${n.id}`).sort();

// Cenário fictício:
//   ind1 (RH) -COMPOSTO_POR-> d1, d2 ; ind2 (RH) -COMPOSTO_POR-> d3 ; d1 -ORIGEM-> s1 ; d3 -ORIGEM-> s1
//   todos PERTENCE_A a área rh (folha: não deve ligar ind1 a ind2)
beforeEach(async () => {
  amb = await criarAmbiente();
  sql(`INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('ti', 'TI');
       INSERT INTO indicador (id, nome, area_id) VALUES ('ind1', 'Rotatividade', 'rh'), ('ind2', 'Absenteísmo', 'rh');
       INSERT INTO dado (id, nome, area_id) VALUES ('d1', 'Admissão', 'rh'), ('d2', 'Desligamento', 'rh'), ('d3', 'Faltas', 'rh');
       INSERT INTO sistema (id, nome, area_id) VALUES ('s1', 'Folha', 'ti');
       INSERT INTO indicador_dado VALUES ('ind1', 'd1'), ('ind1', 'd2'), ('ind2', 'd3');
       INSERT INTO dado_sistema (dado_id, sistema_id, papel, fonte_oficial) VALUES ('d1', 's1', 'ORIGEM', 1), ('d3', 's1', 'ORIGEM', 1);`);
});

describe('grafo_aresta (migration 0009)', () => {
  it('fica idêntica à vw_grafo_arestas depois de inclusões, alterações e exclusões', async () => {
    expect(arestas('grafo_aresta')).toEqual(arestas('vw_grafo_arestas'));
    sql(`UPDATE dado SET area_id = 'ti' WHERE id = 'd2';
         UPDATE dado SET area_id = NULL WHERE id = 'd3';
         DELETE FROM indicador_dado WHERE indicador_id = 'ind1' AND dado_id = 'd1';
         UPDATE dado_sistema SET papel = 'CONSUMO' WHERE dado_id = 'd3';
         INSERT INTO relatorio (id, nome, sistema_id) VALUES ('r1', 'Painel', 's1');
         UPDATE relatorio SET sistema_id = NULL, area_id = 'rh' WHERE id = 'r1';
         INSERT INTO indicador_consumidor (indicador_id, area_id) VALUES ('ind2', 'ti');
         INSERT INTO pessoa (id, nome, area_id) VALUES ('p1', 'Pessoa fictícia', 'rh');
         UPDATE pessoa SET area_id = 'ti' WHERE id = 'p1';
         INSERT INTO ativo_responsavel (tipo_ativo, ativo_id, pessoa_id, papel) VALUES ('DADO', 'd1', 'p1', 'DONO'), ('DADO', 'd1', 'p1', 'CURADOR');
         DELETE FROM ativo_responsavel WHERE papel = 'CURADOR';
         INSERT INTO planilha (id, nome, area_id) VALUES ('pl1', 'Controle', 'rh');
         INSERT INTO planilha_sistema VALUES ('pl1', 's1'); INSERT INTO dado_planilha VALUES ('d1', 'pl1');
         INSERT INTO indicador_planilha VALUES ('ind1', 'pl1'); DELETE FROM dado_planilha;
         INSERT INTO indicador_relatorio VALUES ('ind1', 'r1'); INSERT INTO relatorio_dado VALUES ('r1', 'd2');
         INSERT INTO equipe (id, nome, area_id) VALUES ('eq1', 'Equipe fictícia', 'rh');
         INSERT INTO ativo_responsavel (tipo_ativo, ativo_id, equipe_id, papel) VALUES ('DADO', 'd2', 'eq1', 'ATUALIZACAO'), ('DADO', 'd1', 'eq1', 'TECNICO');
         UPDATE ativo_responsavel SET papel = 'ATUALIZACAO' WHERE equipe_id = 'eq1' AND ativo_id = 'd1';
         DELETE FROM ativo_responsavel WHERE equipe_id = 'eq1' AND ativo_id = 'd2';
         INSERT INTO indicador_consumidor (indicador_id, equipe_id) VALUES ('ind1', 'eq1');
         UPDATE indicador_consumidor SET area_id = 'rh', equipe_id = NULL WHERE indicador_id = 'ind1';`);
    const materializada = arestas('grafo_aresta');
    expect(materializada.length).toBeGreaterThan(15);
    expect(materializada).toEqual(arestas('vw_grafo_arestas'));
  });

  it('a cadeia da API (indicador → dado) também mantém a tabela', async () => {
    const ind = (await amb.chamar('POST', '/indicadores', { nome: 'Turnover', area_id: 'rh' })).json.id;
    await amb.chamar('POST', `/indicadores/${ind}/dados`, { dado_id: 'd2' });
    expect(arestas('grafo_aresta')).toEqual(arestas('vw_grafo_arestas'));
  });
});

describe('GET /grafo/{tipo}/{id} (#29)', () => {
  it('profundidade 1 (padrão): vizinhos diretos, com área como folha', async () => {
    const r = await grafo('INDICADOR/ind1');
    expect(r.status).toBe(200);
    expect(r.json.profundidade).toBe(1);
    expect(ids(r)).toEqual(['AREA:rh', 'DADO:d1', 'DADO:d2', 'INDICADOR:ind1']);
    expect(r.json.nos.find((n: { id: string }) => n.id === 'ind1')).toMatchObject({ nivel: 0, nome: 'Rotatividade' });
    expect(r.json.arestas).toEqual(
      expect.arrayContaining([expect.objectContaining({ origem_id: 'ind1', destino_id: 'd1', relacao: 'COMPOSTO_POR' })]),
    );
  });

  it('não atravessa Área: profundidade 2 chega ao sistema, mas não ao outro indicador da área', async () => {
    const r = await grafo('INDICADOR/ind1?profundidade=2');
    expect(ids(r)).toContain('SISTEMA:s1');
    expect(ids(r)).not.toContain('INDICADOR:ind2');
    // Pelo sistema (nível 2) e depois d3 (nível 3) chega-se ao ind2 na profundidade 4 — fora do limite.
    expect(ids(await grafo('INDICADOR/ind1?profundidade=3'))).toContain('DADO:d3');
  });

  it('Área como raiz expande (clique explícito)', async () => {
    const r = await grafo('AREA/rh');
    expect(ids(r)).toEqual(expect.arrayContaining(['INDICADOR:ind1', 'INDICADOR:ind2', 'DADO:d1']));
  });

  it('arestas só entre nós devolvidos, e em ambos os sentidos', async () => {
    const r = await grafo('SISTEMA/s1');
    expect(ids(r)).toEqual(['AREA:ti', 'DADO:d1', 'DADO:d3', 'SISTEMA:s1']);
    const nos = new Set(ids(r));
    for (const a of r.json.arestas) {
      expect(nos.has(`${a.origem_tipo}:${a.origem_id}`) && nos.has(`${a.destino_tipo}:${a.destino_id}`)).toBe(true);
    }
    expect(r.json.arestas).toHaveLength(3);
  });

  it('filtro de tipos limita nós e caminho (a raiz sempre volta)', async () => {
    const r = await grafo('INDICADOR/ind1?profundidade=2&tipos=DADO');
    expect(ids(r)).toEqual(['DADO:d1', 'DADO:d2', 'INDICADOR:ind1']);
  });

  it('inativos não aparecem nem servem de caminho; raiz inativa é 404', async () => {
    sql("UPDATE dado SET ativo = 0 WHERE id = 'd1'");
    const r = await grafo('INDICADOR/ind1?profundidade=2');
    expect(ids(r)).not.toContain('DADO:d1');
    expect(ids(r)).not.toContain('SISTEMA:s1');
    expect((await grafo('DADO/d1')).status).toBe(404);
  });

  it('valida tipo, profundidade e tipos; 404 para inexistente', async () => {
    expect((await grafo('XYZ/1')).status).toBe(400);
    expect((await grafo('INDICADOR/ind1?profundidade=4')).status).toBe(400);
    expect((await grafo('INDICADOR/ind1?profundidade=0')).status).toBe(400);
    expect((await grafo('INDICADOR/ind1?tipos=DADO,FOO')).status).toBe(400);
    expect((await grafo('INDICADOR/nao')).status).toBe(404);
  });

  it(`corta em ${MAX_NOS} nós, mais próximos primeiro, e avisa`, async () => {
    const valores = Array.from({ length: MAX_NOS + 20 }, (_, i) => `('x${i}', 'Dado ${String(i).padStart(4, '0')}')`).join(',');
    sql(`INSERT INTO dado (id, nome) VALUES ${valores}`);
    sql(`INSERT INTO dado_sistema (dado_id, sistema_id, papel) SELECT id, 's1', 'CONSUMO' FROM dado WHERE id LIKE 'x%'`);
    const r = await grafo('SISTEMA/s1');
    expect(r.json.truncado).toBe(true);
    expect(r.json.nos).toHaveLength(MAX_NOS);
    expect(r.json.nos[0]).toMatchObject({ tipo: 'SISTEMA', id: 's1', nivel: 0 });
  });
});
