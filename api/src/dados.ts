import { lerParametros } from './config';
import { Hono } from 'hono';
import { temPerfil } from './auth';
import { alterarVinculo, incluirVinculo, lerPapel, removerVinculo, sistemasDoDado } from './dado-sistema';
import { PERFIS_ESCRITA } from './indicadores';
import { rotasVinculos } from './vinculos';
import type { AppEnv, Usuario } from './tipos';
import { auditar, chaveNome, conflito, corpo, invalido, itemDeLista, naoEncontrado, negado, texto, tratarErro } from './validacao';

/**
 * Dados (#17, RF-DAD-001). Mesmas regras do Indicador (decisão da responsável pelo produto):
 * - Consulta: qualquer usuário autenticado.
 * - Cadastro/edição: Curador, Dono ou Entrevistador da área do dado (ou global) e Admin.
 * - Nome único por área (AV-26, decidido), sem diferenciar maiúsculas/acentos de caixa.
 * - Área obrigatória já no rascunho; Dono, Curador, criticidade e LGPD só na submissão (AV-08, #26),
 *   conferidos por `pendenciasDado`. LGPD obrigatória conforme o parâmetro exigir_lgpd_na_submissao (AV-05).
 * - Edição só em RASCUNHO/DEVOLVIDO; sem exclusão (inativar).
 * - Sistemas do dado (origem/destino/consumo, fonte oficial) em dado_sistema (#20, AV-06), mantidos aqui e no sistema.
 */

const EDITAVEL = ['RASCUNHO', 'DEVOLVIDO'];
const FREQ_RECERTIFICACAO = ['TRIMESTRAL', 'SEMESTRAL', 'ANUAL']; // CHECK da tabela

/** Campo do corpo → lista controlada que o valida. */
export const CLASSIFICACAO = {
  frequencia_atualizacao: 'frequencia',
  criticidade: 'criticidade',
  lgpd: 'lgpd',
  confidencialidade: 'confidencialidade',
  qualidade_percebida: 'qualidade',
  confiabilidade: 'confiabilidade',
  freq_recertificacao: 'freq_recertificacao',
} as const;
type Classificacao = keyof typeof CLASSIFICACAO;
const COLUNAS = ['nome', 'area_id', 'descricao', 'possui_formula', 'formula_calculo', ...Object.keys(CLASSIFICACAO)] as const;

type Dado = { id: string; nome: string; area_id: string; status: string; ativo: number } & Record<string, unknown>;

/** Dono/Curador (nome e cargo) e origem (sistemas e planilhas) para a lista e o detalhe. */
const PESSOAS = (papel: string, col: 'nome' | 'cargo') =>
  `(SELECT group_concat(COALESCE(p.${col}, ''), '; ') FROM ativo_responsavel r JOIN pessoa p ON p.id = r.pessoa_id WHERE r.tipo_ativo = 'DADO' AND r.ativo_id = d.id AND r.papel = '${papel}')`;
const SELECT = `SELECT d.id, d.nome, d.descricao, d.area_id, a.nome AS area_nome, ${Object.keys(CLASSIFICACAO)
  .map((k) => `d.${k}`)
  .join(', ')}, d.possui_formula, d.formula_calculo,
  ${PESSOAS('DONO', 'nome')} AS dono_nome, ${PESSOAS('DONO', 'cargo')} AS dono_cargo,
  ${PESSOAS('CURADOR', 'nome')} AS curador_nome, ${PESSOAS('CURADOR', 'cargo')} AS curador_cargo,
  (SELECT group_concat(s.nome, '; ') FROM dado_sistema x JOIN sistema s ON s.id = x.sistema_id WHERE x.dado_id = d.id AND x.papel = 'ORIGEM') AS fonte_sistemas,
  (SELECT group_concat(p.nome, '; ') FROM dado_planilha x JOIN planilha p ON p.id = x.planilha_id WHERE x.dado_id = d.id) AS fonte_planilhas,
  d.status, d.revisao, d.ativo, d.criado_em, d.atualizado_em FROM dado d LEFT JOIN area a ON a.id = d.area_id`;

