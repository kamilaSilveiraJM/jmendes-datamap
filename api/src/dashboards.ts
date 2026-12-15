import { lerParametros } from './config';
import { Hono } from 'hono';
import { temPerfil } from './auth';
import { PERFIS_ESCRITA } from './indicadores';
import type { AppEnv, Usuario } from './tipos';
import { auditar, chaveNome, conflito, corpo, invalido, itemDeLista, naoEncontrado, negado, texto, tratarErro } from './validacao';
import { rotasVinculos } from './vinculos';

/**
 * Catálogo de Dashboards (#22, BRD 2.1, TAP 4.3), tabela `relatorio` (tipo interno RELATORIO).
 * Mesmas regras de Informação, Dado, Sistema e Planilha:
 * - Consulta: qualquer usuário autenticado.
 * - Cadastro/edição: Curador, Dono ou Entrevistador da área (ou global) e Admin.
 * - Nome único por área (AV-26, decidido em 08/12/2026).
 * - Sem campo "tipo" (AV-04, decidido em 08/12/2026): a ferramenta é a Plataforma (`sistema_id`, ex.: Power BI).
 * - Na submissão: plataforma e criticidade (`pendenciasDashboard`); o workflow também exige Dono.
 * - Edição só em RASCUNHO/DEVOLVIDO; sem exclusão (inativar).
 * - Vínculos com Informação e Dado em `vinculos.ts`.
 */

const EDITAVEL = ['RASCUNHO', 'DEVOLVIDO'];
const FREQ_RECERTIFICACAO = ['TRIMESTRAL', 'SEMESTRAL', 'ANUAL']; // CHECK da tabela

export const CLASSIFICACAO = { frequencia: 'frequencia', criticidade: 'criticidade', freq_recertificacao: 'freq_recertificacao' } as const;
const COLUNAS = ['nome', 'area_id', 'finalidade', 'audiencia', 'sistema_id', 'workspace', 'visoes', 'item_tipo', 'item_nome', 'origem_tipo', 'origem_nome', ...Object.keys(CLASSIFICACAO)] as const;

type Dashboard = { id: string; nome: string; area_id: string; status: string; ativo: number } & Record<string, unknown>;

const SELECT = `SELECT p.id, p.nome, p.finalidade, p.audiencia, p.sistema_id, p.workspace, p.visoes, p.item_tipo, p.item_nome, p.origem_tipo, p.origem_nome, s.nome AS sistema_nome, p.area_id, a.nome AS area_nome, ${Object.keys(CLASSIFICACAO)
  .map((k) => `p.${k}`)
  .join(', ')}, p.status, p.revisao, p.ativo, p.criado_em, p.atualizado_em FROM relatorio p LEFT JOIN area a ON a.id = p.area_id LEFT JOIN sistema s ON s.id = p.sistema_id`;

const podeEscrever = (u: Usuario, areaId: string) => temPerfil(u, PERFIS_ESCRITA, areaId);
const buscar = (db: D1Database, id: string) => db.prepare(`${SELECT} WHERE p.id = ?`).bind(id).first();

async function lerCampos(db: D1Database, b: Record<string, unknown>) {
  const areaId = texto(b.area_id, 'area_id', { obrigatorio: true, max: 64 }) as string;
  const area = await db.prepare('SELECT ativo FROM area WHERE id = ?').bind(areaId).first<{ ativo: number }>();
  if (!area?.ativo) throw invalido('area_invalida');
  const sistemaId = texto(b.sistema_id, 'sistema_id', { max: 64 });
  if (sistemaId && !(await db.prepare('SELECT ativo FROM sistema WHERE id = ?').bind(sistemaId).first<{ ativo: number }>())?.ativo)
    throw invalido('sistema_invalido');
  const origemTipo = texto(b.origem_tipo, 'origem_tipo', { max: 20 });
  if (origemTipo && !['SISTEMA', 'PLANILHA', 'RELATORIO'].includes(origemTipo)) throw invalido('origem_tipo_invalido');
  const campos: Record<string, string | null> = {
    workspace: texto(b.workspace, 'workspace', { max: 150 }),
    visoes: texto(b.visoes, 'visoes', { max: 1000 }),
    item_tipo: texto(b.item_tipo, 'item_tipo', { max: 100 }),
    item_nome: texto(b.item_nome, 'item_nome', { max: 150 }),
    origem_tipo: origemTipo,
    origem_nome: texto(b.origem_nome, 'origem_nome', { max: 150 }),
    nome: texto(b.nome, 'nome', { obrigatorio: true, max: 150 }),
    area_id: areaId,
    finalidade: texto(b.finalidade, 'finalidade', { max: 2000 }),
    audiencia: texto(b.audiencia, 'audiencia', { max: 500 }),
    sistema_id: sistemaId,
  };
  for (const [k, lista] of Object.entries(CLASSIFICACAO)) campos[k] = await itemDeLista(db, lista, b[k], k);
  if (campos.freq_recertificacao && !FREQ_RECERTIFICACAO.includes(campos.freq_recertificacao)) throw invalido('freq_recertificacao_invalido');
  return campos as Record<(typeof COLUNAS)[number], string | null> & { nome: string; area_id: string };
}

