import { Hono } from 'hono';
import { type JWTVerifyGetKey, SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { autenticar, exigirPerfil, temPerfil } from '../src/auth';
import { criarApp } from '../src/index';
import type { AppEnv, Usuario } from '../src/tipos';
import { criarD1 } from './d1-sqlite';

const TENANT = '11111111-1111-1111-1111-111111111111';
const CLIENTE = '22222222-2222-2222-2222-222222222222';
const ADMIN_OID = 'oid-admin';

let jwks: JWTVerifyGetKey;
let chave: CryptoKey;
let chaveIntrusa: CryptoKey;

beforeAll(async () => {
  const par = await generateKeyPair('RS256');
  chave = par.privateKey;
  jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(par.publicKey)), kid: 'k1', alg: 'RS256' }] });
  chaveIntrusa = (await generateKeyPair('RS256')).privateKey;
});

type Claims = Record<string, unknown>;
function token(claims: Claims = {}, o: { chave?: CryptoKey; tenant?: string; aud?: string } = {}) {
  const tenant = o.tenant ?? TENANT;
  return new SignJWT({ tid: tenant, oid: 'oid-ana', name: 'Ana Teste', preferred_username: 'Ana@Exemplo.com', scp: 'acesso', ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(`https://login.microsoftonline.com/${tenant}/v2.0`)
    .setAudience(o.aud ?? CLIENTE)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(o.chave ?? chave);
}

let db: ReturnType<typeof criarD1>;
const env = () => ({ DB: db.d1, PRODUCT_NAME: 'x', ENTRA_TENANT_ID: TENANT, ENTRA_CLIENT_ID: CLIENTE, ADMIN_INICIAL_OID: ADMIN_OID });
const app = () => criarApp({ jwks });
const me = async (t?: string, e: Record<string, unknown> = env()) =>
  app().request('/api/v1/me', t ? { headers: { Authorization: `Bearer ${t}` } } : {}, e);

beforeEach(() => {
  db = criarD1();
});

describe('autenticação (Entra ID)', () => {
  it('health continua público', async () => {
    expect((await app().request('/api/v1/health', {}, env())).status).toBe(200);
  });

  it('503 quando tenant/cliente não estão configurados', async () => {
    const r = await me(await token(), { DB: db.d1, PRODUCT_NAME: 'x' });
    expect(r.status).toBe(503);
  });

  it('401 sem token', async () => {
    const r = await me();
    expect(r.status).toBe(401);
    expect(r.headers.get('WWW-Authenticate')).toBe('Bearer');
  });

  it.each([
    ['assinatura de outra chave', () => token({}, { chave: chaveIntrusa })],
    ['outro tenant', () => token({}, { tenant: '99999999-9999-9999-9999-999999999999' })],
    ['outra audiência', () => token({}, { aud: 'outro-app' })],
    ['sem o escopo acesso', () => token({ scp: 'User.Read' })],
    ['token de aplicação (sem scp)', () => token({ scp: undefined })],
    ['tid diferente do emissor', () => token({ tid: '99999999-9999-9999-9999-999999999999' })],
  ])('401 com %s', async (_, gerar) => {
    expect((await me(await gerar())).status).toBe(401);
  });

  it('aceita audiência no formato api://<client-id>', async () => {
    expect((await me(await token({}, { aud: `api://${CLIENTE}` }))).status).toBe(200);
  });

  it('primeiro acesso cadastra a pessoa como CONSULTA e audita', async () => {
    const r = await me(await token());
    expect(r.status).toBe(200);
    const u = (await r.json()) as Usuario;
    expect(u).toMatchObject({ oid: 'oid-ana', nome: 'Ana Teste', email: 'ana@exemplo.com' });
    expect(u.perfis).toEqual([{ perfil: 'CONSULTA', area_id: null }]);
    const aud = db.sql.prepare("SELECT acao, tipo_ativo FROM auditoria WHERE ativo_id = ?").all(u.id);
    expect(aud).toEqual([{ acao: 'INCLUSAO', tipo_ativo: 'PESSOA' }]);
  });

  it('acessos seguintes não duplicam pessoa nem perfil', async () => {
    await me(await token());
    await me(await token());
    expect(db.sql.prepare('SELECT COUNT(*) AS n FROM pessoa').get()).toEqual({ n: 1 });
    expect(db.sql.prepare('SELECT COUNT(*) AS n FROM pessoa_perfil').get()).toEqual({ n: 1 });
  });

  it('vincula pessoa pré-cadastrada pelo e-mail', async () => {
    db.sql.exec("INSERT INTO pessoa (id, nome, email) VALUES ('p1', 'Ana (pré)', 'ana@exemplo.com')");
    db.sql.exec("INSERT INTO pessoa_perfil (pessoa_id, perfil, area_id) VALUES ('p1', 'DONO', NULL)");
    const u = (await (await me(await token())).json()) as Usuario;
    expect(u.id).toBe('p1');
    expect(u.perfis).toEqual([{ perfil: 'DONO', area_id: null }]);
    expect(db.sql.prepare("SELECT entra_oid FROM pessoa WHERE id = 'p1'").get()).toEqual({ entra_oid: 'oid-ana' });
  });

  it('403 para pessoa inativa', async () => {
    db.sql.exec("INSERT INTO pessoa (id, entra_oid, nome, ativo) VALUES ('p2', 'oid-ana', 'Ana', 0)");
    expect((await me(await token())).status).toBe(403);
  });

  it('ADMIN_INICIAL_OID recebe ADMIN uma única vez', async () => {
    await me(await token({ oid: ADMIN_OID }));
    const u = (await (await me(await token({ oid: ADMIN_OID }))).json()) as Usuario;
    expect(u.perfis.map((p) => p.perfil)).toEqual(['ADMIN', 'CONSULTA']);
  });

  it('ADMIN_INICIAL_OID não recebe ADMIN de volta depois de removido, se já existe outro ADMIN (#43)', async () => {
    await me(await token({ oid: ADMIN_OID }));
    db.sql.exec("INSERT INTO pessoa (id, entra_oid, nome) VALUES ('p9', 'oid-outro', 'Outro')");
    db.sql.exec("INSERT INTO pessoa_perfil (pessoa_id, perfil, area_id) VALUES ('p9', 'ADMIN', NULL)");
    db.sql.exec(`DELETE FROM pessoa_perfil WHERE perfil = 'ADMIN' AND pessoa_id = (SELECT id FROM pessoa WHERE entra_oid = '${ADMIN_OID}')`);
    const u = (await (await me(await token({ oid: ADMIN_OID }))).json()) as Usuario;
    expect(u.perfis.map((p) => p.perfil)).toEqual(['CONSULTA']);
    expect(db.sql.prepare("SELECT COUNT(*) n FROM auditoria WHERE tipo_ativo = 'PESSOA_PERFIL'").get()).toEqual({ n: 1 });
  });
});

describe('perfis (RBAC)', () => {
  const usuario = (perfis: Usuario['perfis']): Usuario => ({ id: 'x', oid: 'x', nome: 'x', email: null, perfis });

  it('ADMIN acessa qualquer área', () => {
    expect(temPerfil(usuario([{ perfil: 'ADMIN', area_id: null }]), ['CURADOR'], 'rh')).toBe(true);
  });
  it('perfil global vale para todas as áreas', () => {
    expect(temPerfil(usuario([{ perfil: 'CURADOR', area_id: null }]), ['CURADOR'], 'rh')).toBe(true);
  });
  it('perfil por área vale só na própria área', () => {
    const u = usuario([{ perfil: 'CURADOR', area_id: 'rh' }]);
    expect(temPerfil(u, ['CURADOR'], 'rh')).toBe(true);
    expect(temPerfil(u, ['CURADOR'], 'financeiro')).toBe(false);
    expect(temPerfil(u, ['CURADOR'])).toBe(false);
  });
  it('perfil diferente é negado', () => {
    expect(temPerfil(usuario([{ perfil: 'CONSULTA', area_id: null }]), ['DONO', 'CURADOR'])).toBe(false);
  });

  it('exigirPerfil aplica 403 na rota', async () => {
    const rota = new Hono<AppEnv>();
    rota.use('*', autenticar({ jwks }));
    rota.get('/areas/:area/curadoria', exigirPerfil(['CURADOR'], (c) => c.req.param('area')), (c) => c.text('ok'));
    db.sql.exec("INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('fin', 'Financeiro')");
    db.sql.exec("INSERT INTO pessoa (id, entra_oid, nome) VALUES ('p3', 'oid-ana', 'Ana')");
    db.sql.exec("INSERT INTO pessoa_perfil (pessoa_id, perfil, area_id) VALUES ('p3', 'CURADOR', 'rh')");
    const h = { headers: { Authorization: `Bearer ${await token()}` } };
    expect((await rota.request('/areas/rh/curadoria', h, env())).status).toBe(200);
    expect((await rota.request('/areas/fin/curadoria', h, env())).status).toBe(403);
  });
});
