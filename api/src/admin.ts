import { Hono } from 'hono';
import { exigirPerfil } from './auth';
import { rotasConfig } from './config';
import { rotaSenhaProvisoria } from './senha';
import { EMAIL, auditar, chaveNome, conflito, corpo, invalido, naoEncontrado, texto, tratarErro } from './validacao';
import { type AppEnv, PERFIS, type Perfil } from './tipos';
import { mudancas } from './workflow';

const ACOES_AUDITORIA = ['INCLUSAO', 'ALTERACAO', 'EXCLUSAO', 'APROVACAO', 'SUBMISSAO', 'DEVOLUCAO', 'PUBLICACAO', 'IMPORTACAO'];

/**
 * Administração (#12): áreas/gerências, pessoas e perfis. Só ADMIN.
 * Toda alteração grava auditoria (antes/depois) na mesma transação.
 * Hierarquia (AV-13): Gerência no topo, sem pai; Área opcionalmente ligada a uma Gerência ativa.
 * Nada é apagado: áreas e pessoas são inativadas.
 */

type Area = { id: string; nome: string; sigla: string | null; tipo: 'GERENCIA' | 'AREA'; parent_id: string | null; ativo: number };
type Pessoa = { id: string; nome: string; email: string | null; cargo: string | null; area_id: string | null; ativo: number; entra_oid: string | null };

const buscarArea = (db: D1Database, id: string) => db.prepare('SELECT * FROM area WHERE id = ?').bind(id).first<Area>();
const buscarPessoa = (db: D1Database, id: string) => db.prepare('SELECT * FROM pessoa WHERE id = ?').bind(id).first<Pessoa>();

async function nomeLivre(db: D1Database, nome: string, ignorar?: string) {
  // NOCASE do SQLite só ignora maiúsculas em ASCII ("Ç" ≠ "ç"); são poucas áreas, então compara aqui.
  const { results } = await db.prepare('SELECT id, nome FROM area WHERE id <> ?').bind(ignorar ?? '').all<{ nome: string }>();
  if (results.some((a) => chaveNome(a.nome) === chaveNome(nome))) throw conflito('nome_duplicado');
}

/** Valida tipo e pai conforme a hierarquia Gerência → Área. */
async function validarHierarquia(db: D1Database, tipo: unknown, parentId: string | null, id?: string) {
  if (tipo !== 'GERENCIA' && tipo !== 'AREA') throw invalido('tipo_invalido');
  if (tipo === 'GERENCIA') {
    if (parentId) throw invalido('gerencia_sem_pai');
    return;
  }
  // Gerência que vira Área não pode ter áreas abaixo dela (seriam três níveis).
  if (id) {
    const filhos = await db.prepare('SELECT 1 FROM area WHERE parent_id = ? LIMIT 1').bind(id).first();
    if (filhos) throw conflito('gerencia_com_areas');
  }
  if (!parentId) return;
  const pai = await buscarArea(db, parentId);
  if (!pai || pai.tipo !== 'GERENCIA' || !pai.ativo) throw invalido('pai_deve_ser_gerencia_ativa');
}

async function validarArea(db: D1Database, areaId: string | null) {
  if (!areaId) return;
  const a = await buscarArea(db, areaId);
  if (!a || !a.ativo) throw invalido('area_invalida');
}

