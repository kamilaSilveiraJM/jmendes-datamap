import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import type { JWTVerifyGetKey } from 'jose';
import { rotasAdmin } from './admin';
import { rotasAreas } from './areas';
import { PARAMETROS_PUBLICOS, lerParametros } from './config';
import { rotasVisaoGeral } from './visao-geral';
import { rotasImportacao } from './importacao';
import { CABECALHO_SIMULADO, PREFIXO_SIMULADO, autenticar, simuladoPermitido } from './auth';
import { rotasDados } from './dados';
import { rotasGrafo } from './grafo';
import { rotasIndicadores } from './indicadores';
import { rotasWorkflow } from './workflow';
import { rotasRecertificacao } from './recertificacao';
import { rotasPesquisa } from './pesquisa';
import { rotasPlanilhas } from './planilhas';
import { rotasDashboards } from './dashboards';
import { rotasResponsaveis } from './responsaveis';
import { rotasSistemas } from './sistemas';
import { rotasFontes } from './fontes';
import { rotasEquipes } from './equipes';
import { rotasConsumidores } from './consumidores';
import { rotasMapa } from './mapa';
import { rotasConta, rotasLogin } from './senha';
import type { AppEnv } from './tipos';

export type { AppEnv } from './tipos';

// CORS: libera só o front oficial (CORS_ORIGIN) e os previews dele (<hash>.<projeto>.pages.dev).
export function origemPermitida(origem: string, permitida?: string): string | null {
  if (!permitida || !origem) return null;
  if (origem === permitida) return origem;
  const base = permitida.replace(/^https:\/\//, '');
  return base.endsWith('.pages.dev') && /^https:\/\/[a-z0-9-]+\./.test(origem) && origem.endsWith(`.${base}`)
    ? origem
    : null;
}

export function criarApp(opts: { jwks?: JWTVerifyGetKey } = {}) {
  const app = new Hono<AppEnv>();

  // Cabeçalhos de segurança (#43): a API só devolve JSON; nada pode ser embutido em página nem guardado em cache.
  app.use(
    '*',
    secureHeaders({
      contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
      crossOriginResourcePolicy: 'cross-origin',
      referrerPolicy: 'no-referrer',
    }),
  );
  app.use('/api/*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
  });

  app.use('/api/*', (c, next) =>
    cors({
      origin: (origem) => origemPermitida(origem, c.env.CORS_ORIGIN),
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowHeaders: ['Authorization', 'Content-Type', CABECALHO_SIMULADO],
      maxAge: 600,
    })(c, next),
  );

  // Público: saúde da API e do banco (sem dados de negócio).
  app.get('/api/v1/health', async (c) => {
    let db: 'ok' | 'erro' = 'ok';
    try {
      await c.env.DB.prepare('select 1').first();
    } catch {
      db = 'erro';
    }
    return c.json(
      { status: db === 'ok' ? 'ok' : 'degradado', produto: c.env.PRODUCT_NAME, db },
      db === 'ok' ? 200 : 503,
    );
  });

  // Qual login o front deve mostrar. Ordem igual à do middleware autenticar().
  app.get('/api/v1/auth/modo', (c) => {
    const e = c.env;
    const modo = simuladoPermitido(c) ? 'simulado' : e.AUTH_SENHA === '1' ? 'senha' : e.ENTRA_TENANT_ID && e.ENTRA_CLIENT_ID ? 'entra' : 'nenhum';
    return c.json({ modo });
  });
  app.route('/api/v1/auth', rotasLogin());

  // Login simulado (dev local): lista os usuários fictícios para o seletor do front. 404 fora do modo local.
  app.get('/api/v1/simulado/usuarios', async (c) => {
    if (!simuladoPermitido(c)) return c.json({ erro: 'nao_encontrado' }, 404);
    const { results } = await c.env.DB.prepare(
      `SELECT p.entra_oid AS oid, p.nome, group_concat(pp.perfil, ', ') AS perfis
         FROM pessoa p LEFT JOIN pessoa_perfil pp ON pp.pessoa_id = p.id
        WHERE p.ativo = 1 AND p.entra_oid LIKE ? GROUP BY p.id ORDER BY p.nome`,
    )
      .bind(`${PREFIXO_SIMULADO}%`)
      .all();
    return c.json(results);
  });

  // Protegido: tudo abaixo exige token do Entra ID. Perfis por rota com exigirPerfil().
  const v1 = new Hono<AppEnv>();
  v1.use('*', autenticar(opts));
  v1.get('/me', (c) => c.json(c.get('usuario')));
  v1.route('/conta', rotasConta());
  // Parâmetros sem dado sensível que toda tela precisa (nome do produto, página inicial).
  v1.get('/config', async (c) => {
    const p = await lerParametros(c.env.DB);
    return c.json(Object.fromEntries(PARAMETROS_PUBLICOS.map((k) => [k, p[k as keyof typeof p]])));
  });
  v1.route('/admin', rotasAdmin());
  v1.route('/indicadores', rotasIndicadores());
  v1.route('/dados', rotasDados());
  v1.route('/sistemas', rotasSistemas());
  v1.route('/fontes', rotasFontes());
  v1.route('/equipes', rotasEquipes());
  v1.route('/consumidores', rotasConsumidores());
  v1.route('/mapa', rotasMapa());
  v1.route('/planilhas', rotasPlanilhas());
  v1.route('/dashboards', rotasDashboards());
  v1.route('/grafo', rotasGrafo());
  v1.route('/pesquisa', rotasPesquisa());
  v1.route('/responsaveis', rotasResponsaveis());
  v1.route('/workflow', rotasWorkflow());
  v1.route('/recertificacao', rotasRecertificacao());
  v1.route('/areas', rotasAreas());
  v1.route('/visao-geral', rotasVisaoGeral());
  v1.route('/importacao', rotasImportacao());
  // Itens ativos das listas controladas, para preencher formulários (qualquer usuário autenticado).
  v1.get('/listas', async (c) => {
    const { results } = await c.env.DB.prepare(
      'SELECT lista, codigo, rotulo, descricao FROM config_lista WHERE ativo = 1 ORDER BY lista, ordem, rotulo',
    ).all();
    return c.json(results);
  });
  app.route('/api/v1', v1);

  return app;
}

export const app = criarApp();
export default app;
