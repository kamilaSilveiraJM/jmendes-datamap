import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';

let amb: Awaited<ReturnType<typeof criarAmbiente>>;
let dadoId: string;

/** id interno da pessoa criada no primeiro acesso de `oid`. */
const pid = (oid: string) => (amb.db.sql.prepare('SELECT id FROM pessoa WHERE entra_oid = ?').get(oid) as { id: string }).id;
const vinculo = (oid: string, papel: string, extra: Record<string, unknown> = {}) => ({
  tipo_ativo: 'DADO',
  ativo_id: dadoId,
  pessoa_id: pid(oid),
  papel,
  ...extra,
});
const atribuir = (corpo: Record<string, unknown>, quem?: string) => amb.chamar('POST', '/responsaveis', corpo, quem);

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('fin', 'Financeiro')");
  dadoId = (await amb.chamar('POST', '/dados', { nome: 'Data de admissão', area_id: 'rh' })).json.id;
  await amb.darPerfil('dono-rh', 'DONO', 'rh');
  await amb.darPerfil('dono-fin', 'DONO', 'fin');
  await amb.darPerfil('dono-global', 'DONO', null);
  await amb.darPerfil('cur-rh', 'CURADOR', 'rh');
  await amb.chamar('GET', '/me', undefined, 'tecnico');
});

