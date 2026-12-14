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
  objetivo: string | null;
  formula: string | null;
  area_id: string;
  criticidade: string | null;
  frequencia: string | null;
  freq_recertificacao: string | null;
  relatorio_origem_id: string | null;
  status: string;
  revisao: number;
  ativo: number;
};

const CAMPOS = `i.id, i.nome, i.descricao, i.objetivo, i.formula, i.area_id, a.nome AS area_nome, i.criticidade, i.frequencia, i.freq_recertificacao, i.relatorio_origem_id, r.nome AS relatorio_origem_nome, i.status, (${grupoStatus('i.status')}) AS status_grupo,
  (SELECT COUNT(*) FROM indicador_dado x JOIN dado d ON d.id = x.dado_id WHERE x.indicador_id = i.id AND d.ativo = 1) AS n_dados,
  (SELECT GROUP_CONCAT(COALESCE(ac.nome, ec.nome), ', ') FROM indicador_consumidor ic LEFT JOIN area ac ON ac.id = ic.area_id LEFT JOIN equipe ec ON ec.id = ic.equipe_id WHERE ic.indicador_id = i.id) AS consumidores_nomes, i.revisao, i.ativo, i.criado_em, i.atualizado_em`;
const SELECT = `SELECT ${CAMPOS} FROM indicador i LEFT JOIN area a ON a.id = i.area_id LEFT JOIN relatorio r ON r.id = i.relatorio_origem_id`;

const podeEscrever = (u: Usuario, areaId: string) => temPerfil(u, PERFIS_ESCRITA, areaId);

/** Lê e valida os campos editáveis do corpo. */
async function lerCampos(db: D1Database, b: Record<string, unknown>) {
  const areaId = texto(b.area_id, 'area_id', { obrigatorio: true, max: 64 }) as string;
  const area = await db.prepare('SELECT ativo FROM area WHERE id = ?').bind(areaId).first<{ ativo: number }>();
  if (!area?.ativo) throw invalido('area_invalida');
  const freq = await itemDeLista(db, 'freq_recertificacao', b.freq_recertificacao, 'freq_recertificacao');
  if (freq && !FREQ_RECERTIFICACAO.includes(freq)) throw invalido('freq_recertificacao_invalido');
  // Dashboard de origem (#22): onde a informação é apresentada oficialmente; precisa estar ativo.
  const origem = texto(b.relatorio_origem_id, 'relatorio_origem_id', { max: 64 });
  if (origem && !(await db.prepare('SELECT ativo FROM relatorio WHERE id = ?').bind(origem).first<{ ativo: number }>())?.ativo)
    throw invalido('relatorio_invalido');
  return {
    nome: texto(b.nome, 'nome', { obrigatorio: true, max: 150 }) as string,
    area_id: areaId,
    descricao: texto(b.descricao, 'descricao', { max: 2000 }),
    objetivo: texto(b.objetivo, 'objetivo', { max: 2000 }),
    formula: texto(b.formula, 'formula', { max: 2000 }),
    criticidade: await itemDeLista(db, 'criticidade', b.criticidade, 'criticidade'),
    frequencia: await itemDeLista(db, 'frequencia', b.frequencia, 'frequencia'),
    freq_recertificacao: freq,
    relatorio_origem_id: origem,
  };
}

async function nomeLivre(db: D1Database, areaId: string, nome: string, ignorar = '') {
  const { results } = await db
    .prepare('SELECT nome FROM indicador WHERE area_id = ? AND id <> ?')
    .bind(areaId, ignorar)
    .all<{ nome: string }>();
  if (results.some((i) => chaveNome(i.nome) === chaveNome(nome))) throw conflito('nome_duplicado_na_area');
}

