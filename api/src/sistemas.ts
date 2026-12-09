import { Hono } from 'hono';
import { temPerfil } from './auth';
import { alterarVinculo, dadosDoSistema, incluirVinculo, lerPapel, removerVinculo } from './dado-sistema';
import { PERFIS_ESCRITA } from './indicadores';
import { rotasVinculos } from './vinculos';
import type { AppEnv, Usuario } from './tipos';
import { auditar, chaveNome, conflito, corpo, invalido, itemDeLista, naoEncontrado, negado, texto, tratarErro } from './validacao';

/**
 * Sistemas (#19, RF-SIS-001). Mesmas regras do Indicador e do Dado:
 * - Consulta: qualquer usuário autenticado.
 * - Cadastro/edição: Curador, Dono ou Entrevistador da área proprietária (ou global) e Admin.
 * - Nome único por área proprietária (AV-26, decidido em 08/12/2026), sem diferenciar maiúsculas/acentos de caixa.
 * - Área proprietária obrigatória já no rascunho (RN-SIS-002); Responsável Técnico exigido na submissão
 *   (RN-SIS-001, AV-08), conferido por `pendenciasSistema`. O workflow também exige Dono (quem aprova).
 * - Edição só em RASCUNHO/DEVOLVIDO; sem exclusão (inativar).
 * - Dados do sistema (origem/destino/consumo, fonte oficial) em dado_sistema (#20), mantidos aqui e na ficha do dado.
 */

const EDITAVEL = ['RASCUNHO', 'DEVOLVIDO'];
const FREQ_RECERTIFICACAO = ['TRIMESTRAL', 'SEMESTRAL', 'ANUAL']; // CHECK da tabela

/** Campo do corpo → lista controlada que o valida. */
export const CLASSIFICACAO = {
  categoria: 'categoria_sistema',
  criticidade: 'criticidade',
  ciclo_vida: 'ciclo_vida',
  freq_recertificacao: 'freq_recertificacao',
} as const;
const COLUNAS = ['nome', 'area_id', 'fabricante', 'finalidade', ...Object.keys(CLASSIFICACAO)] as const;

type Sistema = { id: string; nome: string; area_id: string; status: string; ativo: number } & Record<string, unknown>;

const SELECT = `SELECT s.id, s.nome, s.fabricante, s.finalidade, s.area_id, a.nome AS area_nome, ${Object.keys(CLASSIFICACAO)
  .map((k) => `s.${k}`)
  .join(', ')}, s.status, s.revisao, s.ativo, s.criado_em, s.atualizado_em FROM sistema s LEFT JOIN area a ON a.id = s.area_id`;

const podeEscrever = (u: Usuario, areaId: string) => temPerfil(u, PERFIS_ESCRITA, areaId);
const buscar = (db: D1Database, id: string) => db.prepare(`${SELECT} WHERE s.id = ?`).bind(id).first();

async function lerCampos(db: D1Database, b: Record<string, unknown>) {
  const areaId = texto(b.area_id, 'area_id', { obrigatorio: true, max: 64 }) as string;
  const area = await db.prepare('SELECT ativo FROM area WHERE id = ?').bind(areaId).first<{ ativo: number }>();
  if (!area?.ativo) throw invalido('area_invalida');
  const campos: Record<string, string | null> = {
    nome: texto(b.nome, 'nome', { obrigatorio: true, max: 150 }),
    area_id: areaId,
    fabricante: texto(b.fabricante, 'fabricante', { max: 150 }),
    finalidade: texto(b.finalidade, 'finalidade', { max: 2000 }),
  };
  for (const [k, lista] of Object.entries(CLASSIFICACAO)) campos[k] = await itemDeLista(db, lista, b[k], k);
  if (campos.freq_recertificacao && !FREQ_RECERTIFICACAO.includes(campos.freq_recertificacao)) throw invalido('freq_recertificacao_invalido');
  return campos as Record<(typeof COLUNAS)[number], string | null> & { nome: string; area_id: string };
}

async function nomeLivre(db: D1Database, areaId: string, nome: string, ignorar = '') {
  const { results } = await db.prepare('SELECT nome FROM sistema WHERE area_id = ? AND id <> ?').bind(areaId, ignorar).all<{ nome: string }>();
  if (results.some((s) => chaveNome(s.nome) === chaveNome(nome))) throw conflito('nome_duplicado_na_area');
}

/** O que falta para submeter o sistema (RN-SIS-001): Responsável Técnico. Usado pelo workflow (#26). */
export async function pendenciasSistema(db: D1Database, id: string): Promise<string[]> {
  if (!(await db.prepare('SELECT 1 FROM sistema WHERE id = ?').bind(id).first())) throw naoEncontrado();
  const tecnico = await db.prepare("SELECT 1 FROM ativo_responsavel WHERE tipo_ativo = 'SISTEMA' AND ativo_id = ? AND papel = 'TECNICO'").bind(id).first();
  return tecnico ? [] : ['tecnico'];
}

