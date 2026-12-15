import { type JWTVerifyGetKey, SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { criarApp } from '../src/index';
import { criarD1 } from './d1-sqlite';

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
beforeEach(() => {
  db = criarD1();
});

const token = (oid: string) =>
  new SignJWT({ tid: TENANT, oid, name: oid, preferred_username: `${oid}@exemplo.com`, scp: 'acesso' })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(`https://login.microsoftonline.com/${TENANT}/v2.0`)
    .setAudience(CLIENTE)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(chave);

async function chamar(metodo: string, caminho: string, corpo?: unknown, oid = 'admin') {
  const r = await criarApp({ jwks }).request(
    `/api/v1${caminho}`,
    {
      method: metodo,
      headers: { Authorization: `Bearer ${await token(oid)}`, 'Content-Type': 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    },
    { DB: db.d1, PRODUCT_NAME: 'x', ENTRA_TENANT_ID: TENANT, ENTRA_CLIENT_ID: CLIENTE, ADMIN_INICIAL_OID: 'admin' },
  );
  const texto = await r.text();
  return { status: r.status, json: texto ? JSON.parse(texto) : null };
}
const auditorias = (tipo: string) =>
  db.sql.prepare('SELECT acao, ativo_id FROM auditoria WHERE tipo_ativo = ? ORDER BY em').all(tipo);

describe('listas controladas', () => {
  it('só ADMIN administra; qualquer autenticado lê os itens ativos', async () => {
    expect((await chamar('GET', '/admin/listas', undefined, 'comum')).status).toBe(403);
    const r = await chamar('GET', '/listas', undefined, 'comum');
    expect(r.status).toBe(200);
    expect(r.json.some((i: { lista: string }) => i.lista === 'criticidade')).toBe(true);
  });

  it('inclui item em lista existente, com código em maiúsculas e ordem no fim, e audita', async () => {
    const r = await chamar('POST', '/admin/listas/criticidade', { codigo: 'muito_baixa', rotulo: 'Muito baixa' });
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ codigo: 'MUITO_BAIXA', ordem: 5, ativo: 1 });
    expect(auditorias('CONFIG_LISTA')).toEqual([{ acao: 'INCLUSAO', ativo_id: 'criticidade:MUITO_BAIXA' }]);
  });

  it.each([
    ['lista inexistente', '/admin/listas/nova_lista', { codigo: 'X', rotulo: 'X' }, 404],
    ['código inválido', '/admin/listas/criticidade', { codigo: 'com espaço', rotulo: 'X' }, 400],
    ['sem rótulo', '/admin/listas/criticidade', { codigo: 'X' }, 400],
    ['código duplicado', '/admin/listas/criticidade', { codigo: 'ALTA', rotulo: 'X' }, 409],
    ['ordem inválida', '/admin/listas/criticidade', { codigo: 'X', rotulo: 'X', ordem: -1 }, 400],
  ])('recusa %s', async (_, caminho, corpo, status) => {
    expect((await chamar('POST', caminho, corpo)).status).toBe(status);
  });

  it('edita rótulo/ordem, inativa (sai da leitura geral) e audita antes/depois', async () => {
    const r = await chamar('PUT', '/admin/listas/criticidade/ALTA', { rotulo: 'Alta prioridade', ordem: 9, ativo: false });
    expect(r.json).toMatchObject({ codigo: 'ALTA', rotulo: 'Alta prioridade', ordem: 9, ativo: 0 });
    const geral = (await chamar('GET', '/listas')).json as { lista: string; codigo: string }[];
    expect(geral.some((i) => i.lista === 'criticidade' && i.codigo === 'ALTA')).toBe(false);
    const aud = db.sql.prepare("SELECT antes, depois FROM auditoria WHERE tipo_ativo = 'CONFIG_LISTA'").get() as { antes: string; depois: string };
    expect(JSON.parse(aud.antes).rotulo).toBe('Alta');
    expect(JSON.parse(aud.depois).ativo).toBe(0);
  });

  it('guarda a descrição do item e a entrega na leitura geral (dica nos detalhes)', async () => {
    const geral = async () => (await chamar('GET', '/listas')).json as { lista: string; codigo: string; descricao: string | null }[];
    expect((await geral()).find((i) => i.lista === 'lgpd' && i.codigo === 'PESSOAL')?.descricao).toMatch(/matrícula/);
    const r = await chamar('PUT', '/admin/listas/criticidade/BAIXA', { rotulo: 'Baixa', descricao: 'Baixo impacto' });
    expect(r.json).toMatchObject({ descricao: 'Baixo impacto' });
    expect((await geral()).find((i) => i.lista === 'criticidade' && i.codigo === 'BAIXA')?.descricao).toBe('Baixo impacto');
    const sem = await chamar('PUT', '/admin/listas/criticidade/BAIXA', { rotulo: 'Baixa' }); // sem o campo: mantém
    expect(sem.json).toMatchObject({ descricao: 'Baixo impacto' });
  });

  it('não deixa uma lista sem nenhum item ativo', async () => {
    const itens = db.sql.prepare("SELECT codigo FROM config_lista WHERE lista = 'freq_recertificacao'").all() as { codigo: string }[];
    for (const { codigo } of itens.slice(0, -1)) {
      expect((await chamar('PUT', `/admin/listas/freq_recertificacao/${codigo}`, { rotulo: codigo, ativo: false })).status).toBe(200);
    }
    const ultimo = itens[itens.length - 1].codigo;
    expect((await chamar('PUT', `/admin/listas/freq_recertificacao/${ultimo}`, { rotulo: ultimo, ativo: false })).status).toBe(409);
  });

  it('404 para item inexistente', async () => {
    expect((await chamar('PUT', '/admin/listas/criticidade/NAO_EXISTE', { rotulo: 'X' })).status).toBe(404);
  });
});