/** O que falta para submeter o indicador: ≥1 responsável de qualquer papel (RN-IND-004, AV-12) e ≥1 dado ativo (RN-IND-005). Usado pelo workflow (#26). */
export async function pendenciasIndicador(db: D1Database, id: string): Promise<string[]> {
  if (!(await db.prepare('SELECT 1 FROM indicador WHERE id = ?').bind(id).first())) throw naoEncontrado();
  const contar = (sql: string) => db.prepare(sql).bind(id).first<{ n: number }>().then((r) => r?.n ?? 0);
  const resp = await contar("SELECT COUNT(*) AS n FROM ativo_responsavel WHERE tipo_ativo = 'INDICADOR' AND ativo_id = ?");
  const dados = await contar('SELECT COUNT(*) AS n FROM indicador_dado x JOIN dado d ON d.id = x.dado_id WHERE x.indicador_id = ? AND d.ativo = 1');
  const cfg = await lerParametros(db);
  const faltam: string[] = [];
  if (!resp) faltam.push('responsavel');
  if (!dados && cfg.exigir_vinculo) faltam.push('dados');
  if (cfg.exigir_tecnico && !(await db.prepare("SELECT 1 FROM ativo_responsavel WHERE tipo_ativo = 'INDICADOR' AND ativo_id = ? AND papel = 'TECNICO'").bind(id).first())) faltam.push('tecnico');
  return faltam;
}