export function rotasAdmin() {
  const r = new Hono<AppEnv>();
  r.use('*', exigirPerfil(['ADMIN']));
  r.onError(tratarErro);

  r.route('/', rotasConfig());
  r.route('/', rotaSenhaProvisoria());

  // ===== Áreas e gerências =====
  r.get('/areas', async (c) => {
    const { results } = await c.env.DB.prepare('SELECT * FROM area ORDER BY tipo DESC, nome COLLATE NOCASE').all<Area>();
    return c.json(results);
  });

  r.post('/areas', async (c) => {
    const db = c.env.DB;
    const b = await corpo(c.req.raw);
    const nome = texto(b.nome, 'nome', { obrigatorio: true, max: 120 }) as string;
    const sigla = texto(b.sigla, 'sigla', { max: 20 });
    const parentId = texto(b.parent_id, 'parent_id', { max: 64 });
    await validarHierarquia(db, b.tipo, parentId);
    await nomeLivre(db, nome);
    const area: Area = { id: crypto.randomUUID(), nome, sigla, tipo: b.tipo as Area['tipo'], parent_id: parentId, ativo: 1 };
    await db.batch([
      db.prepare('INSERT INTO area (id, nome, sigla, tipo, parent_id) VALUES (?, ?, ?, ?, ?)').bind(area.id, nome, sigla, area.tipo, parentId),
      auditar(db, c.get('usuario').id, 'INCLUSAO', 'AREA', area.id, null, area),
    ]);
    return c.json(area, 201);
  });

  r.put('/areas/:id', async (c) => {
    const db = c.env.DB;
    const antes = await buscarArea(db, c.req.param('id'));
    if (!antes) throw naoEncontrado();
    const b = await corpo(c.req.raw);
    const nome = texto(b.nome, 'nome', { obrigatorio: true, max: 120 }) as string;
    const sigla = texto(b.sigla, 'sigla', { max: 20 });
    const parentId = texto(b.parent_id, 'parent_id', { max: 64 });
    const ativo = b.ativo === undefined ? antes.ativo : b.ativo ? 1 : 0;
    if (parentId === antes.id) throw invalido('pai_deve_ser_gerencia_ativa');
    if (b.tipo !== antes.tipo || parentId !== antes.parent_id) await validarHierarquia(db, b.tipo, parentId, b.tipo === 'AREA' && antes.tipo === 'GERENCIA' ? antes.id : undefined);
    if (!ativo && antes.ativo) {
      const filhos = await db.prepare('SELECT 1 FROM area WHERE parent_id = ? AND ativo = 1 LIMIT 1').bind(antes.id).first();
      if (filhos) throw conflito('gerencia_com_areas_ativas');
    }
    await nomeLivre(db, nome, antes.id);
    const depois: Area = { ...antes, nome, sigla, tipo: b.tipo as Area['tipo'], parent_id: parentId, ativo };
    await db.batch([
      db.prepare('UPDATE area SET nome = ?, sigla = ?, tipo = ?, parent_id = ?, ativo = ? WHERE id = ?').bind(nome, sigla, depois.tipo, parentId, ativo, antes.id),
      auditar(db, c.get('usuario').id, 'ALTERACAO', 'AREA', antes.id, antes, depois),
    ]);
    return c.json(depois);
  });

  // ===== Auditoria geral (Configurações > Auditoria): só consulta, mais recente primeiro =====
  r.get('/auditoria', async (c) => {
    const filtros: string[] = [];
    const params: string[] = [];
    const acao = c.req.query('acao')?.trim();
    if (acao) {
      if (!ACOES_AUDITORIA.includes(acao)) throw invalido('acao_invalida');
      filtros.push('a.acao = ?');
      params.push(acao);
    }
    const objeto = c.req.query('objeto')?.trim();
    if (objeto) {
      filtros.push('a.tipo_ativo = ?');
      params.push(objeto.toUpperCase());
    }
    for (const [campo, op] of [
      ['de', '>='],
      ['ate', '<'],
    ] as const) {
      const v = c.req.query(campo)?.trim();
      if (!v) continue;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw invalido('data_invalida');
      filtros.push(`a.em ${op} ${campo === 'ate' ? "date(?, '+1 day')" : '?'}`);
      params.push(v);
    }
    const { results } = await c.env.DB.prepare(
      `SELECT a.em, a.acao, a.tipo_ativo AS objeto, a.ativo_id, p.nome AS pessoa_nome, a.antes, a.depois
       FROM auditoria a LEFT JOIN pessoa p ON p.id = a.pessoa_id
       ${filtros.length ? `WHERE ${filtros.join(' AND ')}` : ''}
       ORDER BY a.em DESC, a.rowid DESC LIMIT 200`,
    )
      .bind(...params)
      .all<{ antes: string | null; depois: string | null }>();
    const ler = (v: string | null) => (v ? JSON.parse(v) : null);
    return c.json(results.map(({ antes, depois, ...a }) => ({ ...a, mudancas: mudancas(ler(antes), ler(depois)) })));
  });

  // ===== Pessoas =====
  r.get('/pessoas', async (c) => {
    const db = c.env.DB;
    const pessoas = await db
      .prepare(`SELECT id, nome, email, cargo, area_id, ativo, entra_oid IS NOT NULL AS acessou,
              EXISTS (SELECT 1 FROM credencial WHERE pessoa_id = pessoa.id) AS tem_senha
         FROM pessoa ORDER BY nome COLLATE NOCASE`)
      .all<Record<string, unknown>>();
    const perfis = await db.prepare('SELECT pessoa_id, perfil, area_id FROM pessoa_perfil ORDER BY perfil').all<Record<string, unknown>>();
    const porPessoa = new Map<unknown, { perfil: unknown; area_id: unknown }[]>();
    for (const p of perfis.results) porPessoa.set(p.pessoa_id, [...(porPessoa.get(p.pessoa_id) ?? []), { perfil: p.perfil, area_id: p.area_id }]);
    return c.json(pessoas.results.map((p) => ({ ...p, acessou: Boolean(p.acessou), tem_senha: Boolean(p.tem_senha), perfis: porPessoa.get(p.id) ?? [] })));
  });

  // Pré-cadastro pelo e-mail corporativo: o oid é vinculado no primeiro login (auth.provisionar).
  r.post('/pessoas', async (c) => {
    const db = c.env.DB;
    const b = await corpo(c.req.raw);
    const nome = texto(b.nome, 'nome', { obrigatorio: true, max: 120 }) as string;
    const email = (texto(b.email, 'email', { obrigatorio: true, max: 254 }) as string).toLowerCase();
    if (!EMAIL.test(email)) throw invalido('email_invalido');
    const cargo = texto(b.cargo, 'cargo', { max: 120 });
    const areaId = texto(b.area_id, 'area_id', { max: 64 });
    await validarArea(db, areaId);
    if (await db.prepare('SELECT 1 FROM pessoa WHERE email = ?').bind(email).first()) throw conflito('email_duplicado');
    const id = crypto.randomUUID();
    const pessoa = { id, nome, email, cargo, area_id: areaId, ativo: 1 };
    await db.batch([
      db.prepare('INSERT INTO pessoa (id, nome, email, cargo, area_id) VALUES (?, ?, ?, ?, ?)').bind(id, nome, email, cargo, areaId),
      db.prepare("INSERT INTO pessoa_perfil (pessoa_id, perfil, area_id) VALUES (?, 'CONSULTA', NULL)").bind(id),
      auditar(db, c.get('usuario').id, 'INCLUSAO', 'PESSOA', id, null, { ...pessoa, origem: 'pre_cadastro' }),
    ]);
    return c.json({ ...pessoa, acessou: false, perfis: [{ perfil: 'CONSULTA', area_id: null }] }, 201);
  });

  // Lista de Responsáveis (Cadastros auxiliares): quem pode ser Dono ou Curador do dado, sem e-mail nem perfil de acesso.
  r.post('/responsaveis', async (c) => {
    const db = c.env.DB;
    const b = await corpo(c.req.raw);
    const nome = texto(b.nome, 'nome', { obrigatorio: true, max: 120 }) as string;
    const cargo = texto(b.cargo, 'cargo', { obrigatorio: true, max: 120 }) as string;
    const areaId = texto(b.area_id, 'area_id', { obrigatorio: true, max: 64 }) as string;
    await validarArea(db, areaId);
    const id = crypto.randomUUID();
    const pessoa = { id, nome, cargo, area_id: areaId, ativo: 1 };
    await db.batch([
      db.prepare('INSERT INTO pessoa (id, nome, cargo, area_id) VALUES (?, ?, ?, ?)').bind(id, nome, cargo, areaId),
      auditar(db, c.get('usuario').id, 'INCLUSAO', 'PESSOA', id, null, { ...pessoa, origem: 'responsavel' }),
    ]);
    return c.json({ ...pessoa, email: null, acessou: false, perfis: [] }, 201);
  });

  // E-mail e oid vêm do Entra ID e não são editáveis aqui.
  r.put('/pessoas/:id', async (c) => {
    const db = c.env.DB;
    const antes = await buscarPessoa(db, c.req.param('id'));
    if (!antes) throw naoEncontrado();
    const b = await corpo(c.req.raw);
    const nome = texto(b.nome, 'nome', { obrigatorio: true, max: 120 }) as string;
    const cargo = texto(b.cargo, 'cargo', { max: 120 });
    const areaId = texto(b.area_id, 'area_id', { max: 64 });
    const ativo = b.ativo === undefined ? antes.ativo : b.ativo ? 1 : 0;
    if (areaId !== antes.area_id) await validarArea(db, areaId);
    if (!ativo && antes.id === c.get('usuario').id) throw conflito('nao_pode_inativar_a_si_mesmo');
    const { entra_oid: _, ...semOid } = antes;
    const depois = { ...semOid, nome, cargo, area_id: areaId, ativo };
    await db.batch([
      db.prepare('UPDATE pessoa SET nome = ?, cargo = ?, area_id = ?, ativo = ? WHERE id = ?').bind(nome, cargo, areaId, ativo, antes.id),
      auditar(db, c.get('usuario').id, 'ALTERACAO', 'PESSOA', antes.id, semOid, depois),
    ]);
    return c.json(depois);
  });

  // ===== Perfis (global ou por área) =====
  const lerPerfil = async (db: D1Database, pessoaId: string, perfil: unknown, area: unknown) => {
    if (!(await buscarPessoa(db, pessoaId))) throw naoEncontrado();
    if (typeof perfil !== 'string' || !(PERFIS as readonly string[]).includes(perfil)) throw invalido('perfil_invalido');
    const areaId = texto(area, 'area_id', { max: 64 });
    if (perfil === 'ADMIN' && areaId) throw invalido('admin_e_sempre_global');
    return { perfil: perfil as Perfil, areaId };
  };
  const existe = (db: D1Database, pessoaId: string, perfil: string, areaId: string | null) =>
    db.prepare("SELECT 1 FROM pessoa_perfil WHERE pessoa_id = ? AND perfil = ? AND COALESCE(area_id, '') = COALESCE(?, '')").bind(pessoaId, perfil, areaId).first();

  r.post('/pessoas/:id/perfis', async (c) => {
    const db = c.env.DB;
    const pessoaId = c.req.param('id');
    const b = await corpo(c.req.raw);
    const { perfil, areaId } = await lerPerfil(db, pessoaId, b.perfil, b.area_id);
    await validarArea(db, areaId);
    if (await existe(db, pessoaId, perfil, areaId)) throw conflito('perfil_ja_atribuido');
    const vinculo = { pessoa_id: pessoaId, perfil, area_id: areaId };
    await db.batch([
      db.prepare('INSERT INTO pessoa_perfil (pessoa_id, perfil, area_id) VALUES (?, ?, ?)').bind(pessoaId, perfil, areaId),
      auditar(db, c.get('usuario').id, 'INCLUSAO', 'PESSOA_PERFIL', pessoaId, null, vinculo),
    ]);
    return c.json(vinculo, 201);
  });

  r.delete('/pessoas/:id/perfis', async (c) => {
    const db = c.env.DB;
    const pessoaId = c.req.param('id');
    const { perfil, areaId } = await lerPerfil(db, pessoaId, c.req.query('perfil'), c.req.query('area_id'));
    if (!(await existe(db, pessoaId, perfil, areaId))) throw naoEncontrado();
    // Evita trancar o sistema: quem age é ADMIN e não pode remover o próprio ADMIN nem se inativar,
    // então sempre resta ao menos um ADMIN ativo.
    if (perfil === 'ADMIN' && pessoaId === c.get('usuario').id) throw conflito('nao_pode_remover_proprio_admin');
    const vinculo = { pessoa_id: pessoaId, perfil, area_id: areaId };
    await db.batch([
      db
        .prepare("DELETE FROM pessoa_perfil WHERE pessoa_id = ? AND perfil = ? AND COALESCE(area_id, '') = COALESCE(?, '')")
        .bind(pessoaId, perfil, areaId),
      auditar(db, c.get('usuario').id, 'EXCLUSAO', 'PESSOA_PERFIL', pessoaId, vinculo, null),
    ]);
    return c.body(null, 204);
  });

  return r;
}
