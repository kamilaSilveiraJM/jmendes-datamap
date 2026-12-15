import { lerParametros } from './config';
import { Hono } from 'hono';
import { temPerfil } from './auth';
import { PERFIS_ESCRITA } from './indicadores';
import type { AppEnv, Usuario } from './tipos';
import { auditar, chaveNome, conflito, corpo, invalido, itemDeLista, naoEncontrado, negado, texto, tratarErro } from './validacao';
import { rotasVinculos } from './vinculos';

/**
 * Planilhas críticas (#23, TAP 4.3). Mesmas regras de Informação, Dado e Sistema:
 * - Consulta: qualquer usuário autenticado.
 * - Cadastro/edição: Curador, Dono ou Entrevistador da área (ou global) e Admin.
 * - Nome único por área (AV-26, decidido em 08/12/2026), sem diferenciar maiúsculas/acentos de caixa.
 * - **Nunca o conteúdo**: a localização é só uma referência (link http/https ou caminho de rede/unidade),
 *   uma linha, até 500 caracteres. Sem upload de arquivos (ADR 010).
 * - Na submissão (AV-08): localização e criticidade (`pendenciasPlanilha`); o workflow também exige Dono.
 * - Risco: texto livre curto (ex.: "cálculo manual, sem cópia de segurança"); sem lista controlada.
 * - Edição só em RASCUNHO/DEVOLVIDO; sem exclusão (inativar).
 * - Vínculos com Dado, Informação e Sistema em `vinculos.ts`.
 */

const EDITAVEL = ['RASCUNHO', 'DEVOLVIDO'];
const FREQ_RECERTIFICACAO = ['TRIMESTRAL', 'SEMESTRAL', 'ANUAL']; // CHECK da tabela

export const CLASSIFICACAO = { frequencia: 'frequencia', criticidade: 'criticidade', freq_recertificacao: 'freq_recertificacao' } as const;
const COLUNAS = ['nome', 'area_id', 'finalidade', 'localizacao', 'risco', 'rotulo', 'origem_tipo', 'origem_nome', ...Object.keys(CLASSIFICACAO)] as const;

type Planilha = { id: string; nome: string; area_id: string; status: string; ativo: number } & Record<string, unknown>;

const SELECT = `SELECT p.id, p.nome, p.finalidade, p.localizacao, p.risco, p.rotulo, p.origem_tipo, p.origem_nome, p.area_id, a.nome AS area_nome, ${Object.keys(CLASSIFICACAO)
  .map((k) => `p.${k}`)
  .join(', ')}, p.status, p.revisao, p.ativo, p.criado_em, p.atualizado_em FROM planilha p LEFT JOIN area a ON a.id = p.area_id`;

const podeEscrever = (u: Usuario, areaId: string) => temPerfil(u, PERFIS_ESCRITA, areaId);
const buscar = (db: D1Database, id: string) => db.prepare(`${SELECT} WHERE p.id = ?`).bind(id).first();

/** Referência de localização: link http(s), caminho de rede (\\servidor\...) ou de unidade (X:\...). Nunca conteúdo. */
export function lerLocalizacao(v: unknown): string | null {
  const loc = texto(v, 'localizacao', { max: 500 });
  if (!loc) return null;
  if (/[\r\n]/.test(loc) || !/^(https?:\/\/\S+|\\\\[^\\\s]+\\.+|[A-Za-z]:\\.+)$/.test(loc)) throw invalido('localizacao_invalida');
  return loc;
}

async function lerCampos(db: D1Database, b: Record<string, unknown>) {
  const areaId = texto(b.area_id, 'area_id', { obrigatorio: true, max: 64 }) as string;
  const area = await db.prepare('SELECT ativo FROM area WHERE id = ?').bind(areaId).first<{ ativo: number }>();
  if (!area?.ativo) throw invalido('area_invalida');
  const origemTipo = texto(b.origem_tipo, 'origem_tipo', { max: 20 });
  if (origemTipo && !['SISTEMA', 'PLANILHA', 'RELATORIO'].includes(origemTipo)) throw invalido('origem_tipo_invalido');
  const campos: Record<string, string | null> = {
    rotulo: texto(b.rotulo, 'rotulo', { max: 150 }),
    origem_tipo: origemTipo,
    origem_nome: texto(b.origem_nome, 'origem_nome', { max: 150 }),
    nome: texto(b.nome, 'nome', { obrigatorio: true, max: 150 }),
    area_id: areaId,
    finalidade: texto(b.finalidade, 'finalidade', { max: 2000 }),
    localizacao: lerLocalizacao(b.localizacao),
    risco: texto(b.risco, 'risco', { max: 500 }),
  };
  for (const [k, lista] of Object.entries(CLASSIFICACAO)) campos[k] = await itemDeLista(db, lista, b[k], k);
  if (campos.freq_recertificacao && !FREQ_RECERTIFICACAO.includes(campos.freq_recertificacao)) throw invalido('freq_recertificacao_invalido');
  return campos as Record<(typeof COLUNAS)[number], string | null> & { nome: string; area_id: string };
}

