import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';

let amb: Awaited<ReturnType<typeof criarAmbiente>>;

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec(`INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('dir', 'Diretoria');
    INSERT INTO pessoa (id, nome, email) VALUES ('p1', 'Pessoa Um', 'p1@exemplo.com');
    INSERT INTO equipe (id, nome, tipo) VALUES ('eq1', 'Equipe de dados', 'EQUIPE'), ('g1', 'Comitê', 'GRUPO');
    INSERT INTO indicador (id, nome, area_id, status) VALUES ('i1', 'Efetivo', 'rh', 'PUBLICADO');
    INSERT INTO indicador (id, nome, area_id, ativo) VALUES ('i9', 'Antiga', 'rh', 0);
    INSERT INTO dado (id, nome, area_id, lgpd) VALUES ('d1', 'Matrícula', 'rh', 'PESSOAL'), ('d2', 'Lotação', 'rh', NULL);
    INSERT INTO dado (id, nome, area_id, ativo) VALUES ('d3', 'Antigo', 'rh', 0);
    INSERT INTO sistema (id, nome, area_id) VALUES ('s1', 'Folha', 'rh');
    INSERT INTO sistema (id, nome, area_id, ativo) VALUES ('s2', 'Legado', 'rh', 0);
    INSERT INTO sistema_modulo (id, sistema_id, nome) VALUES ('m1', 's1', 'Cadastro');
    INSERT INTO planilha (id, nome, area_id) VALUES ('pl1', 'Controle', 'rh');
    INSERT INTO relatorio (id, nome, area_id) VALUES ('r1', 'Painel RH', 'rh');
    INSERT INTO indicador_dado (indicador_id, dado_id) VALUES ('i1', 'd1'), ('i1', 'd2'), ('i1', 'd3');
    INSERT INTO dado_sistema (dado_id, sistema_id, papel, fonte_oficial, modulo_id, responsavel_atualizacao_equipe_id) VALUES ('d1', 's1', 'ORIGEM', 1, 'm1', 'eq1');
    INSERT INTO dado_sistema (dado_id, sistema_id, papel) VALUES ('d1', 's2', 'ORIGEM');
    INSERT INTO dado_planilha (dado_id, planilha_id) VALUES ('d2', 'pl1');
    INSERT INTO indicador_relatorio (indicador_id, relatorio_id) VALUES ('i1', 'r1');
    INSERT INTO ativo_responsavel (tipo_ativo, ativo_id, pessoa_id, papel) VALUES ('INDICADOR', 'i1', 'p1', 'DONO'), ('DADO', 'd1', 'p1', 'ATUALIZACAO');
    INSERT INTO indicador_consumidor (indicador_id, area_id, finalidade, forma_consumo) VALUES ('i1', 'dir', 'Decisão de quadro', 'DASHBOARD');
    INSERT INTO indicador_consumidor (indicador_id, equipe_id) VALUES ('i1', 'g1')`);
});

describe('mapa de informações (Etapa 10)', () => {
  it('grafo: traz só ativos, com os vínculos para montar o mapa mental, sem e-mail', async () => {
    const r = await amb.chamar('GET', '/mapa/grafo', undefined, 'leitor');
    expect(r.status).toBe(200);
    expect(r.json.informacoes.map((i: { id: string }) => i.id)).toEqual(['i1']);
    expect(r.json.dados.map((d: { id: string }) => d.id)).toEqual(['d2', 'd1']);
    expect(r.json.dados.find((d: { id: string }) => d.id === 'd1').atualizacao).toEqual(['Pessoa Um']);
    expect(r.json.fontes.map((f: { id: string }) => f.id).sort()).toEqual(['pl1', 'r1', 's1']);
    // Área e categoria (filtros do mapa).
    expect(r.json.informacoes[0]).toMatchObject({ area_id: 'rh', categoria: null });
    expect(r.json.dados.every((d: { area_id: string }) => d.area_id === 'rh')).toBe(true);
    expect(r.json.fontes.every((f: { area_id: string }) => f.area_id === 'rh')).toBe(true);
    expect(r.json.info_dado).toEqual(expect.arrayContaining([{ info_id: 'i1', dado_id: 'd1' }, { info_id: 'i1', dado_id: 'd2' }]));
    expect(r.json.info_dado).toHaveLength(2);
    expect(r.json.dado_fonte.map((f: { id: string }) => f.id).sort()).toEqual(['pl1', 's1']);
    expect(r.json.info_fonte).toEqual([{ info_id: 'i1', tipo: 'RELATORIO', id: 'r1' }]);
    expect(r.json.responsaveis).toEqual([{ info_id: 'i1', papel: 'DONO', tipo: 'PESSOA', id: 'p1', nome: 'Pessoa Um' }]);
    expect(r.json.consumidores).toHaveLength(2);
    expect(JSON.stringify(r.json)).not.toContain('@');
  });
});
