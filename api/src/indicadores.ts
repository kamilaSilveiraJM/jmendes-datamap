import { lerParametros } from './config';
import { type Context, Hono } from 'hono';
import { temPerfil } from './auth';
import { rotasVinculos } from './vinculos';
import { GRUPOS, grupoStatus } from './visao-geral';
import type { AppEnv, Perfil, Usuario } from './tipos';
import { auditar, chaveNome, conflito, corpo, invalido, itemDeLista, naoEncontrado, negado, texto, tratarErro } from './validacao';

/**
 * Indicadores (#14, RF-IND-001).
 * - Consulta: qualquer usuário autenticado.
 * - Cadastro/edição: Curador, Dono ou Entrevistador da área do indicador (ou global) e Admin.
 * - Nome único por área (RN-IND-001/002, AV-09), sem diferenciar maiúsculas/acentos de caixa.
 * - Área obrigatória já no rascunho; demais obrigatórios só na submissão (AV-08, #26).
 * - Edição só em RASCUNHO/DEVOLVIDO; item em fluxo ou publicado muda via workflow/revisão (#26/#27).
 * - Sem exclusão: inativar.
 * - Dados que compõem o indicador (#15, RF-IND-002): dado ativo de qualquer área; ≥1 dado
 *   e ≥1 responsável exigidos na submissão (RN-IND-004/005, AV-08/AV-12), via `pendenciasIndicador`.
 */

export const PERFIS_ESCRITA: readonly Perfil[] = ['CURADOR', 'DONO', 'ENTREVISTADOR'];
const EDITAVEL = ['RASCUNHO', 'DEVOLVIDO'];
const FREQ_RECERTIFICACAO = ['TRIMESTRAL', 'SEMESTRAL', 'ANUAL']; // CHECK da tabela

type Indicador = {
  id: string;
  nome: string;
  descricao: string | null;
  formula: string | null;
  area_id: string;
  criticidade: string | null;
  frequencia: string | null;
  freq_recertificacao: string | null;
  status: string;
  revisao: number;
  ativo: number;
};

// Objetivo e Dashboard de origem saíram da tela em 14/12/2026 (as colunas seguem no banco, sem uso).
const CAMPOS = `i.id, i.nome, i.descricao, i.formula, i.area_id, a.nome AS area_nome, i.categoria, i.classificacao, i.criticidade, i.frequencia, i.freq_recertificacao, i.status, (${grupoStatus('i.status')}) AS status_grupo,
  (SELECT COUNT(*) FROM indicador_dado x JOIN dado d ON d.id = x.dado_id WHERE x.indicador_id = i.id AND d.ativo = 1) AS n_dados,
  (SELECT GROUP_CONCAT(ac.nome, ', ') FROM indicador_consumidor ic JOIN area ac ON ac.id = ic.area_id WHERE ic.indicador_id = i.id) AS consumidores_nomes,
  (SELECT json_group_array(ic.area_id) FROM indicador_consumidor ic WHERE ic.indicador_id = i.id AND ic.area_id IS NOT NULL) AS consumidores_areas,
  i.revisao, i.ativo, i.criado_em, i.atualizado_em`;
const SELECT = `SELECT ${CAMPOS} FROM indicador i LEFT JOIN area a ON a.id = i.area_id`;
/** consumidores_areas vem do banco como texto JSON; a API devolve a lista. */
const saida = (i: Record<string, unknown> | null) => i && { ...i, consumidores_areas: JSON.parse(String(i.consumidores_areas ?? '[]')) };

const podeEscrever = (u: Usuario, areaId: string) => temPerfil(u, PERFIS_ESCRITA, areaId);