const podeEscrever = (u: Usuario, areaId: string) => temPerfil(u, PERFIS_ESCRITA, areaId);
const buscar = (db: D1Database, id: string) => db.prepare(`${SELECT} WHERE d.id = ?`).bind(id).first();

/** Sim/Não do formulário: true/1/'sim' → 1; false/0/'nao' → 0; vazio → não informado. */
function lerSimNao(v: unknown): number | null {
  if (v === undefined || v === null || v === '') return null;
  if (v === true || v === 1 || v === 'sim' || v === '1') return 1;
  if (v === false || v === 0 || v === 'nao' || v === '0') return 0;
  throw invalido('possui_formula_invalido');
}

async function lerCampos(db: D1Database, b: Record<string, unknown>) {
  const areaId = texto(b.area_id, 'area_id', { obrigatorio: true, max: 64 }) as string;
  const area = await db.prepare('SELECT ativo FROM area WHERE id = ?').bind(areaId).first<{ ativo: number }>();
  if (!area?.ativo) throw invalido('area_invalida');
  const campos: Record<string, string | number | null> = {
    nome: texto(b.nome, 'nome', { obrigatorio: true, max: 150 }),
    area_id: areaId,
    descricao: texto(b.descricao, 'descricao', { max: 2000 }),
    possui_formula: lerSimNao(b.possui_formula),
    formula_calculo: texto(b.formula_calculo, 'formula_calculo', { max: 2000 }),
  } as Record<string, string | number | null>;
  for (const [k, lista] of Object.entries(CLASSIFICACAO)) campos[k] = await itemDeLista(db, lista, b[k], k);
  if (campos.possui_formula !== 1) campos.formula_calculo = null; // sem fórmula, o texto não faz sentido
  if (campos.freq_recertificacao && !FREQ_RECERTIFICACAO.includes(campos.freq_recertificacao as string)) throw invalido('freq_recertificacao_invalido');
  return campos as Record<(typeof COLUNAS)[number], string | number | null> & { nome: string; area_id: string };
}

async function nomeLivre(db: D1Database, areaId: string, nome: string, ignorar = '') {
  const { results } = await db.prepare('SELECT nome FROM dado WHERE area_id = ? AND id <> ?').bind(areaId, ignorar).all<{ nome: string }>();
  if (results.some((d) => chaveNome(d.nome) === chaveNome(nome))) throw conflito('nome_duplicado_na_area');
}

/** O que falta para submeter o dado (RF-DAD-001): Dono, Curador, criticidade e LGPD. Usado pelo workflow (#26). */
export async function pendenciasDado(db: D1Database, id: string): Promise<string[]> {
  const d = await db.prepare('SELECT criticidade, lgpd FROM dado WHERE id = ?').bind(id).first<Record<Classificacao, string | null>>();
  if (!d) throw naoEncontrado();
  const { results } = await db
    .prepare("SELECT DISTINCT papel FROM ativo_responsavel WHERE tipo_ativo = 'DADO' AND ativo_id = ?")
    .bind(id)
    .all<{ papel: string }>();
  const papeis = results.map((r) => r.papel);
  const cfg = await lerParametros(db);
  const faltam: string[] = [];
  if (!papeis.includes('DONO')) faltam.push('dono');
  if (!papeis.includes('CURADOR')) faltam.push('curador');
  if (!d.criticidade) faltam.push('criticidade');
  if (!d.lgpd && cfg.exigir_lgpd) faltam.push('lgpd');
  if (cfg.exigir_tecnico && !papeis.includes('TECNICO')) faltam.push('tecnico');
  if (cfg.exigir_vinculo) {
    const fonte = await db
      .prepare(
        `SELECT 1 FROM dado_sistema x JOIN sistema s ON s.id = x.sistema_id WHERE x.dado_id = ?1 AND s.ativo = 1
         UNION ALL SELECT 1 FROM dado_planilha x JOIN planilha p ON p.id = x.planilha_id WHERE x.dado_id = ?1 AND p.ativo = 1 LIMIT 1`,
      )
      .bind(id)
      .first();
    if (!fonte) faltam.push('fonte');
  }
  return faltam;
}

