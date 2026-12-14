import type { Context, MiddlewareHandler } from 'hono';
import { type JWTPayload, type JWTVerifyGetKey, createRemoteJWKSet, jwtVerify } from 'jose';
import type { AppEnv, Perfil, PerfilAtribuido, Usuario } from './tipos';
import { autenticarSenha } from './senha';
import { auditar } from './validacao';

/** Escopo delegado exposto pelo registro do app no Entra (api://<client-id>/acesso). */
export const ESCOPO_API = 'acesso';

const jwksPorTenant = new Map<string, JWTVerifyGetKey>();
function jwksEntra(tenant: string): JWTVerifyGetKey {
  let jwks = jwksPorTenant.get(tenant);
  if (!jwks) {
    jwks = createRemoteJWKSet(
      new URL(`https://login.microsoftonline.com/${tenant}/discovery/v2.0/keys`),
    );
    jwksPorTenant.set(tenant, jwks);
  }
  return jwks;
}

type Erro =
  | 'autenticacao_nao_configurada'
  | 'autenticacao_simulada_bloqueada'
  | 'token_ausente'
  | 'token_invalido'
  | 'usuario_inativo';
const falha = (c: Context<AppEnv>, status: 401 | 403 | 503, erro: Erro) => {
  if (status === 401) c.header('WWW-Authenticate', 'Bearer');
  return c.json({ erro }, status);
};

/**
 * Valida o access token do Entra ID (assinatura, emissor, audiência, tenant e escopo),
 * cadastra a pessoa no primeiro acesso (perfil CONSULTA) e carrega os perfis do D1.
 */
export function autenticar(opts: { jwks?: JWTVerifyGetKey } = {}): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (c.env.AUTH_SIMULADO === '1') return autenticarSimulado(c, next);
    if (c.env.AUTH_SENHA === '1') return autenticarSenha(c, next);
    const { ENTRA_TENANT_ID: tenant, ENTRA_CLIENT_ID: cliente } = c.env;
    if (!tenant || !cliente) return falha(c, 503, 'autenticacao_nao_configurada');

    const [tipo, token] = (c.req.header('Authorization') ?? '').split(' ');
    if (tipo !== 'Bearer' || !token) return falha(c, 401, 'token_ausente');

    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(token, opts.jwks ?? jwksEntra(tenant), {
        issuer: `https://login.microsoftonline.com/${tenant}/v2.0`,
        audience: [cliente, `api://${cliente}`],
        algorithms: ['RS256'],
      }));
    } catch {
      return falha(c, 401, 'token_invalido');
    }
    const escopos = typeof payload.scp === 'string' ? payload.scp.split(' ') : [];
    if (payload.tid !== tenant || typeof payload.oid !== 'string' || !escopos.includes(ESCOPO_API)) {
      return falha(c, 401, 'token_invalido');
    }

    const usuario = await provisionar(c.env.DB, payload, c.env.ADMIN_INICIAL_OID);
    if (!usuario) return falha(c, 403, 'usuario_inativo');
    c.set('usuario', usuario);
    await next();
  };
}

// ===== Login simulado (somente desenvolvimento local) =====

/** Prefixo obrigatório do oid dos usuários fictícios da semente local (scripts/simulado). */
export const PREFIXO_SIMULADO = 'simulado-';
export const CABECALHO_SIMULADO = 'X-Usuario-Simulado';
const HOSTS_LOCAIS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * O modo simulado exige duas travas: AUTH_SIMULADO=1 (só no .dev.vars, que não vai para o deploy)
 * e a requisição chegando em localhost. Em produção o host é sempre o domínio público, então recusa.
 */
export function simuladoPermitido(c: Context<AppEnv>): boolean {
  return c.env.AUTH_SIMULADO === '1' && HOSTS_LOCAIS.has(new URL(c.req.url).hostname);
}

async function autenticarSimulado(c: Context<AppEnv>, next: () => Promise<void>) {
  if (!simuladoPermitido(c)) return falha(c, 503, 'autenticacao_simulada_bloqueada');
  const oid = c.req.header(CABECALHO_SIMULADO) ?? '';
  if (!oid) return falha(c, 401, 'token_ausente');
  // Só pessoas fictícias já semeadas: nada de cadastro automático nem de oid real.
  const existe = oid.startsWith(PREFIXO_SIMULADO)
    ? await c.env.DB.prepare('SELECT 1 FROM pessoa WHERE entra_oid = ?').bind(oid).first()
    : null;
  if (!existe) return falha(c, 401, 'token_invalido');
  const usuario = await provisionar(c.env.DB, { oid });
  if (!usuario) return falha(c, 403, 'usuario_inativo');
  c.set('usuario', usuario);
  await next();
}

