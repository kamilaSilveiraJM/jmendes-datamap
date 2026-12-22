import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';
import { criarD1 } from './d1-sqlite';

/** Backlog de Oportunidades (#135). Dados fictícios. */
let amb: Awaited<ReturnType<typeof criarAmbiente>>;
let info: string;

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('fin', 'Financeiro')");
  amb.db.sql.exec("INSERT INTO pessoa (id, nome, cargo) VALUES ('p1', 'Maria Teste', 'Analista'), ('p2', 'Sem Cargo', NULL)");
  amb.db.sql.exec("INSERT INTO pessoa (id, nome, ativo) VALUES ('p3', 'Inativa', 0)");
  info = (await amb.chamar('POST', '/indicadores', { nome: 'Turnover', area_id: 'rh', classificacao: 'INDICADOR' })).json.id;
});

const corpo = (extra: Record<string, unknown> = {}) => ({
  titulo: 'Consolidar painel',
  descricao: 'Planilhas separadas',
  indicador_id: info,
  classificacao_iniciativa: 'AUTOMACAO',
  responsavel_id: 'p1',
  ...extra,
});

describe('oportunidades', () => {
  it('cadastra e devolve classificação e área da informação, cargo do responsável e data automática', async () => {
    const r = await amb.chamar('POST', '/oportunidades', corpo());
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect(r.json).toMatchObject({
      titulo: 'Consolidar painel',
      informacao_nome: 'Turnover',
      classificacao_informacao: 'INDICADOR',
      area_id: 'rh',
      area_nome: 'RH',
      responsavel_nome: 'Maria Teste',
      responsavel_cargo: 'Analista',
    });
    expect(r.json.registrado_em).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(amb.db.sql.prepare("SELECT acao FROM auditoria WHERE tipo_ativo = 'OPORTUNIDADE'").all()).toEqual([{ acao: 'INCLUSAO' }]);
  });

  it('ignora data, área e classificação enviadas pelo cliente', async () => {
    const r = await amb.chamar('POST', '/oportunidades', corpo({ registrado_em: '2000-01-01', area_id: 'fin', classificacao: 'CADASTRO' }));
    expect(r.json.registrado_em.startsWith('2000')).toBe(false);
    expect(r.json.area_id).toBe('rh');
    expect(r.json.classificacao_informacao).toBe('INDICADOR');
  });

  it.each([
    ['titulo', { titulo: ' ' }],
    ['descricao', { descricao: '' }],
    ['informação', { indicador_id: undefined }],
    ['iniciativa', { classificacao_iniciativa: undefined }],
    ['responsável', { responsavel_id: undefined }],
  ])('exige %s', async (_, extra) => {
    expect((await amb.chamar('POST', '/oportunidades', corpo(extra))).status).toBe(400);
  });

  it.each([
    ['informação inexistente', { indicador_id: 'nao' }],
    ['iniciativa fora da lista', { classificacao_iniciativa: 'XYZ' }],
    ['responsável inexistente', { responsavel_id: 'nao' }],
    ['responsável inativo', { responsavel_id: 'p3' }],
  ])('recusa %s', async (_, extra) => {
    expect((await amb.chamar('POST', '/oportunidades', corpo(extra))).status).toBe(400);
  });

  it('só Admin e Entrevistador (da área) gravam; os demais consultam', async () => {
    await amb.darPerfil('ent-rh', 'ENTREVISTADOR', 'rh');
    await amb.darPerfil('ent-fin', 'ENTREVISTADOR', 'fin');
    await amb.darPerfil('cur', 'CURADOR', null);
    expect((await amb.chamar('POST', '/oportunidades', corpo(), 'ent-rh')).status).toBe(201);
    expect((await amb.chamar('POST', '/oportunidades', corpo(), 'ent-fin')).status).toBe(403);
    expect((await amb.chamar('POST', '/oportunidades', corpo(), 'cur')).status).toBe(403);
    expect((await amb.chamar('GET', '/oportunidades', undefined, 'cur')).json).toHaveLength(1);
  });

  it('edita sem mudar a data de registro e audita', async () => {
    const { json: criada } = await amb.chamar('POST', '/oportunidades', corpo());
    const r = await amb.chamar('PUT', `/oportunidades/${criada.id}`, corpo({ titulo: 'Novo título', classificacao_iniciativa: 'INTEGRACAO', responsavel_id: 'p2' }));
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(r.json).toMatchObject({ titulo: 'Novo título', classificacao_iniciativa: 'INTEGRACAO', responsavel_cargo: null });
    expect(r.json.registrado_em).toBe(criada.registrado_em);
    expect(amb.db.sql.prepare("SELECT acao FROM auditoria WHERE tipo_ativo = 'OPORTUNIDADE' ORDER BY rowid").all().map((a) => a.acao)).toEqual(['INCLUSAO', 'ALTERACAO']);
    expect((await amb.chamar('PUT', '/oportunidades/nao', corpo())).status).toBe(404);
  });

  it('filtra por título, informação, área, iniciativa, responsável e período', async () => {
    await amb.chamar('POST', '/oportunidades', corpo());
    const fin = (await amb.chamar('POST', '/indicadores', { nome: 'Margem', area_id: 'fin' })).json.id;
    await amb.chamar('POST', '/oportunidades', corpo({ titulo: 'Outra', indicador_id: fin, classificacao_iniciativa: 'INTEGRACAO', responsavel_id: 'p2' }));
    const n = async (q: string) => (await amb.chamar('GET', `/oportunidades?${q}`)).json.length;
    expect(await n('')).toBe(2);
    expect(await n('titulo=outra')).toBe(1);
    expect(await n('informacao=turn')).toBe(1);
    expect(await n('area_id=fin')).toBe(1);
    expect(await n('classificacao_iniciativa=AUTOMACAO')).toBe(1);
    expect(await n('responsavel=maria')).toBe(1);
    expect(await n('de=2000-01-01&ate=2000-01-02')).toBe(0);
    expect(await n('de=2000-01-01')).toBe(2);
    expect((await amb.chamar('GET', '/oportunidades?de=ontem')).status).toBe(400);
  });

  it('lista responsáveis ativos só com nome e cargo', async () => {
    const r = await amb.chamar('GET', '/oportunidades/responsaveis');
    expect(r.json.map((p: { nome: string }) => p.nome)).not.toContain('Inativa');
    expect(Object.keys(r.json[0]).sort()).toEqual(['cargo', 'id', 'nome']);
  });

  it('migração 0031: "Não informado" na lista e na informação, vinculados', () => {
    const { sql } = criarD1();
    expect(sql.prepare("SELECT nome, classificacao, area_id, ativo, status FROM indicador WHERE id = 'nao-informado'").get()).toEqual({
      nome: 'Não informado',
      classificacao: 'NAO_INFORMADO',
      area_id: null,
      ativo: 1,
      status: 'PUBLICADO',
    });
    expect(sql.prepare("SELECT rotulo FROM config_lista WHERE lista = 'classificacao_informacao' AND codigo = 'NAO_INFORMADO'").get()).toEqual({ rotulo: 'Não informado' });
  });

  it('informação sem área ("Não informado") pode ser usada por qualquer Entrevistador, mas não por quem só consulta', async () => {
    amb.db.sql.exec("INSERT INTO indicador (id, nome, area_id, classificacao, status) VALUES ('nao-informado', 'Não informado', NULL, 'NAO_INFORMADO', 'PUBLICADO')");
    await amb.darPerfil('ent-rh', 'ENTREVISTADOR', 'rh');
    await amb.chamar('GET', '/me', undefined, 'cons');
    const r = await amb.chamar('POST', '/oportunidades', corpo({ indicador_id: 'nao-informado' }), 'ent-rh');
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect(r.json).toMatchObject({ informacao_nome: 'Não informado', classificacao_informacao: 'NAO_INFORMADO', area_id: null });
    expect((await amb.chamar('POST', '/oportunidades', corpo({ indicador_id: 'nao-informado' }), 'cons')).status).toBe(403);
  });
});