/** Inclusão em Rascunho: usada pelo POST e pela importação Excel (Etapa 12, #28). */
export const inclusaoDado = {
  /** Valida os campos, a permissão na área e o nome livre; erro vira ErroValidacao. */
  async validar(db: D1Database, usuario: Usuario, b: Record<string, unknown>) {
    const campos = await lerCampos(db, b);
    if (!podeEscrever(usuario, campos.area_id)) throw negado();
    await nomeLivre(db, campos.area_id, campos.nome);
    return campos;
  },
  comandos: (db: D1Database, autor: string, id: string, campos: Awaited<ReturnType<typeof lerCampos>>) => [
    db
      .prepare(`INSERT INTO dado (id, ${COLUNAS.join(', ')}, criado_por, atualizado_por) VALUES (?, ${COLUNAS.map(() => '?').join(', ')}, ?, ?)`)
      .bind(id, ...COLUNAS.map((k) => campos[k]), autor, autor),
    auditar(db, autor, 'INCLUSAO', 'DADO', id, null, { id, ...campos, status: 'RASCUNHO' }),
  ],
};

export function rotasDados() {
  const r = new Hono<AppEnv>();
  r.onError(tratarErro);

  r.get('/', async (c) => {
    const filtros: string[] = [];
    const params: unknown[] = [];
    for (const k of ['area_id', 'criticidade', 'lgpd'] as const) {
      const v = c.req.query(k);
      if (v) {
        filtros.push(`d.${k} = ?`);
        params.push(v);
      }
    }
    // RF-DAD-002: dados que compõem um indicador.
    const indicador = c.req.query('indicador_id');
    if (indicador) {
      filtros.push('EXISTS (SELECT 1 FROM indicador_dado x WHERE x.dado_id = d.id AND x.indicador_id = ?)');
      params.push(indicador);
    }
    // RF-SIS-002: dados ligados a um sistema.
    const sistema = c.req.query('sistema_id');
    if (sistema) {
      filtros.push('EXISTS (SELECT 1 FROM dado_sistema x WHERE x.dado_id = d.id AND x.sistema_id = ?)');
      params.push(sistema);
    }
    if (c.req.query('ativo') !== 'todos') filtros.push('d.ativo = 1');
    const q = c.req.query('q')?.trim();
    if (q) {
      filtros.push("(d.nome LIKE ? ESCAPE '\\' OR d.descricao LIKE ? ESCAPE '\\')");
      const like = `%${q.slice(0, 100).replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      params.push(like, like);
    }
    const sql = `${SELECT}${filtros.length ? ` WHERE ${filtros.join(' AND ')}` : ''} ORDER BY d.nome COLLATE NOCASE LIMIT 500`;
    const { results } = await c.env.DB.prepare(sql).bind(...params).all();
    return c.json(results);
  });

  r.get('/:id', async (c) => {
    const d = await buscar(c.env.DB, c.req.param('id'));
    if (!d) throw naoEncontrado();
    return c.json(d);
  });

  // RF-DAD-002: navegação dado → indicadores (o inverso está em /indicadores/:id/dados).
  r.get('/:id/indicadores', async (c) => {
    const db = c.env.DB;
    if (!(await db.prepare('SELECT 1 FROM dado WHERE id = ?').bind(c.req.param('id')).first())) throw naoEncontrado();
    const { results } = await db
      .prepare(
        'SELECT i.id, i.nome, i.area_id, a.nome AS area_nome, i.criticidade, i.status, i.ativo FROM indicador_dado x JOIN indicador i ON i.id = x.indicador_id LEFT JOIN area a ON a.id = i.area_id WHERE x.dado_id = ? ORDER BY i.nome COLLATE NOCASE',
      )
      .bind(c.req.param('id'))
      .all();
    return c.json(results);
  });

  // ===== Sistemas do dado (#20, RF-SIS-002) =====
  async function paraEscrita(db: D1Database, usuario: Usuario, id: string) {
    const d = await db.prepare('SELECT * FROM dado WHERE id = ?').bind(id).first<Dado>();
    if (!d) throw naoEncontrado();
    if (!podeEscrever(usuario, d.area_id)) throw negado();
    if (!EDITAVEL.includes(d.status)) throw conflito('dado_em_fluxo');
    return d;
  }

  r.get('/:id/sistemas', async (c) => {
    const db = c.env.DB;
    if (!(await db.prepare('SELECT 1 FROM dado WHERE id = ?').bind(c.req.param('id')).first())) throw naoEncontrado();
    return c.json(await sistemasDoDado(db, c.req.param('id')));
  });

  r.post('/:id/sistemas', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const d = await paraEscrita(db, usuario, c.req.param('id'));
    const b = await corpo(c.req.raw);
    const sistemaId = texto(b.sistema_id, 'sistema_id', { obrigatorio: true, max: 64 }) as string;
    return c.json(await incluirVinculo(db, usuario.id, d.id, sistemaId, b), 201);
  });

  r.put('/:id/sistemas/:sistema/:papel', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const d = await paraEscrita(db, usuario, c.req.param('id'));
    const chave = { dado_id: d.id, sistema_id: c.req.param('sistema'), papel: lerPapel(c.req.param('papel')) };
    return c.json(await alterarVinculo(db, usuario.id, chave, await corpo(c.req.raw)));
  });

  r.delete('/:id/sistemas/:sistema/:papel', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const d = await paraEscrita(db, usuario, c.req.param('id'));
    await removerVinculo(db, usuario.id, { dado_id: d.id, sistema_id: c.req.param('sistema'), papel: lerPapel(c.req.param('papel')) });
    return c.body(null, 204);
  });

  r.get('/:id/pendencias', async (c) => c.json({ pendencias: await pendenciasDado(c.env.DB, c.req.param('id')) }));

  r.post('/', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const campos = await inclusaoDado.validar(db, usuario, await corpo(c.req.raw));
    const id = crypto.randomUUID();
    await db.batch(inclusaoDado.comandos(db, usuario.id, id, campos));
    return c.json(await buscar(db, id), 201);
  });

  r.put('/:id', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const antes = await db.prepare('SELECT * FROM dado WHERE id = ?').bind(c.req.param('id')).first<Dado>();
    if (!antes) throw naoEncontrado();
    // Precisa poder escrever na área atual e, se mudar, na nova área.
    if (!podeEscrever(usuario, antes.area_id)) throw negado();
    const b = await corpo(c.req.raw);
    const campos = await lerCampos(db, b);
    if (!podeEscrever(usuario, campos.area_id)) throw negado();
    if (!EDITAVEL.includes(antes.status)) throw conflito('dado_em_fluxo');
    await nomeLivre(db, campos.area_id, campos.nome, antes.id);
    const ativo = b.ativo === undefined ? antes.ativo : b.ativo ? 1 : 0;
    await db.batch([
      db
        .prepare(
          `UPDATE dado SET ${COLUNAS.map((k) => `${k} = ?`).join(', ')}, ativo = ?, atualizado_por = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
        )
        .bind(...COLUNAS.map((k) => campos[k]), ativo, usuario.id, antes.id),
      auditar(db, usuario.id, antes.ativo && !ativo ? 'EXCLUSAO' : 'ALTERACAO', 'DADO', antes.id, antes, { ...antes, ...campos, ativo }),
    ]);
    return c.json(await buscar(db, antes.id));
  });

  // Planilhas (vínculo simples, #23).
  rotasVinculos(r, 'DADO');

  return r;
}
