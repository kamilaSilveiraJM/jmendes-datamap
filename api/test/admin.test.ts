import { type JWTVerifyGetKey, SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { criarApp } from '../src/index';
import { criarD1 } from './d1-sqlite';

// Dados fictícios: nenhum nome ou e-mail real.
const TENANT = '11111111-1111-1111-1111-111111111111';
const CLIENTE = '22222222-2222-2222-2222-222222222222';
let jwks: JWTVerifyGetKey;
let chave: CryptoKey;
let db: ReturnType<typeof criarD1>;

beforeAll(async () => {
  const par = await generateKeyPair('RS256');
  chave = par.privateKey;
  jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(par.publicKey)), kid: 'k1', alg: 'RS256' }] });
});

const token = (oid: string) =>
  new SignJWT({ tid: TENANT, oid, name: `Pessoa ${oid}`, preferred_username: `${oid}@exemplo.com`, scp: 'acesso' })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(`https://login.microsoftonline.com/${TENANT}/v2.0`)
    .setAudience(CLIENTE)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(chave);

const env = () => ({ DB: db.d1, PRODUCT_NAME: 'x', ENTRA_TENANT_ID: TENANT, ENTRA_CLIENT_ID: CLIENTE, ADMIN_INICIAL_OID: 'admin' });