/** Sistema existente, editável e na área de escrita do usuário (cadastro e vínculos). */
export async function sistemaParaEscrita(db: D1Database, usuario: Usuario, id: string) {
  const s = await db.prepare('SELECT * FROM sistema WHERE id = ?').bind(id).first<Sistema>();
  if (!s) throw naoEncontrado();
  if (!podeEscrever(usuario, s.area_id)) throw negado();
  if (!EDITAVEL.includes(s.status)) throw conflito('sistema_em_fluxo');
  return s;
}

/** Inclusão em Rascunho: usada pelo POST e pela importação Excel (Etapa 12, #28). */
export const inclusaoSistema = {
  /** Valida os campos, a permissão na área e o nome livre; erro vira ErroValidacao. */
  async validar(db: D1Database, usuario: Usuario, b: Record<string, unknown>) {
    const campos = await lerCampos(db, b);
    if (!podeEscrever(usuario, campos.area_id)) throw negado();
    await nomeLivre(db, campos.area_id, campos.nome);
    return campos;
  },
  comandos: (db: D1Database, autor: string, id: string, campos: Awaited<ReturnType<typeof lerCampos>>) => [
    db
      .prepare(`INSERT INTO sistema (id, ${COLUNAS.join(', ')}, criado_por, atualizado_por) VALUES (?, ${COLUNAS.map(() => '?').join(', ')}, ?, ?)`)
      .bind(id, ...COLUNAS.map((k) => campos[k]), autor, autor),
    auditar(db, autor, 'INCLUSAO', 'SISTEMA', id, null, { id, ...campos, status: 'RASCUNHO' }),
  ],
};