describe('responsáveis: atribuição (#25)', () => {
  it('atribui Dono, Curador e Técnico com auditoria', async () => {
    expect((await atribuir(vinculo('dono-rh', 'DONO'))).status).toBe(201);
    expect((await atribuir(vinculo('cur-rh', 'CURADOR'))).status).toBe(201);
    const r = await atribuir(vinculo('tecnico', 'TECNICO'));
    expect(r.status).toBe(201);
    expect(r.json.map((x: { papel: string }) => x.papel)).toEqual(['DONO', 'CURADOR', 'TECNICO']);
    expect(r.json[0]).not.toHaveProperty('email');
    const acoes = amb.db.sql.prepare("SELECT acao FROM auditoria WHERE tipo_ativo = 'DADO' AND acao = 'INCLUSAO'").all();
    expect(acoes).toHaveLength(4); // cadastro do dado + 3 atribuições
  });

  it('a pendência de Dono e Curador some depois da atribuição', async () => {
    await atribuir(vinculo('dono-rh', 'DONO'));
    await atribuir(vinculo('cur-rh', 'CURADOR'));
    const { pendencias } = (await amb.chamar('GET', `/dados/${dadoId}/pendencias`)).json;
    expect(pendencias).not.toContain('dono');
    expect(pendencias).not.toContain('curador');
  });

  it.each([
    ['sem perfil de Dono', 'tecnico', 'DONO'],
    ['de outra área', 'dono-fin', 'DONO'],
    ['sem perfil de Curador', 'dono-rh', 'CURADOR'],
  ])('no dado, aceita Dono ou Curador %s (qualquer pessoa ativa)', async (_, oid, papel) => {
    expect((await atribuir(vinculo(oid, papel))).status).toBe(201);
  });

  it('nos demais ativos, Dono e Curador continuam exigindo o perfil na área', async () => {
    amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('ti', 'TI')");
    const sistema = (await amb.chamar('POST', '/sistemas', { nome: 'ERP', area_id: 'rh' })).json.id;
    const r = await atribuir({ tipo_ativo: 'SISTEMA', ativo_id: sistema, pessoa_id: pid('tecnico'), papel: 'DONO' });
    expect(r.status).toBe(400);
    expect(r.json.erro).toBe('pessoa_inelegivel');
  });

  it('aceita Dono com perfil global', async () => {
    expect((await atribuir(vinculo('dono-global', 'DONO'))).status).toBe(201);
  });

  it('recusa pessoa inativa, papel inválido, tipo inválido e ativo inexistente', async () => {
    amb.db.sql.exec("UPDATE pessoa SET ativo = 0 WHERE entra_oid = 'tecnico'");
    expect((await atribuir(vinculo('tecnico', 'TECNICO'))).status).toBe(400);
    expect((await atribuir(vinculo('cur-rh', 'RESPONSAVEL'))).status).toBe(400);
    expect((await atribuir(vinculo('cur-rh', 'CURADOR', { tipo_ativo: 'AREA' }))).status).toBe(400);
    expect((await atribuir(vinculo('cur-rh', 'CURADOR', { ativo_id: 'nao' }))).status).toBe(404);
  });

  it('um único Dono: troca só com substituir, auditada como alteração', async () => {
    await atribuir(vinculo('dono-rh', 'DONO'));
    const r = await atribuir(vinculo('dono-global', 'DONO'));
    expect(r.status).toBe(409);
    expect(r.json.erro).toBe('ativo_ja_tem_dono');
    const t = await atribuir(vinculo('dono-global', 'DONO', { substituir: true }));
    expect(t.status).toBe(201);
    expect(t.json.filter((x: { papel: string }) => x.papel === 'DONO')).toEqual([expect.objectContaining({ pessoa_id: pid('dono-global') })]);
    expect(amb.db.sql.prepare("SELECT acao FROM auditoria WHERE acao = 'ALTERACAO' AND tipo_ativo = 'DADO'").all()).toHaveLength(1);
  });

  it('o banco também impede dois Donos (índice 0007)', () => {
    const ins = `INSERT INTO ativo_responsavel (tipo_ativo, ativo_id, pessoa_id, papel) VALUES ('DADO', '${dadoId}', ?, 'DONO')`;
    amb.db.sql.prepare(ins).run(pid('dono-rh'));
    expect(() => amb.db.sql.prepare(ins).run(pid('dono-global'))).toThrow();
  });

  it('vários Curadores e Técnicos; repetição exata é recusada', async () => {
    await amb.darPerfil('cur-global', 'CURADOR', null);
    expect((await atribuir(vinculo('cur-rh', 'CURADOR'))).status).toBe(201);
    expect((await atribuir(vinculo('cur-global', 'CURADOR'))).status).toBe(201);
    expect((await atribuir(vinculo('cur-rh', 'CURADOR'))).status).toBe(409);
  });

  it('permite trocar com o ativo em fluxo; recusa atribuir em ativo inativo', async () => {
    amb.db.sql.exec(`UPDATE dado SET status = 'PUBLICADO' WHERE id = '${dadoId}'`);
    expect((await atribuir(vinculo('dono-rh', 'DONO'))).status).toBe(201);
    amb.db.sql.exec(`UPDATE dado SET ativo = 0 WHERE id = '${dadoId}'`);
    expect((await atribuir(vinculo('cur-rh', 'CURADOR'))).status).toBe(409);
  });

  it('remove com auditoria', async () => {
    await atribuir(vinculo('cur-rh', 'CURADOR'));
    const r = await amb.chamar('DELETE', '/responsaveis', vinculo('cur-rh', 'CURADOR'));
    expect(r.status).toBe(200);
    expect(r.json).toEqual([]);
    expect(amb.db.sql.prepare("SELECT acao FROM auditoria WHERE acao = 'EXCLUSAO'").all()).toHaveLength(1);
    expect((await amb.chamar('DELETE', '/responsaveis', vinculo('cur-rh', 'CURADOR'))).status).toBe(404);
  });
});

describe('responsáveis: permissões', () => {
  it('Curador da área atribui; de outra área e Consulta não', async () => {
    await amb.darPerfil('cur-fin', 'CURADOR', 'fin');
    expect((await atribuir(vinculo('dono-rh', 'DONO'), 'cur-rh')).status).toBe(201);
    expect((await atribuir(vinculo('tecnico', 'TECNICO'), 'cur-fin')).status).toBe(403);
    expect((await atribuir(vinculo('tecnico', 'TECNICO'), 'leitor')).status).toBe(403);
    expect((await amb.chamar('DELETE', '/responsaveis', vinculo('dono-rh', 'DONO'), 'leitor')).status).toBe(403);
  });

  it('qualquer autenticado consulta os responsáveis', async () => {
    await atribuir(vinculo('dono-rh', 'DONO'));
    const r = await amb.chamar('GET', `/responsaveis?tipo_ativo=DADO&ativo_id=${dadoId}`, undefined, 'leitor');
    expect(r.status).toBe(200);
    expect(r.json).toHaveLength(1);
  });
});

