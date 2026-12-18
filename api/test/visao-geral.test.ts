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
});
