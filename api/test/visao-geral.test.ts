import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';

let amb: Awaited<ReturnType<typeof criarAmbiente>>;

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('dp', 'Departamento Pessoal'), ('dir', 'Diretoria')");
  amb.db.sql.exec(`INSERT INTO indicador (id, nome, area_id, status) VALUES
    ('i1', 'Efetivo', 'rh', 'PUBLICADO'),
    ('i2', 'Turnover', 'rh', 'PUBLICADO'),
    ('i3', 'Horas de treinamento', 'rh', 'PUBLICADO'),
    ('i4', 'Horas extras', 'dp', 'PUBLICADO'),
    ('i5', 'Antigo', 'dp', 'PUBLICADO')`);
  amb.db.sql.exec("INSERT INTO indicador (id, nome, area_id, ativo) VALUES ('i6', 'Inativa', 'rh', 0)");
  amb.db.sql.exec("INSERT INTO indicador_consumidor (indicador_id, area_id) VALUES ('i1', 'dir'), ('i4', 'rh')");
  amb.db.sql.exec(`INSERT INTO sistema (id, nome, area_id) VALUES ('s1', 'Sistema de RH', 'rh');
    INSERT INTO planilha (id, nome, area_id) VALUES ('p1', 'Controle', 'dp');
    INSERT INTO relatorio (id, nome, area_id, ativo) VALUES ('r1', 'Painel antigo', 'rh', 0)`);
});

describe('visão geral (Etapa 6)', () => {
  it('conta informações ativas e fontes por tipo, sem agrupamento por status nem pontos de atenção', async () => {
    const r = await amb.chamar('GET', '/visao-geral', undefined, 'leitor');
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(r.json.informacoes).toEqual({ total: 5 });
    expect(r.json.fontes).toEqual([
      { tipo: 'SISTEMA', ativas: 1, inativas: 0 },
      { tipo: 'PLANILHA', ativas: 1, inativas: 0 },
      { tipo: 'RELATORIO', ativas: 0, inativas: 1 },
    ]);
    expect(r.json.areas_responsaveis).toEqual({ total: 2, nomes: ['Departamento Pessoal', 'RH'] });
    expect(r.json.grupos_consumidores).toEqual({ total: 2, nomes: ['Diretoria', 'RH'] });
    expect(r.json.atencao).toBeUndefined();
    expect(r.json.recentes).toHaveLength(5);
  });

  it('filtra por área; o filtro de status foi retirado', async () => {
    const r = await amb.chamar('GET', '/visao-geral?area_id=rh');
    expect(r.json.informacoes.total).toBe(3);
    expect(r.json.recentes).toHaveLength(3);
    expect(r.json.fontes.find((f: { tipo: string }) => f.tipo === 'PLANILHA')).toEqual({ tipo: 'PLANILHA', ativas: 0, inativas: 0 });
  });
  it('traz dados, oportunidades (com as incompletas) e informações por categoria', async () => {
    amb.db.sql.exec("UPDATE indicador SET categoria = 'REMUNERACAO' WHERE id IN ('i1', 'i2')");
    amb.db.sql.exec("UPDATE indicador SET categoria = 'BENEFICIOS' WHERE id = 'i4'");
    amb.db.sql.exec(`INSERT INTO dado (id, nome, area_id) VALUES ('d1', 'Matrícula', 'rh'), ('d2', 'Lotação', 'dp');
      INSERT INTO dado (id, nome, area_id, ativo) VALUES ('d3', 'Antigo', 'rh', 0);
      INSERT INTO pessoa (id, nome) VALUES ('p1', 'Pessoa');
      INSERT INTO oportunidade (id, titulo, descricao, indicador_id, classificacao_iniciativa, responsavel_id) VALUES ('o1', 'A', 'a', 'i1', 'AUTOMACAO', 'p1');
      INSERT INTO oportunidade (id, titulo, descricao, indicador_id, classificacao_iniciativa, responsavel_id) VALUES ('o2', 'B', 'b', 'i3', 'AUTOMACAO', 'p1');
      INSERT INTO oportunidade (id, titulo, descricao, categoria, area_id, classificacao_iniciativa, responsavel_id) VALUES ('o3', 'C', 'c', 'BENEFICIOS', 'dp', 'AUTOMACAO', 'p1')`);
    const r = await amb.chamar('GET', '/visao-geral');
    expect(r.json.dados).toEqual({ total: 2 });
    // o2 usa a informação i3 (sem categoria): incompleta.
    expect(r.json.oportunidades).toEqual({ total: 3, incompletas: 1 });
    const cat = Object.fromEntries(r.json.informacoes_por_categoria.map((c: { categoria: string | null; n: number }) => [c.categoria ?? 'nenhuma', c.n]));
    expect(cat).toEqual({ REMUNERACAO: 2, BENEFICIOS: 1, nenhuma: 2 });
    expect(r.json.recentes.find((x: { id: string }) => x.id === 'i1').categoria).toBe('REMUNERACAO');
    const rh = await amb.chamar('GET', '/visao-geral?area_id=rh');
    expect(rh.json.dados).toEqual({ total: 1 });
    expect(rh.json.oportunidades).toEqual({ total: 2, incompletas: 1 });
    const dp = await amb.chamar('GET', '/visao-geral?area_id=dp');
    expect(dp.json.oportunidades).toEqual({ total: 1, incompletas: 0 });
  });

  it('filtra as informações por categoria e por consumidor (área ou equipe)', async () => {
    amb.db.sql.exec("UPDATE indicador SET categoria = 'REMUNERACAO' WHERE id IN ('i1', 'i2')");
    amb.db.sql.exec("INSERT INTO equipe (id, nome, tipo) VALUES ('eq1', 'Comitê', 'GRUPO')");
    amb.db.sql.exec("INSERT INTO indicador_consumidor (indicador_id, equipe_id) VALUES ('i2', 'eq1')");
    expect((await amb.chamar('GET', '/visao-geral?categoria=REMUNERACAO')).json.informacoes.total).toBe(2);
    expect((await amb.chamar('GET', '/visao-geral?consumidor=AREA:dir')).json.informacoes.total).toBe(1);
    expect((await amb.chamar('GET', '/visao-geral?consumidor=EQUIPE:eq1')).json.informacoes.total).toBe(1);
    expect((await amb.chamar('GET', '/visao-geral?categoria=REMUNERACAO&consumidor=AREA:dir')).json.informacoes.total).toBe(1);
    expect((await amb.chamar('GET', '/visao-geral?categoria=BENEFICIOS')).json.informacoes.total).toBe(0);
  });
});