async function nomeLivre(db: D1Database, areaId: string, nome: string, ignorar = '') {
  const { results } = await db.prepare('SELECT nome FROM relatorio WHERE area_id = ? AND id <> ?').bind(areaId, ignorar).all<{ nome: string }>();
  if (results.some((p) => chaveNome(p.nome) === chaveNome(nome))) throw conflito('nome_duplicado_na_area');
}

/** O que falta para submeter o dashboard: plataforma e criticidade. Usado pelo workflow (#26). */
export async function pendenciasDashboard(db: D1Database, id: string): Promise<string[]> {
  const p = await db.prepare('SELECT sistema_id, criticidade FROM relatorio WHERE id = ?').bind(id).first<{ sistema_id: string | null; criticidade: string | null }>();
  if (!p) throw naoEncontrado();
  const faltam: string[] = [];
  if (!p.sistema_id) faltam.push('plataforma');
  if (!p.criticidade) faltam.push('criticidade');
  if ((await lerParametros(db)).exigir_tecnico && !(await db.prepare("SELECT 1 FROM ativo_responsavel WHERE tipo_ativo = 'RELATORIO' AND ativo_id = ? AND papel = 'TECNICO'").bind(id).first())) faltam.push('tecnico');
  return faltam;
}

/** Inclusão em Rascunho: usada pelo POST e pela importação Excel (Etapa 12, #28). */
export const inclusaoDashboard = {
  /** Valida os campos, a permissão na área e o nome livre; erro vira ErroValidacao. */
  async validar(db: D1Database, usuario: Usuario, b: Record<string, unknown>) {
    const campos = await lerCampos(db, b);
    if (!podeEscrever(usuario, campos.area_id)) throw negado();
    await nomeLivre(db, campos.area_id, campos.nome);
    return campos;
  },
  comandos: (db: D1Database, autor: string, id: string, campos: Awaited<ReturnType<typeof lerCampos>>) => [
    db
      .prepare(`INSERT INTO relatorio (id, ${COLUNAS.join(', ')}, criado_por, atualizado_por) VALUES (?, ${COLUNAS.map(() => '?').join(', ')}, ?, ?)`)
      .bind(id, ...COLUNAS.map((k) => campos[k]), autor, autor),
    auditar(db, autor, 'INCLUSAO', 'RELATORIO', id, null, { id, ...campos, status: 'RASCUNHO' }),
  ],
};

export function rotasDashboards() {
  const r = new Hono<AppEnv>();
  r.onError(tratarErro);

  r.get('/', async (c) => {
    const filtros: string[] = [];
    const params: unknown[] = [];
    for (const k of ['area_id', 'criticidade', 'frequencia', 'sistema_id'] as const) {
      const v = c.req.query(k);
      if (v) {
        filtros.push(`p.${k} = ?`);
        params.push(v);
      }
    }
    if (c.req.query('ativo') !== 'todos') filtros.push('p.ativo = 1');
    const q = c.req.query('q')?.trim();
    if (q) {
      filtros.push("(p.nome LIKE ? ESCAPE '\\' OR p.finalidade LIKE ? ESCAPE '\\')");
      const like = `%${q.slice(0, 100).replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      params.push(like, like);
    }
    const sql = `${SELECT}${filtros.length ? ` WHERE ${filtros.join(' AND ')}` : ''} ORDER BY p.nome COLLATE NOCASE LIMIT 500`;
    const { results } = await c.env.DB.prepare(sql).bind(...params).all();
    return c.json(results);
  });

  r.get('/:id', async (c) => {
    const p = await buscar(c.env.DB, c.req.param('id'));
    if (!p) throw naoEncontrado();
    return c.json(p);
  });

  r.get('/:id/pendencias', async (c) => c.json({ pendencias: await pendenciasDashboard(c.env.DB, c.req.param('id')) }));

  r.post('/', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const campos = await inclusaoDashboard.validar(db, usuario, await corpo(c.req.raw));
    const id = crypto.randomUUID();
    await db.batch(inclusaoDashboard.comandos(db, usuario.id, id, campos));
    return c.json(await buscar(db, id), 201);
  });

  r.put('/:id', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const antes = await db.prepare('SELECT * FROM relatorio WHERE id = ?').bind(c.req.param('id')).first<Dashboard>();
    if (!antes) throw naoEncontrado();
    if (!podeEscrever(usuario, antes.area_id)) throw negado();
    const b = await corpo(c.req.raw);
    const campos = await lerCampos(db, b);
    if (!podeEscrever(usuario, campos.area_id)) throw negado();
    if (!EDITAVEL.includes(antes.status)) throw conflito('dashboard_em_fluxo');
    await nomeLivre(db, campos.area_id, campos.nome, antes.id);
    const ativo = b.ativo === undefined ? antes.ativo : b.ativo ? 1 : 0;
    await db.batch([
      db
        .prepare(
          `UPDATE relatorio SET ${COLUNAS.map((k) => `${k} = ?`).join(', ')}, ativo = ?, atualizado_por = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
        )
        .bind(...COLUNAS.map((k) => campos[k]), ativo, usuario.id, antes.id),
      auditar(db, usuario.id, antes.ativo && !ativo ? 'EXCLUSAO' : 'ALTERACAO', 'RELATORIO', antes.id, antes, { ...antes, ...campos, ativo }),
    ]);
    return c.json(await buscar(db, antes.id));
  });

  // Informações e Dados do dashboard (vínculos simples).
  rotasVinculos(r, 'RELATORIO');

  return r;
}