async function chamar(metodo: string, caminho: string, corpo?: unknown, oid = 'admin') {
  const r = await criarApp({ jwks }).request(
    `/api/v1/admin${caminho}`,
    {
      method: metodo,
      headers: { Authorization: `Bearer ${await token(oid)}`, 'Content-Type': 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    },
    env(),
  );
  const texto = await r.text();
  return { status: r.status, json: texto ? JSON.parse(texto) : null };
}

const auditorias = (tipo: string) =>
  db.sql.prepare('SELECT acao FROM auditoria WHERE tipo_ativo = ? ORDER BY em').all(tipo).map((a) => a.acao);

beforeEach(() => {
  db = criarD1();
});

describe('administração: acesso', () => {
  it('quem não é ADMIN recebe 403', async () => {
    expect((await chamar('GET', '/areas', undefined, 'comum')).status).toBe(403);
  });
  it('ADMIN acessa', async () => {
    expect((await chamar('GET', '/areas')).status).toBe(200);
  });
});

describe('administração: áreas e gerências', () => {
  it('cria gerência e área ligada a ela, com auditoria', async () => {
    const g = await chamar('POST', '/areas', { nome: 'Gerência X', tipo: 'GERENCIA' });
    expect(g.status).toBe(201);
    const a = await chamar('POST', '/areas', { nome: 'Área Y', sigla: 'AY', tipo: 'AREA', parent_id: g.json.id });
    expect(a.status).toBe(201);
    expect(a.json).toMatchObject({ parent_id: g.json.id, ativo: 1 });
    expect(auditorias('AREA')).toEqual(['INCLUSAO', 'INCLUSAO']);
    expect((await chamar('GET', '/areas')).json).toHaveLength(2);
  });

  it.each([
    ['sem nome', { tipo: 'AREA' }, 400],
    ['tipo inválido', { nome: 'Z', tipo: 'DIRETORIA' }, 400],
    ['gerência com pai', { nome: 'Z', tipo: 'GERENCIA', parent_id: 'qualquer' }, 400],
    ['pai inexistente', { nome: 'Z', tipo: 'AREA', parent_id: 'nao-existe' }, 400],
  ])('recusa %s', async (_, corpo, status) => {
    expect((await chamar('POST', '/areas', corpo)).status).toBe(status);
  });

  it('área não pode ser pai de outra área', async () => {
    const a = await chamar('POST', '/areas', { nome: 'Área 1', tipo: 'AREA' });
    expect((await chamar('POST', '/areas', { nome: 'Área 2', tipo: 'AREA', parent_id: a.json.id })).status).toBe(400);
  });

  it('nome duplicado (sem diferenciar maiúsculas) dá 409', async () => {
    await chamar('POST', '/areas', { nome: 'Finanças', tipo: 'AREA' });
    expect((await chamar('POST', '/areas', { nome: 'FINANÇAS', tipo: 'AREA' })).status).toBe(409);
  });

  it('altera, inativa e audita antes/depois', async () => {
    const a = await chamar('POST', '/areas', { nome: 'Área 1', tipo: 'AREA' });
    const r = await chamar('PUT', `/areas/${a.json.id}`, { nome: 'Área Um', tipo: 'AREA', ativo: false });
    expect(r.json).toMatchObject({ nome: 'Área Um', ativo: 0 });
    const aud = db.sql.prepare("SELECT antes, depois FROM auditoria WHERE acao = 'ALTERACAO'").get() as { antes: string; depois: string };
    expect(JSON.parse(aud.antes).nome).toBe('Área 1');
    expect(JSON.parse(aud.depois).nome).toBe('Área Um');
  });

  it('não inativa gerência com áreas ativas nem a transforma em área', async () => {
    const g = await chamar('POST', '/areas', { nome: 'G', tipo: 'GERENCIA' });
    await chamar('POST', '/areas', { nome: 'A', tipo: 'AREA', parent_id: g.json.id });
    expect((await chamar('PUT', `/areas/${g.json.id}`, { nome: 'G', tipo: 'GERENCIA', ativo: false })).status).toBe(409);
    expect((await chamar('PUT', `/areas/${g.json.id}`, { nome: 'G', tipo: 'AREA' })).status).toBe(409);
  });

  it('404 para área inexistente', async () => {
    expect((await chamar('PUT', '/areas/nao-existe', { nome: 'X', tipo: 'AREA' })).status).toBe(404);
  });
});

describe('administração: pessoas', () => {
  it('cadastra responsável (nome, área e cargo) sem e-mail nem perfil de acesso', async () => {
    const area = (await chamar('POST', '/areas', { nome: 'Pessoas e Cultura', tipo: 'AREA' })).json as { id: string };
    expect((await chamar('POST', '/responsaveis', { nome: 'Responsável Um', cargo: 'Analista', area_id: area.id })).status).toBe(201);
    const lista = (await chamar('GET', '/pessoas')).json as { nome: string; email: string | null; perfis: unknown[]; cargo: string }[];
    expect(lista.find((x) => x.nome === 'Responsável Um')).toMatchObject({ email: null, perfis: [], cargo: 'Analista' });
    for (const faltando of ['nome', 'cargo', 'area_id']) {
      const corpo: Record<string, string> = { nome: 'Outro', cargo: 'Analista', area_id: area.id };
      delete corpo[faltando];
      expect((await chamar('POST', '/responsaveis', corpo)).status).toBe(400);
    }
  });

  it('pré-cadastra pelo e-mail como CONSULTA e vincula no primeiro login', async () => {
    const p = await chamar('POST', '/pessoas', { nome: 'Pessoa Nova', email: 'Nova@Exemplo.com' });
    expect(p.status).toBe(201);
    expect(p.json).toMatchObject({ email: 'nova@exemplo.com', acessou: false, perfis: [{ perfil: 'CONSULTA', area_id: null }] });
    await chamar('GET', '/areas', undefined, 'nova'); // primeiro login (403, mas vincula o oid)
    const lista = (await chamar('GET', '/pessoas')).json as { email: string; acessou: boolean }[];
    expect(lista.find((x) => x.email === 'nova@exemplo.com')?.acessou).toBe(true);
    expect(auditorias('PESSOA')).toContain('INCLUSAO');
  });

  it.each([
    ['e-mail inválido', { nome: 'X', email: 'sem-arroba' }, 400],
    ['sem e-mail', { nome: 'X' }, 400],
    ['área inexistente', { nome: 'X', email: 'x@exemplo.com', area_id: 'nao-existe' }, 400],
  ])('recusa %s', async (_, corpo, status) => {
    expect((await chamar('POST', '/pessoas', corpo)).status).toBe(status);
  });

  it('e-mail duplicado dá 409', async () => {
    await chamar('POST', '/pessoas', { nome: 'X', email: 'x@exemplo.com' });
    expect((await chamar('POST', '/pessoas', { nome: 'Y', email: 'X@exemplo.com' })).status).toBe(409);
  });

  it('inativa outra pessoa, mas não a si mesmo', async () => {
    const p = await chamar('POST', '/pessoas', { nome: 'X', email: 'x@exemplo.com' });
    expect((await chamar('PUT', `/pessoas/${p.json.id}`, { nome: 'X', ativo: false })).json.ativo).toBe(0);
    const eu = (await chamar('GET', '/pessoas')).json.find((x: { email: string }) => x.email === 'admin@exemplo.com');
    expect((await chamar('PUT', `/pessoas/${eu.id}`, { nome: 'Eu', ativo: false })).status).toBe(409);
  });
});

describe('administração: perfis', () => {
  async function preparar() {
    const area = (await chamar('POST', '/areas', { nome: 'RH', tipo: 'AREA' })).json;
    const pessoa = (await chamar('POST', '/pessoas', { nome: 'X', email: 'x@exemplo.com' })).json;
    return { area, pessoa };
  }

  it('atribui perfil por área e global, sem duplicar', async () => {
    const { area, pessoa } = await preparar();
    expect((await chamar('POST', `/pessoas/${pessoa.id}/perfis`, { perfil: 'CURADOR', area_id: area.id })).status).toBe(201);
    expect((await chamar('POST', `/pessoas/${pessoa.id}/perfis`, { perfil: 'CURADOR', area_id: area.id })).status).toBe(409);
    expect((await chamar('POST', `/pessoas/${pessoa.id}/perfis`, { perfil: 'CONSULTA' })).status).toBe(409);
    expect((await chamar('POST', `/pessoas/${pessoa.id}/perfis`, { perfil: 'DONO' })).status).toBe(201);
    // A 1ª inclusão é a concessão inicial do ADMIN (bootstrap auditado, #43).
    expect(auditorias('PESSOA_PERFIL')).toEqual(['INCLUSAO', 'INCLUSAO', 'INCLUSAO']);
  });

  it('o banco recusa perfil global duplicado (índice da migration 0005)', async () => {
    const { pessoa } = await preparar();
    expect(() => db.sql.exec(`INSERT INTO pessoa_perfil (pessoa_id, perfil, area_id) VALUES ('${pessoa.id}', 'CONSULTA', NULL)`)).toThrow();
  });

  it.each([
    ['perfil inexistente', { perfil: 'CHEFE' }],
    ['ADMIN por área', { perfil: 'ADMIN', area_id: 'rh' }],
  ])('recusa %s', async (_, corpo) => {
    const { pessoa } = await preparar();
    expect((await chamar('POST', `/pessoas/${pessoa.id}/perfis`, corpo)).status).toBe(400);
  });

  it('remove perfil com auditoria', async () => {
    const { area, pessoa } = await preparar();
    await chamar('POST', `/pessoas/${pessoa.id}/perfis`, { perfil: 'CURADOR', area_id: area.id });
    expect((await chamar('DELETE', `/pessoas/${pessoa.id}/perfis?perfil=CURADOR&area_id=${area.id}`)).status).toBe(204);
    expect((await chamar('DELETE', `/pessoas/${pessoa.id}/perfis?perfil=CURADOR&area_id=${area.id}`)).status).toBe(404);
    expect(auditorias('PESSOA_PERFIL')).toEqual(['INCLUSAO', 'INCLUSAO', 'EXCLUSAO']);
  });

  it('ADMIN não remove o próprio ADMIN', async () => {
    const eu = (await chamar('GET', '/pessoas')).json.find((x: { email: string }) => x.email === 'admin@exemplo.com');
    expect((await chamar('DELETE', `/pessoas/${eu.id}/perfis?perfil=ADMIN`)).status).toBe(409);
  });
});