/** Inclusão em Rascunho: usada pelo POST e pela importação Excel (Etapa 12, #28). */
export const inclusaoIndicador = {
  /** Valida os campos, a permissão na área e o nome livre; erro vira ErroValidacao. */
  async validar(db: D1Database, usuario: Usuario, b: Record<string, unknown>) {
    const campos = await lerCampos(db, b);
    if (!podeEscrever(usuario, campos.area_id)) throw negado();
    await nomeLivre(db, campos.area_id, campos.nome);
    return campos;
  },
  comandos: (db: D1Database, autor: string, id: string, campos: Awaited<ReturnType<typeof lerCampos>>) => [
    db
      .prepare(
        'INSERT INTO indicador (id, nome, area_id, descricao, objetivo, formula, criticidade, frequencia, freq_recertificacao, relatorio_origem_id, criado_por, atualizado_por) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(id, campos.nome, campos.area_id, campos.descricao, campos.objetivo, campos.formula, campos.criticidade, campos.frequencia, campos.freq_recertificacao, campos.relatorio_origem_id, autor, autor),
    auditar(db, autor, 'INCLUSAO', 'INDICADOR', id, null, { id, ...campos, status: 'RASCUNHO' }),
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
    // Indicadores com um responsável (pessoa ou equipe), em qualquer papel (14/12/2026: filtro na lista de Informações).
    for (const [param, coluna] of [
      ['responsavel_pessoa_id', 'pessoa_id'],
      ['responsavel_equipe_id', 'equipe_id'],
    ] as const) {
      const valor = c.req.query(param);
      if (valor) {
        filtros.push(`EXISTS (SELECT 1 FROM ativo_responsavel ar WHERE ar.tipo_ativo = 'INDICADOR' AND ar.ativo_id = i.id AND ar.${coluna} = ?)`);
        params.push(valor);
      }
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
    return c.json(results);
  });

  // Opções dos filtros Responsável e Consumidor da lista: só quem tem vínculo com alguma informação. Só nomes, sem e-mail.
  r.get('/filtros', async (c) => {
    const db = c.env.DB;
    const [resp, cons] = await Promise.all([
      db
        .prepare(
          `SELECT DISTINCT CASE WHEN ar.equipe_id IS NULL THEN 'PESSOA' ELSE 'EQUIPE' END AS tipo, COALESCE(ar.pessoa_id, ar.equipe_id) AS id, COALESCE(p.nome, e.nome) AS nome
           FROM ativo_responsavel ar LEFT JOIN pessoa p ON p.id = ar.pessoa_id LEFT JOIN equipe e ON e.id = ar.equipe_id
           WHERE ar.tipo_ativo = 'INDICADOR' ORDER BY nome COLLATE NOCASE`,
        )
        .all(),
      db
        .prepare(
          `SELECT DISTINCT CASE WHEN ic.equipe_id IS NULL THEN 'AREA' ELSE 'EQUIPE' END AS tipo, COALESCE(ic.area_id, ic.equipe_id) AS id, COALESCE(a.nome, e.nome) AS nome
           FROM indicador_consumidor ic LEFT JOIN area a ON a.id = ic.area_id LEFT JOIN equipe e ON e.id = ic.equipe_id
           ORDER BY nome COLLATE NOCASE`,
        )
        .all(),
    ]);
    return c.json({ responsaveis: resp.results, consumidores: cons.results });
  });

  r.get('/:id', async (c) => {
    const i = await c.env.DB.prepare(`${SELECT} WHERE i.id = ?`).bind(c.req.param('id')).first();
    if (!i) throw naoEncontrado();
    return c.json(i);
  });

  r.post('/', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const campos = await inclusaoIndicador.validar(db, usuario, await corpo(c.req.raw));
    const id = crypto.randomUUID();
    await db.batch(inclusaoIndicador.comandos(db, usuario.id, id, campos));
    return c.json(await db.prepare(`${SELECT} WHERE i.id = ?`).bind(id).first(), 201);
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
    const ativo = b.ativo === undefined ? antes.ativo : b.ativo ? 1 : 0;
    await db.batch([
      db
        .prepare(
          "UPDATE indicador SET nome = ?, area_id = ?, descricao = ?, objetivo = ?, formula = ?, criticidade = ?, frequencia = ?, freq_recertificacao = ?, relatorio_origem_id = ?, ativo = ?, atualizado_por = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?",
        )
        .bind(campos.nome, campos.area_id, campos.descricao, campos.objetivo, campos.formula, campos.criticidade, campos.frequencia, campos.freq_recertificacao, campos.relatorio_origem_id, ativo, usuario.id, antes.id),
      auditar(db, usuario.id, antes.ativo && !ativo ? 'EXCLUSAO' : 'ALTERACAO', 'INDICADOR', antes.id, antes, { ...antes, ...campos, ativo }),
    ]);
    return c.json(await db.prepare(`${SELECT} WHERE i.id = ?`).bind(antes.id).first());
  });

  // ===== Consumidores (#16, RF-IND-003; Etapa 9) =====
  // Consumidor é uma área ou uma equipe/grupo, uma vez cada por informação (RN-IND-007, índices únicos).
  // Mesma regra de escrita do indicador. Finalidade de uso (texto) e forma de consumo (lista 'forma_consumo').
  const SELECT_CONSUMIDOR = `SELECT ic.area_id, ic.equipe_id, CASE WHEN ic.equipe_id IS NULL THEN 'AREA' ELSE 'EQUIPE' END AS consumidor_tipo,
    COALESCE(ic.area_id, ic.equipe_id) AS consumidor_id, COALESCE(a.nome, e.nome) AS consumidor_nome, a.nome AS area_nome, e.tipo AS equipe_tipo,
    ic.tipo_consumo, ic.frequencia, ic.finalidade, ic.forma_consumo
    FROM indicador_consumidor ic LEFT JOIN area a ON a.id = ic.area_id LEFT JOIN equipe e ON e.id = ic.equipe_id`;

  /** Carrega o indicador para alterar vínculos: existe, quem pede pode escrever e está editável. */
  async function paraEscrita(db: D1Database, usuario: Usuario, id: string) {
    const ind = await db.prepare('SELECT * FROM indicador WHERE id = ?').bind(id).first<Indicador>();
    if (!ind) throw naoEncontrado();
    if (!podeEscrever(usuario, ind.area_id)) throw negado();
    if (!EDITAVEL.includes(ind.status)) throw conflito('indicador_em_fluxo');
    return ind;
  }
  const lerConsumo = async (db: D1Database, b: Record<string, unknown>) => ({
    tipo_consumo: await itemDeLista(db, 'tipo_consumo', b.tipo_consumo, 'tipo_consumo'),
    frequencia: await itemDeLista(db, 'frequencia', b.frequencia, 'frequencia'),
    finalidade: texto(b.finalidade, 'finalidade', { max: 500 }),
    forma_consumo: await itemDeLista(db, 'forma_consumo', b.forma_consumo, 'forma_consumo'),
  });
  type Chave = { coluna: 'area_id' | 'equipe_id'; valor: string };
  const buscarConsumidor = (db: D1Database, id: string, k: Chave) =>
    db.prepare(`SELECT * FROM indicador_consumidor WHERE indicador_id = ? AND ${k.coluna} = ?`).bind(id, k.valor).first();
  const lerConsumidor = (db: D1Database, id: string, k: Chave) =>
    db.prepare(`${SELECT_CONSUMIDOR} WHERE ic.indicador_id = ? AND ic.${k.coluna} = ?`).bind(id, k.valor).first();

  r.get('/:id/consumidores', async (c) => {
    const db = c.env.DB;
    if (!(await db.prepare('SELECT 1 FROM indicador WHERE id = ?').bind(c.req.param('id')).first())) throw naoEncontrado();
    const { results } = await db
      .prepare(`${SELECT_CONSUMIDOR} WHERE ic.indicador_id = ? ORDER BY COALESCE(a.nome, e.nome) COLLATE NOCASE`)
      .bind(c.req.param('id'))
      .all();
    return c.json(results);
  });

  r.post('/:id/consumidores', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const ind = await paraEscrita(db, usuario, c.req.param('id'));
    const b = await corpo(c.req.raw);
    const areaId = texto(b.area_id, 'area_id', { max: 64 });
    const equipeId = texto(b.equipe_id, 'equipe_id', { max: 64 });
    if (!areaId === !equipeId) throw invalido('consumidor_obrigatorio'); // exatamente um dos dois
    const k: Chave = areaId ? { coluna: 'area_id', valor: areaId } : { coluna: 'equipe_id', valor: equipeId as string };
    const alvo = await db.prepare(`SELECT ativo FROM ${areaId ? 'area' : 'equipe'} WHERE id = ?`).bind(k.valor).first<{ ativo: number }>();
    if (!alvo?.ativo) throw invalido(areaId ? 'area_invalida' : 'equipe_invalida');
    const consumo = await lerConsumo(db, b);
    if (await buscarConsumidor(db, ind.id, k)) throw conflito(areaId ? 'area_ja_consumidora' : 'equipe_ja_consumidora');
    const vinculo = { indicador_id: ind.id, area_id: areaId, equipe_id: equipeId, ...consumo };
    await db.batch([
      db
        .prepare(
          'INSERT INTO indicador_consumidor (indicador_id, area_id, equipe_id, tipo_consumo, frequencia, finalidade, forma_consumo) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .bind(ind.id, areaId, equipeId, consumo.tipo_consumo, consumo.frequencia, consumo.finalidade, consumo.forma_consumo),
      auditar(db, usuario.id, 'INCLUSAO', 'INDICADOR_CONSUMIDOR', ind.id, null, vinculo),
    ]);
    return c.json(await lerConsumidor(db, ind.id, k), 201);
  });

  /** Alterar e remover: /:id/consumidores/:area (área) e /:id/consumidores/equipe/:equipe. */
  const alterar = (k: (c: Context<AppEnv>) => Chave) => async (c: Context<AppEnv>) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const ind = await paraEscrita(db, usuario, c.req.param('id') ?? '');
    const chave = k(c);
    const antes = await buscarConsumidor(db, ind.id, chave);
    if (!antes) throw naoEncontrado();
    const consumo = await lerConsumo(db, await corpo(c.req.raw));
    await db.batch([
      db
        .prepare(
          `UPDATE indicador_consumidor SET tipo_consumo = ?, frequencia = ?, finalidade = ?, forma_consumo = ? WHERE indicador_id = ? AND ${chave.coluna} = ?`,
        )
        .bind(consumo.tipo_consumo, consumo.frequencia, consumo.finalidade, consumo.forma_consumo, ind.id, chave.valor),
      auditar(db, usuario.id, 'ALTERACAO', 'INDICADOR_CONSUMIDOR', ind.id, antes, { ...antes, ...consumo }),
    ]);
    return c.json(await lerConsumidor(db, ind.id, chave));
  };
  const remover = (k: (c: Context<AppEnv>) => Chave) => async (c: Context<AppEnv>) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const ind = await paraEscrita(db, usuario, c.req.param('id') ?? '');
    const chave = k(c);
    const antes = await buscarConsumidor(db, ind.id, chave);
    if (!antes) throw naoEncontrado();
    await db.batch([
      db.prepare(`DELETE FROM indicador_consumidor WHERE indicador_id = ? AND ${chave.coluna} = ?`).bind(ind.id, chave.valor),
      auditar(db, usuario.id, 'EXCLUSAO', 'INDICADOR_CONSUMIDOR', ind.id, antes, null),
    ]);
    return c.body(null, 204);
  };
  const porEquipe = (c: Context<AppEnv>): Chave => ({ coluna: 'equipe_id', valor: c.req.param('equipe') ?? '' });
  const porArea = (c: Context<AppEnv>): Chave => ({ coluna: 'area_id', valor: c.req.param('area') ?? '' });
  r.put('/:id/consumidores/equipe/:equipe', alterar(porEquipe));
  r.delete('/:id/consumidores/equipe/:equipe', remover(porEquipe));
  r.put('/:id/consumidores/:area', alterar(porArea));
  r.delete('/:id/consumidores/:area', remover(porArea));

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