async function nomeLivre(db: D1Database, areaId: string, nome: string, ignorar = '') {
  const { results } = await db.prepare('SELECT nome FROM planilha WHERE area_id = ? AND id <> ?').bind(areaId, ignorar).all<{ nome: string }>();
  if (results.some((p) => chaveNome(p.nome) === chaveNome(nome))) throw conflito('nome_duplicado_na_area');
}

/** O que falta para submeter a planilha: localização e criticidade. Usado pelo workflow (#26). */
export async function pendenciasPlanilha(db: D1Database, id: string): Promise<string[]> {
  const p = await db.prepare('SELECT localizacao, criticidade FROM planilha WHERE id = ?').bind(id).first<{ localizacao: string | null; criticidade: string | null }>();
  if (!p) throw naoEncontrado();
  const faltam: string[] = [];
  if (!p.localizacao) faltam.push('localizacao');
  if (!p.criticidade) faltam.push('criticidade');
  if ((await lerParametros(db)).exigir_tecnico && !(await db.prepare("SELECT 1 FROM ativo_responsavel WHERE tipo_ativo = 'PLANILHA' AND ativo_id = ? AND papel = 'TECNICO'").bind(id).first())) faltam.push('tecnico');
  return faltam;
}

/** Inclusão em Rascunho: usada pelo POST e pela importação Excel (Etapa 12, #28). */
export const inclusaoPlanilha = {
  /** Valida os campos, a permissão na área e o nome livre; erro vira ErroValidacao. */
  async validar(db: D1Database, usuario: Usuario, b: Record<string, unknown>) {
    const campos = await lerCampos(db, b);
    if (!podeEscrever(usuario, campos.area_id)) throw negado();
    await nomeLivre(db, campos.area_id, campos.nome);
    return campos;
  },
  comandos: (db: D1Database, autor: string, id: string, campos: Awaited<ReturnType<typeof lerCampos>>) => [
    db
      .prepare(`INSERT INTO planilha (id, ${COLUNAS.join(', ')}, criado_por, atualizado_por) VALUES (?, ${COLUNAS.map(() => '?').join(', ')}, ?, ?)`)
      .bind(id, ...COLUNAS.map((k) => campos[k]), autor, autor),
    auditar(db, autor, 'INCLUSAO', 'PLANILHA', id, null, { id, ...campos, status: 'RASCUNHO' }),
  ],
};

export function rotasPlanilhas() {
  const r = new Hono<AppEnv>();
  r.onError(tratarErro);

  r.get('/', async (c) => {
    const filtros: string[] = [];
    const params: unknown[] = [];
    for (const k of ['area_id', 'criticidade', 'frequencia'] as const) {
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

  r.get('/:id/pendencias', async (c) => c.json({ pendencias: await pendenciasPlanilha(c.env.DB, c.req.param('id')) }));

  r.post('/', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const campos = await inclusaoPlanilha.validar(db, usuario, await corpo(c.req.raw));
    const id = crypto.randomUUID();
    await db.batch(inclusaoPlanilha.comandos(db, usuario.id, id, campos));
    return c.json(await buscar(db, id), 201);
  });

  r.put('/:id', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const antes = await db.prepare('SELECT * FROM planilha WHERE id = ?').bind(c.req.param('id')).first<Planilha>();
    if (!antes) throw naoEncontrado();
    if (!podeEscrever(usuario, antes.area_id)) throw negado();
    const b = await corpo(c.req.raw);
    const campos = await lerCampos(db, b);
    if (!podeEscrever(usuario, campos.area_id)) throw negado();
    if (!EDITAVEL.includes(antes.status)) throw conflito('planilha_em_fluxo');
    await nomeLivre(db, campos.area_id, campos.nome, antes.id);
    const ativo = b.ativo === undefined ? antes.ativo : b.ativo ? 1 : 0;
    await db.batch([
      db
        .prepare(
          `UPDATE planilha SET ${COLUNAS.map((k) => `${k} = ?`).join(', ')}, ativo = ?, atualizado_por = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
        )
        .bind(...COLUNAS.map((k) => campos[k]), ativo, usuario.id, antes.id),
      auditar(db, usuario.id, antes.ativo && !ativo ? 'EXCLUSAO' : 'ALTERACAO', 'PLANILHA', antes.id, antes, { ...antes, ...campos, ativo }),
    ]);
    return c.json(await buscar(db, antes.id));
  });

  // Dados, Informações e Sistemas da planilha (vínculos simples).
  rotasVinculos(r, 'PLANILHA');

  return r;
}
