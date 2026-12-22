// Apoio aos testes de rota: tokens assinados localmente e D1 em memória. Dados fictícios.
import { type JWTVerifyGetKey, SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { criarApp } from '../src/index';
import { criarD1 } from './d1-sqlite';

const TENANT = '11111111-1111-1111-1111-111111111111';
const CLIENTE = '22222222-2222-2222-2222-222222222222';
export const ADMIN = 'admin';

export async function criarAmbiente() {
  const par = await generateKeyPair('RS256');
  const jwks: JWTVerifyGetKey = createLocalJWKSet({ keys: [{ ...(await exportJWK(par.publicKey)), kid: 'k1', alg: 'RS256' }] });
  const db = criarD1();
  // Registro neutro da migração 0031: os testes partem de um catálogo vazio (o teste de oportunidades o recria).
  db.sql.exec("DELETE FROM indicador WHERE id = 'nao-informado'");

  const token = (oid: string) =>
    new SignJWT({ tid: TENANT, oid, name: oid, preferred_username: `${oid}@exemplo.com`, scp: 'acesso' })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(`https://login.microsoftonline.com/${TENANT}/v2.0`)
      .setAudience(CLIENTE)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(par.privateKey);

  /** Chama /api/v1<caminho> como a pessoa `oid` (criada no primeiro acesso como CONSULTA). */
  async function chamar(metodo: string, caminho: string, corpo?: unknown, oid = ADMIN) {
    const r = await criarApp({ jwks }).request(
      `/api/v1${caminho}`,
      {
        method: metodo,
        headers: { Authorization: `Bearer ${await token(oid)}`, 'Content-Type': 'application/json' },
        body: corpo === undefined ? undefined : JSON.stringify(corpo),
      },
      { DB: db.d1, PRODUCT_NAME: 'x', ENTRA_TENANT_ID: TENANT, ENTRA_CLIENT_ID: CLIENTE, ADMIN_INICIAL_OID: ADMIN },
    );
    const texto = await r.text();
    // Rotas inexistentes respondem 404 com texto puro (não JSON): json fica null.
    let json = null;
    try {
      json = texto ? JSON.parse(texto) : null;
    } catch {}
    // biome-ignore lint/suspicious/noExplicitAny: corpo JSON livre nos testes
    return { status: r.status, json: json as any };
  }

  /** Garante que a pessoa `oid` existe e atribui um perfil (global se areaId for null). */
  async function darPerfil(oid: string, perfil: string, areaId: string | null) {
    await chamar('GET', '/me', undefined, oid);
    db.sql.exec(
      `INSERT INTO pessoa_perfil (pessoa_id, perfil, area_id) SELECT id, '${perfil}', ${areaId ? `'${areaId}'` : 'NULL'} FROM pessoa WHERE entra_oid = '${oid}'`,
    );
  }

  return { db, chamar, darPerfil };
}