/** Lê e valida os campos editáveis do corpo. */
async function lerCampos(db: D1Database, b: Record<string, unknown>) {
  const areaId = texto(b.area_id, 'area_id', { obrigatorio: true, max: 64 }) as string;
  const area = await db.prepare('SELECT ativo FROM area WHERE id = ?').bind(areaId).first<{ ativo: number }>();
  if (!area?.ativo) throw invalido('area_invalida');
  const freq = await itemDeLista(db, 'freq_recertificacao', b.freq_recertificacao, 'freq_recertificacao');
  if (freq && !FREQ_RECERTIFICACAO.includes(freq)) throw invalido('freq_recertificacao_invalido');
  return {
    nome: texto(b.nome, 'nome', { obrigatorio: true, max: 150 }) as string,
    area_id: areaId,
    descricao: texto(b.descricao, 'descricao', { max: 2000 }),
    formula: texto(b.formula, 'formula', { max: 2000 }),
    categoria: await itemDeLista(db, 'categoria_informacao', b.categoria, 'categoria'),
    classificacao: await itemDeLista(db, 'classificacao_informacao', b.classificacao, 'classificacao'),
    criticidade: await itemDeLista(db, 'criticidade', b.criticidade, 'criticidade'),
    frequencia: await itemDeLista(db, 'frequencia', b.frequencia, 'frequencia'),
    freq_recertificacao: freq,
  };
}

/** Áreas consumidoras (campo consumidores_areas): ausente = não mexe; lista = substitui. Só áreas ativas, sem repetir. */
async function lerAreasConsumidoras(db: D1Database, v: unknown): Promise<string[] | undefined> {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length > 200 || v.some((x) => typeof x !== 'string' || !x || x.length > 64)) throw invalido('consumidores_areas_invalido');
  const ids = [...new Set(v as string[])];
  for (const id of ids) {
    if (!(await db.prepare('SELECT ativo FROM area WHERE id = ?').bind(id).first<{ ativo: number }>())?.ativo) throw invalido('area_consumidora_invalida');
  }
  return ids;
}

/** Comandos que deixam as áreas consumidoras iguais a `novas`, com auditoria do que mudou. */
async function gravarAreasConsumidoras(db: D1Database, autor: string, id: string, novas: string[] | undefined) {
  if (!novas) return [];
  const { results } = await db.prepare('SELECT area_id FROM indicador_consumidor WHERE indicador_id = ? AND area_id IS NOT NULL').bind(id).all<{ area_id: string }>();
  const atuais = results.map((r) => r.area_id);
  const ops: D1PreparedStatement[] = [];
  for (const a of atuais.filter((x) => !novas.includes(x))) {
    ops.push(
      db.prepare('DELETE FROM indicador_consumidor WHERE indicador_id = ? AND area_id = ?').bind(id, a),
      auditar(db, autor, 'EXCLUSAO', 'INDICADOR_CONSUMIDOR', id, { indicador_id: id, area_id: a }, null),
    );
  }
  for (const a of novas.filter((x) => !atuais.includes(x))) {
    ops.push(
      db.prepare('INSERT INTO indicador_consumidor (indicador_id, area_id) VALUES (?, ?)').bind(id, a),
      auditar(db, autor, 'INCLUSAO', 'INDICADOR_CONSUMIDOR', id, null, { indicador_id: id, area_id: a }),
    );
  }
  return ops;
}

async function nomeLivre(db: D1Database, areaId: string, nome: string, ignorar = '') {
  const { results } = await db
    .prepare('SELECT nome FROM indicador WHERE area_id = ? AND id <> ?')
    .bind(areaId, ignorar)
    .all<{ nome: string }>();
  if (results.some((i) => chaveNome(i.nome) === chaveNome(nome))) throw conflito('nome_duplicado_na_area');
}

/**
 * O que falta para submeter a informação: ≥1 dado ativo (RN-IND-005, se exigido em Configurações) e alguém para aprovar.
 * Desde 14/12/2026 a informação não tem responsáveis próprios: aprova quem tem o perfil Dono na área dela (ou global).
 */
export async function pendenciasIndicador(db: D1Database, id: string): Promise<string[]> {
  const ind = await db.prepare('SELECT area_id FROM indicador WHERE id = ?').bind(id).first<{ area_id: string }>();
  if (!ind) throw naoEncontrado();
  const dados = await db
    .prepare('SELECT COUNT(*) AS n FROM indicador_dado x JOIN dado d ON d.id = x.dado_id WHERE x.indicador_id = ? AND d.ativo = 1')
    .bind(id)
    .first<{ n: number }>();
  const cfg = await lerParametros(db);
  const faltam: string[] = [];
  if (!dados?.n && cfg.exigir_vinculo) faltam.push('dados');
  if (!(await existeDonoDaArea(db, ind.area_id))) faltam.push('dono_area');
  return faltam;
}