describe('responsáveis: candidatos, visão por pessoa e ativos sem Dono', () => {
  it('candidatos do dado sem cadastro (formulário Novo dado): todas as pessoas ativas', async () => {
    const r = await amb.chamar('GET', '/responsaveis/candidatos?tipo_ativo=DADO&papel=DONO', undefined, 'cur-rh');
    expect(r.status).toBe(200);
    expect(r.json.length).toBeGreaterThanOrEqual(6);
  });

  it('candidatos a Dono do dado: qualquer pessoa ativa, sem e-mail', async () => {
    const dono = await amb.chamar('GET', `/responsaveis/candidatos?tipo_ativo=DADO&ativo_id=${dadoId}&papel=DONO`, undefined, 'cur-rh');
    expect(dono.json.map((p: { id: string }) => p.id)).toEqual(expect.arrayContaining([pid('dono-rh'), pid('dono-global'), pid('dono-fin'), pid('tecnico')]));
    expect(dono.json[0]).not.toHaveProperty('email');
    const tec = await amb.chamar('GET', `/responsaveis/candidatos?tipo_ativo=DADO&ativo_id=${dadoId}&papel=TECNICO`);
    expect(tec.json.length).toBeGreaterThanOrEqual(6);
  });

  it('visão por pessoa lista ativos e papéis', async () => {
    await atribuir(vinculo('dono-rh', 'DONO'));
    await atribuir(vinculo('dono-rh', 'TECNICO'));
    // A informação não tem responsáveis: só o dado (14/12/2026).
    const ind = (await amb.chamar('POST', '/indicadores', { nome: 'Turnover', area_id: 'rh' })).json.id;
    const neg = await amb.chamar('POST', '/responsaveis', { tipo_ativo: 'INDICADOR', ativo_id: ind, pessoa_id: pid('dono-rh'), papel: 'DONO' });
    expect(neg.json.erro).toBe('informacao_sem_responsaveis');
    const r = await amb.chamar('GET', `/responsaveis/pessoa/${pid('dono-rh')}`, undefined, 'leitor');
    expect(r.json).toEqual([
      expect.objectContaining({ tipo_ativo: 'DADO', nome: 'Data de admissão', area_nome: 'RH', papel: 'DONO' }),
      expect.objectContaining({ tipo_ativo: 'DADO', nome: 'Data de admissão', papel: 'TECNICO' }),
    ]);
    const pessoas = (await amb.chamar('GET', '/responsaveis/pessoas')).json;
    expect(pessoas).toEqual([expect.objectContaining({ id: pid('dono-rh'), total: 2 })]);
  });

  it('lista ativos sem Dono, com filtros', async () => {
    await amb.chamar('POST', '/indicadores', { nome: 'Turnover', area_id: 'rh' });
    let r = await amb.chamar('GET', '/responsaveis/sem-dono', undefined, 'leitor');
    expect(r.json).toEqual([expect.objectContaining({ tipo_ativo: 'DADO', ativo_id: dadoId, area_nome: 'RH' })]);
    await atribuir(vinculo('dono-rh', 'DONO'));
    r = await amb.chamar('GET', '/responsaveis/sem-dono');
    expect(r.json).toEqual([]);
    expect((await amb.chamar('GET', '/responsaveis/sem-dono?tipo_ativo=DADO')).json).toEqual([]);
    expect((await amb.chamar('GET', '/responsaveis/sem-dono?area_id=fin')).json).toEqual([]);
    expect((await amb.chamar('GET', '/responsaveis/sem-dono?tipo_ativo=XYZ')).status).toBe(400);
  });
});
