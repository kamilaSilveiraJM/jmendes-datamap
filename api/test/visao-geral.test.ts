import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';

let amb: Awaited<ReturnType<typeof criarAmbiente>>;

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('dp', 'Departamento Pessoal'), ('dir', 'Diretoria')");
  amb.db.sql.exec(`INSERT INTO indicador (id, nome, area_id, status) VALUES
    ('i1', 'Efetivo', 'rh', 'PUBLICADO'),
    ('i2', 'Turnover', 'rh', 'EM_REVISAO'),
    ('i3', 'Horas de treinamento', 'rh', 'RASCUNHO'),
    ('i4', 'Horas extras', 'dp', 'SUBMETIDO'),
    ('i5', 'Antigo', 'dp', 'DEVOLVIDO')`);
  amb.db.sql.exec("INSERT INTO indicador (id, nome, area_id, ativo) VALUES ('i6', 'Inativa', 'rh', 0)");
  amb.db.sql.exec("INSERT INTO indicador_consumidor (indicador_id, area_id) VALUES ('i1', 'dir'), ('i4', 'rh')");
  amb.db.sql.exec(`INSERT INTO sistema (id, nome, area_id) VALUES ('s1', 'Sistema de RH', 'rh');
    INSERT INTO planilha (id, nome, area_id) VALUES ('p1', 'Controle', 'dp');
    INSERT INTO relatorio (id, nome, area_id, ativo) VALUES ('r1', 'Painel antigo', 'rh', 0)`);
});

describe('visão geral (Etapa 6)', () => {
  it('agrupa os status como na tela e conta fontes por tipo', async () => {
    const r = await amb.chamar('GET', '/visao-geral', undefined, 'leitor');
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(r.json.informacoes).toEqual({ total: 5, por_status: { RASCUNHO: 1, EM_VALIDACAO: 2, DEVOLVIDO: 1, VALIDADA: 1 } });
    expect(r.json.fontes).toEqual([
      { tipo: 'SISTEMA', ativas: 1, inativas: 0 },
      { tipo: 'PLANILHA', ativas: 1, inativas: 0 },
      { tipo: 'RELATORIO', ativas: 0, inativas: 1 },
    ]);
    expect(r.json.areas_responsaveis).toEqual({ total: 2, nomes: ['Departamento Pessoal', 'RH'] });
    expect(r.json.grupos_consumidores).toEqual({ total: 2, nomes: ['Diretoria', 'RH'] });
    expect(r.json.atencao.em_validacao.total).toBe(2);
    expect(r.json.atencao.rascunho.nomes).toEqual(['Horas de treinamento']);
    expect(r.json.atencao.fontes_inativas).toEqual({ total: 1, nomes: ['Painel antigo'] });
    expect(r.json.recentes).toHaveLength(5);
  });

  it('filtra por área e por status agrupado', async () => {
    const r = await amb.chamar('GET', '/visao-geral?area_id=rh&status=EM_VALIDACAO');
    expect(r.json.informacoes.total).toBe(1);
    expect(r.json.recentes.map((x: { nome: string }) => x.nome)).toEqual(['Turnover']);
    expect(r.json.fontes.find((f: { tipo: string }) => f.tipo === 'PLANILHA')).toEqual({ tipo: 'PLANILHA', ativas: 0, inativas: 0 });
    expect((await amb.chamar('GET', '/visao-geral?status=PUBLICADO')).status).toBe(400);
  });
});