describe('parâmetros', () => {
  it('lista as chaves conhecidas com descrição e valor', async () => {
    const r = await chamar('GET', '/admin/parametros');
    expect(r.json).toEqual(
      expect.arrayContaining([expect.objectContaining({ chave: 'alertas_dias', valor: '30,15,5' })]),
    );
    expect(r.json).toHaveLength(9); // Etapa 11: + vínculo, técnico, revisão padrão, página inicial e 2 avisos
  });

  it('normaliza alertas_dias (sem repetição, do maior para o menor) e audita', async () => {
    const r = await chamar('PUT', '/admin/parametros/alertas_dias', { valor: '5, 60,15,5' });
    expect(r.json.valor).toBe('60,15,5');
    expect(db.sql.prepare("SELECT valor FROM config_parametro WHERE chave = 'alertas_dias'").get()).toEqual({ valor: '60,15,5' });
    const aud = db.sql.prepare("SELECT acao, antes, depois FROM auditoria WHERE tipo_ativo = 'CONFIG_PARAMETRO'").get() as Record<string, string>;
    expect(aud.acao).toBe('ALTERACAO');
    expect(JSON.parse(aud.antes).valor).toBe('30,15,5');
  });

  it('liga e desliga a exigência de LGPD na submissão', async () => {
    expect((await chamar('PUT', '/admin/parametros/exigir_lgpd_na_submissao', { valor: false })).json.valor).toBe('0');
    expect((await chamar('PUT', '/admin/parametros/exigir_lgpd_na_submissao', { valor: '1' })).json.valor).toBe('1');
  });

  it.each([
    ['alertas_dias', 'trinta'],
    ['alertas_dias', '0'],
    ['alertas_dias', '400'],
    ['alertas_dias', '1,2,3,4,5,6'],
    ['exigir_lgpd_na_submissao', 'sim'],
    ['produto_nome', ''],
  ])('recusa %s = %j', async (chave, valor) => {
    expect((await chamar('PUT', `/admin/parametros/${chave}`, { valor })).status).toBe(400);
  });

  it('404 para chave desconhecida e 403 para quem não é ADMIN', async () => {
    expect((await chamar('PUT', '/admin/parametros/qualquer', { valor: '1' })).status).toBe(404);
    expect((await chamar('PUT', '/admin/parametros/produto_nome', { valor: 'X' }, 'comum')).status).toBe(403);
  });
});