const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Cadastro just-in-time: só nome, e-mail e oid (mínimo necessário, LGPD). Devolve null se inativa. */
export async function provisionar(
  db: D1Database,
  payload: JWTPayload,
  adminInicialOid?: string,
): Promise<Usuario | null> {
  const oid = payload.oid as string;
  const nome = texto(payload.name) ?? texto(payload.preferred_username) ?? 'Usuário';
  const login = texto(payload.preferred_username) ?? texto(payload.email);
  const email = login?.includes('@') ? login.toLowerCase() : null;

  type Linha = { id: string; nome: string; email: string | null; ativo: number; entra_oid: string | null };
  let pessoa = await db
    .prepare('SELECT id, nome, email, ativo, entra_oid FROM pessoa WHERE entra_oid = ?')
    .bind(oid)
    .first<Linha>();

  if (!pessoa && email) {
    // Pessoa pré-cadastrada pelo Admin (sem oid): vincula pelo e-mail.
    const pre = await db
      .prepare('SELECT id, nome, email, ativo, entra_oid FROM pessoa WHERE email = ? AND entra_oid IS NULL')
      .bind(email)
      .first<Linha>();
    if (pre) {
      await db.prepare('UPDATE pessoa SET entra_oid = ? WHERE id = ?').bind(oid, pre.id).run();
      pessoa = { ...pre, entra_oid: oid };
    }
  }

  if (!pessoa) {
    const id = crypto.randomUUID();
    await db.batch([
      db.prepare('INSERT INTO pessoa (id, entra_oid, nome, email) VALUES (?, ?, ?, ?)').bind(id, oid, nome, email),
      db.prepare("INSERT INTO pessoa_perfil (pessoa_id, perfil, area_id) VALUES (?, 'CONSULTA', NULL)").bind(id),
      db
        .prepare(
          "INSERT INTO auditoria (id, pessoa_id, acao, tipo_ativo, ativo_id, depois) VALUES (?, ?, 'INCLUSAO', 'PESSOA', ?, ?)",
        )
        .bind(crypto.randomUUID(), id, id, JSON.stringify({ origem: 'primeiro_acesso', perfil: 'CONSULTA' })),
    ]);
    pessoa = { id, nome, email, ativo: 1, entra_oid: oid };
  }
  if (!pessoa.ativo) return null;

  // Bootstrap (#43): só enquanto não existe nenhum ADMIN no sistema. Depois disso, uma remoção do ADMIN
  // feita na tela vale (não volta sozinha) e a concessão inicial fica na auditoria.
  if (adminInicialOid && oid === adminInicialOid && !(await db.prepare("SELECT 1 FROM pessoa_perfil WHERE perfil = 'ADMIN'").first())) {
    const vinculo = { pessoa_id: pessoa.id, perfil: 'ADMIN', area_id: null, origem: 'admin_inicial' };
    await db.batch([
      db.prepare("INSERT INTO pessoa_perfil (pessoa_id, perfil, area_id) VALUES (?, 'ADMIN', NULL)").bind(pessoa.id),
      auditar(db, pessoa.id, 'INCLUSAO', 'PESSOA_PERFIL', pessoa.id, null, vinculo),
    ]);
  }

  const { results } = await db
    .prepare('SELECT perfil, area_id FROM pessoa_perfil WHERE pessoa_id = ? ORDER BY perfil')
    .bind(pessoa.id)
    .all<PerfilAtribuido>();
  return { id: pessoa.id, oid, nome: pessoa.nome, email: pessoa.email, perfis: results };
}

/** ADMIN acessa tudo; os demais perfis valem globalmente (area_id nulo) ou só na própria área. */
export function temPerfil(usuario: Usuario, perfis: readonly Perfil[], areaId?: string | null): boolean {
  return usuario.perfis.some(
    (p) =>
      p.perfil === 'ADMIN' ||
      (perfis.includes(p.perfil) && (p.area_id === null || (areaId != null && p.area_id === areaId))),
  );
}

/** Exige um dos perfis; `area` extrai da requisição a área do recurso, quando houver. */
export function exigirPerfil(
  perfis: readonly Perfil[],
  area?: (c: Context<AppEnv>) => string | null | undefined,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (!temPerfil(c.get('usuario'), perfis, area?.(c))) return c.json({ erro: 'acesso_negado' }, 403);
    await next();
  };
}