/** Há pessoa ativa com perfil Dono na área (ou Dono global)? */
export async function existeDonoDaArea(db: D1Database, areaId: string) {
  return Boolean(
    await db
      .prepare("SELECT 1 FROM pessoa_perfil pp JOIN pessoa p ON p.id = pp.pessoa_id AND p.ativo = 1 WHERE pp.perfil = 'DONO' AND (pp.area_id IS NULL OR pp.area_id = ?)")
      .bind(areaId)
      .first(),
  );
}

type Campos = Awaited<ReturnType<typeof lerCampos>> & { consumidores_areas?: string[] };

/** Inclusão em Rascunho: usada pelo POST e pela importação Excel (Etapa 12, #28). */
export const inclusaoIndicador = {
  /** Valida os campos, a permissão na área e o nome livre; erro vira ErroValidacao. */
  async validar(db: D1Database, usuario: Usuario, b: Record<string, unknown>): Promise<Campos> {
    const campos = await lerCampos(db, b);
    if (!podeEscrever(usuario, campos.area_id)) throw negado();
    await nomeLivre(db, campos.area_id, campos.nome);
    const consumidores_areas = await lerAreasConsumidoras(db, b.consumidores_areas);
    return consumidores_areas ? { ...campos, consumidores_areas } : campos;
  },
  comandos: (db: D1Database, autor: string, id: string, { consumidores_areas = [], ...campos }: Campos) => [
    db
      .prepare(
        'INSERT INTO indicador (id, nome, area_id, descricao, formula, categoria, classificacao, criticidade, frequencia, freq_recertificacao, criado_por, atualizado_por) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(id, campos.nome, campos.area_id, campos.descricao, campos.formula, campos.categoria, campos.classificacao, campos.criticidade, campos.frequencia, campos.freq_recertificacao, autor, autor),
    auditar(db, autor, 'INCLUSAO', 'INDICADOR', id, null, { id, ...campos, status: 'RASCUNHO' }),
    ...consumidores_areas.flatMap((a) => [
      db.prepare('INSERT INTO indicador_consumidor (indicador_id, area_id) VALUES (?, ?)').bind(id, a),
      auditar(db, autor, 'INCLUSAO', 'INDICADOR_CONSUMIDOR', id, null, { indicador_id: id, area_id: a }),
    ]),
  ],
};

export function rotasIndicadores() {
  const r = new Hono<AppEnv>();
  r.onError(tratarErro);

  r.get('/', async (c) => {
    const filtros: string[] = [];
    const params: unknown[] = [];
    const area = c.req.query('area_id');
    if (area) {
      filtros.push('i.area_id = ?');
      params.push(area);
    }
    // RF-IND-003: indicadores consumidos por uma área.
    const consumidora = c.req.query('consumidor_area_id');
    if (consumidora) {
      filtros.push('EXISTS (SELECT 1 FROM indicador_consumidor ic WHERE ic.indicador_id = i.id AND ic.area_id = ?)');
      params.push(consumidora);
    }
    const equipeConsumidora = c.req.query('consumidor_equipe_id');
    if (equipeConsumidora) {
      filtros.push('EXISTS (SELECT 1 FROM indicador_consumidor ic WHERE ic.indicador_id = i.id AND ic.equipe_id = ?)');
      params.push(equipeConsumidora);
    }
    // RF-DAD-002: indicadores que usam um dado.
    const dado = c.req.query('dado_id');
    if (dado) {
      filtros.push('EXISTS (SELECT 1 FROM indicador_dado x WHERE x.indicador_id = i.id AND x.dado_id = ?)');
      params.push(dado);
    }
    // Status agrupado da tela (Etapa 7): RASCUNHO, EM_VALIDACAO, DEVOLVIDO ou VALIDADA.
    const status = c.req.query('status');
    if (status) {
      if (!(GRUPOS as readonly string[]).includes(status)) throw invalido('status_invalido');
      filtros.push(`(${grupoStatus('i.status')}) = ?`);
      params.push(status);
    }
    // Padrão: só ativos. ?ativo=todos inclui inativos.
    if (c.req.query('ativo') !== 'todos') filtros.push('i.ativo = 1');
    const q = c.req.query('q')?.trim();
    if (q) {
      filtros.push("(i.nome LIKE ? ESCAPE '\\' OR i.descricao LIKE ? ESCAPE '\\')");
      const like = `%${q.slice(0, 100).replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      params.push(like, like);
    }
    const sql = `${SELECT}${filtros.length ? ` WHERE ${filtros.join(' AND ')}` : ''} ORDER BY i.nome COLLATE NOCASE LIMIT 500`;
    const { results } = await c.env.DB.prepare(sql).bind(...params).all();
    return c.json(results.map(saida));
  });

  // Opções do filtro Consumidor da lista: só as áreas que consomem alguma informação.
  r.get('/filtros', async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT DISTINCT 'AREA' AS tipo, ic.area_id AS id, a.nome
       FROM indicador_consumidor ic JOIN area a ON a.id = ic.area_id
       ORDER BY a.nome COLLATE NOCASE`,
    ).all();
    return c.json({ consumidores: results });
  });

  const lerSaida = async (db: D1Database, id: string) => saida(await db.prepare(`${SELECT} WHERE i.id = ?`).bind(id).first());

  r.get('/:id', async (c) => {
    const i = await lerSaida(c.env.DB, c.req.param('id'));
    if (!i) throw naoEncontrado();
    return c.json(i);
  });

  r.post('/', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const campos = await inclusaoIndicador.validar(db, usuario, await corpo(c.req.raw));
    const id = crypto.randomUUID();
    await db.batch(inclusaoIndicador.comandos(db, usuario.id, id, campos));
    return c.json(await lerSaida(db, id), 201);
  });

  r.put('/:id', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const antes = await db.prepare('SELECT * FROM indicador WHERE id = ?').bind(c.req.param('id')).first<Indicador>();
    if (!antes) throw naoEncontrado();
    // Precisa poder escrever na área atual e, se mudar, na nova área.
    if (!podeEscrever(usuario, antes.area_id)) return c.json({ erro: 'acesso_negado' }, 403);
    const b = await corpo(c.req.raw);
    const campos = await lerCampos(db, b);
    if (!podeEscrever(usuario, campos.area_id)) return c.json({ erro: 'acesso_negado' }, 403);
    if (!EDITAVEL.includes(antes.status)) throw conflito('indicador_em_fluxo');
    await nomeLivre(db, campos.area_id, campos.nome, antes.id);
    const consumidores = await lerAreasConsumidoras(db, b.consumidores_areas);
    const ativo = b.ativo === undefined ? antes.ativo : b.ativo ? 1 : 0;
    await db.batch([
      db
        .prepare(
          "UPDATE indicador SET nome = ?, area_id = ?, descricao = ?, formula = ?, categoria = ?, classificacao = ?, criticidade = ?, frequencia = ?, freq_recertificacao = ?, ativo = ?, atualizado_por = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?",
        )
        .bind(campos.nome, campos.area_id, campos.descricao, campos.formula, campos.categoria, campos.classificacao, campos.criticidade, campos.frequencia, campos.freq_recertificacao, ativo, usuario.id, antes.id),
      auditar(db, usuario.id, antes.ativo && !ativo ? 'EXCLUSAO' : 'ALTERACAO', 'INDICADOR', antes.id, antes, { ...antes, ...campos, ativo }),
      ...(await gravarAreasConsumidoras(db, usuario.id, antes.id, consumidores)),
    ]);
    return c.json(await lerSaida(db, antes.id));
  });

  /** Carrega o indicador para alterar vínculos: existe, quem pede pode escrever e está editável. */
  async function paraEscrita(db: D1Database, usuario: Usuario, id: string) {
    const ind = await db.prepare('SELECT * FROM indicador WHERE id = ?').bind(id).first<Indicador>();
    if (!ind) throw naoEncontrado();
    if (!podeEscrever(usuario, ind.area_id)) throw negado();
    if (!EDITAVEL.includes(ind.status)) throw conflito('indicador_em_fluxo');
    return ind;
  }

  // ===== Consumidores (#16, RF-IND-003) =====
  // Desde 14/12/2026: só as áreas que usam ou recebem a informação, gravadas junto com o cadastro
  // (campo consumidores_areas no POST/PUT). Sem finalidade, forma de consumo nem equipe/grupo.
  r.get('/:id/consumidores', async (c) => {
    const db = c.env.DB;
    if (!(await db.prepare('SELECT 1 FROM indicador WHERE id = ?').bind(c.req.param('id')).first())) throw naoEncontrado();
    const { results } = await db
      .prepare('SELECT ic.area_id, a.nome AS area_nome FROM indicador_consumidor ic JOIN area a ON a.id = ic.area_id WHERE ic.indicador_id = ? ORDER BY a.nome COLLATE NOCASE')
      .bind(c.req.param('id'))
      .all();
    return c.json(results);
  });

  r.get('/:id/pendencias', async (c) => c.json({ pendencias: await pendenciasIndicador(c.env.DB, c.req.param('id')) }));

  // ===== Dados que compõem o indicador (#15, RF-IND-002) =====
  const SELECT_DADO =
    'SELECT d.id, d.nome, d.area_id, a.nome AS area_nome, d.criticidade, d.lgpd, d.status, d.ativo FROM indicador_dado x JOIN dado d ON d.id = x.dado_id LEFT JOIN area a ON a.id = d.area_id';

  r.get('/:id/dados', async (c) => {
    const db = c.env.DB;
    if (!(await db.prepare('SELECT 1 FROM indicador WHERE id = ?').bind(c.req.param('id')).first())) throw naoEncontrado();
    const { results } = await db.prepare(`${SELECT_DADO} WHERE x.indicador_id = ? ORDER BY d.nome COLLATE NOCASE`).bind(c.req.param('id')).all();
    return c.json(results);
  });

  r.post('/:id/dados', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const ind = await paraEscrita(db, usuario, c.req.param('id'));
    const dadoId = texto((await corpo(c.req.raw)).dado_id, 'dado_id', { obrigatorio: true, max: 64 }) as string;
    const dado = await db.prepare('SELECT ativo FROM dado WHERE id = ?').bind(dadoId).first<{ ativo: number }>();
    if (!dado?.ativo) throw invalido('dado_invalido');
    if (await db.prepare('SELECT 1 FROM indicador_dado WHERE indicador_id = ? AND dado_id = ?').bind(ind.id, dadoId).first()) throw conflito('dado_ja_vinculado');
    const vinculo = { indicador_id: ind.id, dado_id: dadoId };
    await db.batch([
      db.prepare('INSERT INTO indicador_dado (indicador_id, dado_id) VALUES (?, ?)').bind(ind.id, dadoId),
      auditar(db, usuario.id, 'INCLUSAO', 'INDICADOR_DADO', ind.id, null, vinculo),
    ]);
    return c.json(await db.prepare(`${SELECT_DADO} WHERE x.indicador_id = ? AND x.dado_id = ?`).bind(ind.id, dadoId).first(), 201);
  });

  r.delete('/:id/dados/:dado', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const ind = await paraEscrita(db, usuario, c.req.param('id'));
    const vinculo = { indicador_id: ind.id, dado_id: c.req.param('dado') };
    if (!(await db.prepare('SELECT 1 FROM indicador_dado WHERE indicador_id = ? AND dado_id = ?').bind(ind.id, vinculo.dado_id).first())) throw naoEncontrado();
    await db.batch([
      db.prepare('DELETE FROM indicador_dado WHERE indicador_id = ? AND dado_id = ?').bind(ind.id, vinculo.dado_id),
      auditar(db, usuario.id, 'EXCLUSAO', 'INDICADOR_DADO', ind.id, vinculo, null),
    ]);
    return c.body(null, 204);
  });

  // Planilhas (vínculo simples, #23).
  rotasVinculos(r, 'INDICADOR');

  return r;
}