export function rotasSistemas() {
  const r = new Hono<AppEnv>();
  r.onError(tratarErro);

  r.get('/', async (c) => {
    const filtros: string[] = [];
    const params: unknown[] = [];
    for (const k of ['area_id', 'categoria', 'criticidade', 'ciclo_vida'] as const) {
      const v = c.req.query(k);
      if (v) {
        filtros.push(`s.${k} = ?`);
        params.push(v);
      }
    }
    // RF-SIS-002: sistemas ligados a um dado.
    const dado = c.req.query('dado_id');
    if (dado) {
      filtros.push('EXISTS (SELECT 1 FROM dado_sistema x WHERE x.sistema_id = s.id AND x.dado_id = ?)');
      params.push(dado);
    }
    if (c.req.query('ativo') !== 'todos') filtros.push('s.ativo = 1');
    const q = c.req.query('q')?.trim();
    if (q) {
      filtros.push("(s.nome LIKE ? ESCAPE '\\' OR s.fabricante LIKE ? ESCAPE '\\' OR s.finalidade LIKE ? ESCAPE '\\')");
      const like = `%${q.slice(0, 100).replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      params.push(like, like, like);
    }
    const sql = `${SELECT}${filtros.length ? ` WHERE ${filtros.join(' AND ')}` : ''} ORDER BY s.nome COLLATE NOCASE LIMIT 500`;
    const { results } = await c.env.DB.prepare(sql).bind(...params).all();
    return c.json(results);
  });

  r.get('/:id', async (c) => {
    const s = await buscar(c.env.DB, c.req.param('id'));
    if (!s) throw naoEncontrado();
    return c.json(s);
  });

  r.get('/:id/pendencias', async (c) => c.json({ pendencias: await pendenciasSistema(c.env.DB, c.req.param('id')) }));

  r.post('/', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const campos = await inclusaoSistema.validar(db, usuario, await corpo(c.req.raw));
    const id = crypto.randomUUID();
    await db.batch(inclusaoSistema.comandos(db, usuario.id, id, campos));
    return c.json(await buscar(db, id), 201);
  });

  r.put('/:id', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const antes = await db.prepare('SELECT * FROM sistema WHERE id = ?').bind(c.req.param('id')).first<Sistema>();
    if (!antes) throw naoEncontrado();
    // Precisa poder escrever na área atual e, se mudar, na nova área.
    if (!podeEscrever(usuario, antes.area_id)) throw negado();
    const b = await corpo(c.req.raw);
    const campos = await lerCampos(db, b);
    if (!podeEscrever(usuario, campos.area_id)) throw negado();
    if (!EDITAVEL.includes(antes.status)) throw conflito('sistema_em_fluxo');
    await nomeLivre(db, campos.area_id, campos.nome, antes.id);
    const ativo = b.ativo === undefined ? antes.ativo : b.ativo ? 1 : 0;
    await db.batch([
      db
        .prepare(
          `UPDATE sistema SET ${COLUNAS.map((k) => `${k} = ?`).join(', ')}, ativo = ?, atualizado_por = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
        )
        .bind(...COLUNAS.map((k) => campos[k]), ativo, usuario.id, antes.id),
      auditar(db, usuario.id, antes.ativo && !ativo ? 'EXCLUSAO' : 'ALTERACAO', 'SISTEMA', antes.id, antes, { ...antes, ...campos, ativo }),
    ]);
    return c.json(await buscar(db, antes.id));
  });

  // ===== Dados do sistema (#20, RF-SIS-002) =====
  r.get('/:id/dados', async (c) => {
    const db = c.env.DB;
    if (!(await db.prepare('SELECT 1 FROM sistema WHERE id = ?').bind(c.req.param('id')).first())) throw naoEncontrado();
    return c.json(await dadosDoSistema(db, c.req.param('id')));
  });

  r.post('/:id/dados', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const s = await sistemaParaEscrita(db, usuario, c.req.param('id'));
    const b = await corpo(c.req.raw);
    const dadoId = texto(b.dado_id, 'dado_id', { obrigatorio: true, max: 64 }) as string;
    return c.json(await incluirVinculo(db, usuario.id, dadoId, s.id, b), 201);
  });

  r.put('/:id/dados/:dado/:papel', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const s = await sistemaParaEscrita(db, usuario, c.req.param('id'));
    const chave = { dado_id: c.req.param('dado'), sistema_id: s.id, papel: lerPapel(c.req.param('papel')) };
    return c.json(await alterarVinculo(db, usuario.id, chave, await corpo(c.req.raw)));
  });

  r.delete('/:id/dados/:dado/:papel', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const s = await sistemaParaEscrita(db, usuario, c.req.param('id'));
    await removerVinculo(db, usuario.id, { dado_id: c.req.param('dado'), sistema_id: s.id, papel: lerPapel(c.req.param('papel')) });
    return c.body(null, 204);
  });

  // ===== Módulos do sistema (Etapa 8) =====
  r.get('/:id/modulos', async (c) => {
    const db = c.env.DB;
    if (!(await db.prepare('SELECT 1 FROM sistema WHERE id = ?').bind(c.req.param('id')).first())) throw naoEncontrado();
    const { results } = await db
      .prepare(
        `SELECT m.id, m.nome, (SELECT COUNT(*) FROM dado_sistema x WHERE x.modulo_id = m.id) AS n_vinculos
         FROM sistema_modulo m WHERE m.sistema_id = ? ORDER BY m.nome COLLATE NOCASE`,
      )
      .bind(c.req.param('id'))
      .all();
    return c.json(results);
  });

  r.post('/:id/modulos', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const s = await sistemaParaEscrita(db, usuario, c.req.param('id'));
    const nome = texto((await corpo(c.req.raw)).nome, 'nome', { obrigatorio: true, max: 100 }) as string;
    const { results } = await db.prepare('SELECT nome FROM sistema_modulo WHERE sistema_id = ?').bind(s.id).all<{ nome: string }>();
    if (results.some((m) => chaveNome(m.nome) === chaveNome(nome))) throw conflito('modulo_duplicado');
    const m = { id: crypto.randomUUID(), sistema_id: s.id, nome };
    await db.batch([
      db.prepare('INSERT INTO sistema_modulo (id, sistema_id, nome) VALUES (?, ?, ?)').bind(m.id, m.sistema_id, m.nome),
      auditar(db, usuario.id, 'INCLUSAO', 'SISTEMA_MODULO', s.id, null, m),
    ]);
    return c.json(m, 201);
  });

  r.delete('/:id/modulos/:modulo', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const s = await sistemaParaEscrita(db, usuario, c.req.param('id'));
    const m = await db.prepare('SELECT id, sistema_id, nome FROM sistema_modulo WHERE id = ? AND sistema_id = ?').bind(c.req.param('modulo'), s.id).first<{ id: string }>();
    if (!m) throw naoEncontrado();
    if (await db.prepare('SELECT 1 FROM dado_sistema WHERE modulo_id = ?').bind(m.id).first()) throw conflito('modulo_em_uso');
    await db.batch([db.prepare('DELETE FROM sistema_modulo WHERE id = ?').bind(m.id), auditar(db, usuario.id, 'EXCLUSAO', 'SISTEMA_MODULO', s.id, m, null)]);
    return c.body(null, 204);
  });

  // Planilhas (vínculo simples, #23).
  rotasVinculos(r, 'SISTEMA');

  return r;
}
