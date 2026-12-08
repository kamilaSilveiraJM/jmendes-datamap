import { auditar, conflito, invalido, naoEncontrado, texto } from './validacao';

/**
 * Vínculo Dado ↔ Sistema (#20, RF-SIS-002, AV-06). Mantido pelos dois lados (ficha do dado e do sistema);
 * cada lado confere a própria permissão de escrita antes de chamar estas funções.
 * - Papel do sistema para o dado: ORIGEM, DESTINO ou CONSUMO; o mesmo par pode ter mais de um papel.
 * - Fonte oficial: marcação por vínculo. Mais de um sistema marcado como fonte oficial do mesmo dado
 *   é sinalizado como conflito (não bloqueia), para o Curador resolver.
 * - Módulo de origem (do próprio sistema) e responsável pela atualização são opcionais (Etapa 8); o responsável
 *   é uma pessoa ativa ou uma equipe ativa (Etapa 9), nunca as duas.
 * - Auditoria com tipo DADO_SISTEMA e ativo_id = dado_id; o lado do sistema é achado pelo sistema_id gravado.
 */

export const PAPEIS_SISTEMA = ['ORIGEM', 'DESTINO', 'CONSUMO'] as const;

export type Vinculo = {
  dado_id: string;
  sistema_id: string;
  papel: string;
  fonte_oficial: number;
  modulo_id: string | null;
  responsavel_atualizacao_id: string | null;
  responsavel_atualizacao_equipe_id: string | null;
};

const ATRIBUTOS =
  'x.modulo_id, m.nome AS modulo_nome, x.responsavel_atualizacao_id, x.responsavel_atualizacao_equipe_id, COALESCE(p.nome, eq.nome) AS responsavel_atualizacao_nome';
const JUNTA_ATRIBUTOS =
  'LEFT JOIN sistema_modulo m ON m.id = x.modulo_id LEFT JOIN pessoa p ON p.id = x.responsavel_atualizacao_id LEFT JOIN equipe eq ON eq.id = x.responsavel_atualizacao_equipe_id';

const CONFLITO = "(SELECT COUNT(DISTINCT z.sistema_id) FROM dado_sistema z WHERE z.dado_id = x.dado_id AND z.fonte_oficial = 1) > 1";

const SELECT_POR_DADO = `SELECT x.dado_id, x.sistema_id, x.papel, x.fonte_oficial, ${CONFLITO} AS conflito_fonte_oficial, ${ATRIBUTOS},
  s.nome, s.area_id, a.nome AS area_nome, s.categoria, s.criticidade, s.status, s.ativo
  FROM dado_sistema x JOIN sistema s ON s.id = x.sistema_id LEFT JOIN area a ON a.id = s.area_id ${JUNTA_ATRIBUTOS}`;

const SELECT_POR_SISTEMA = `SELECT x.dado_id, x.sistema_id, x.papel, x.fonte_oficial, ${CONFLITO} AS conflito_fonte_oficial, ${ATRIBUTOS},
  d.nome, d.area_id, a.nome AS area_nome, d.criticidade, d.lgpd, d.status, d.ativo
  FROM dado_sistema x JOIN dado d ON d.id = x.dado_id LEFT JOIN area a ON a.id = d.area_id ${JUNTA_ATRIBUTOS}`;

const ORDEM = "CASE x.papel WHEN 'ORIGEM' THEN 1 WHEN 'DESTINO' THEN 2 ELSE 3 END";

export const sistemasDoDado = (db: D1Database, dadoId: string) =>
  db.prepare(`${SELECT_POR_DADO} WHERE x.dado_id = ? ORDER BY ${ORDEM}, s.nome COLLATE NOCASE`).bind(dadoId).all().then((r) => r.results);

export const dadosDoSistema = (db: D1Database, sistemaId: string) =>
  db.prepare(`${SELECT_POR_SISTEMA} WHERE x.sistema_id = ? ORDER BY ${ORDEM}, d.nome COLLATE NOCASE`).bind(sistemaId).all().then((r) => r.results);

export function lerPapel(v: unknown): string {
  const papel = texto(v, 'papel', { obrigatorio: true, max: 20 }) as string;
  if (!(PAPEIS_SISTEMA as readonly string[]).includes(papel)) throw invalido('papel_invalido');
  return papel;
}
const lerFonte = (v: unknown) => (v ? 1 : 0);

/** Módulo do próprio sistema e pessoa ativa; ausentes no corpo mantêm o valor anterior. */
async function lerAtributos(db: D1Database, sistemaId: string, b: Record<string, unknown>, antes?: Vinculo) {
  let moduloId = antes?.modulo_id ?? null;
  if ('modulo_id' in b) {
    moduloId = texto(b.modulo_id, 'modulo_id', { max: 64 });
    if (moduloId && !(await db.prepare('SELECT 1 FROM sistema_modulo WHERE id = ? AND sistema_id = ?').bind(moduloId, sistemaId).first())) throw invalido('modulo_invalido');
  }
  let responsavelId = antes?.responsavel_atualizacao_id ?? null;
  let equipeId = antes?.responsavel_atualizacao_equipe_id ?? null;
  // Pessoa ou equipe: informar um apaga o outro.
  if ('responsavel_atualizacao_id' in b) {
    responsavelId = texto(b.responsavel_atualizacao_id, 'responsavel_atualizacao_id', { max: 64 });
    const pessoa = responsavelId ? await db.prepare('SELECT ativo FROM pessoa WHERE id = ?').bind(responsavelId).first<{ ativo: number }>() : null;
    if (responsavelId && !pessoa?.ativo) throw invalido('responsavel_invalido');
    if (responsavelId) equipeId = null;
  }
  if ('responsavel_atualizacao_equipe_id' in b) {
    equipeId = texto(b.responsavel_atualizacao_equipe_id, 'responsavel_atualizacao_equipe_id', { max: 64 });
    const equipe = equipeId ? await db.prepare('SELECT ativo FROM equipe WHERE id = ?').bind(equipeId).first<{ ativo: number }>() : null;
    if (equipeId && !equipe?.ativo) throw invalido('equipe_invalida');
    if (equipeId) responsavelId = null;
  }
  if (responsavelId && equipeId) throw invalido('responsavel_invalido');
  return { modulo_id: moduloId, responsavel_atualizacao_id: responsavelId, responsavel_atualizacao_equipe_id: equipeId };
}

const buscar = (db: D1Database, v: Pick<Vinculo, 'dado_id' | 'sistema_id' | 'papel'>) =>
  db
    .prepare('SELECT dado_id, sistema_id, papel, fonte_oficial, modulo_id, responsavel_atualizacao_id, responsavel_atualizacao_equipe_id FROM dado_sistema WHERE dado_id = ? AND sistema_id = ? AND papel = ?')
    .bind(v.dado_id, v.sistema_id, v.papel)
    .first<Vinculo>();

/** Inclui o vínculo; o outro lado precisa existir e estar ativo. */
export async function incluirVinculo(db: D1Database, autor: string, dadoId: string, sistemaId: string, b: Record<string, unknown>) {
  const dado = await db.prepare('SELECT ativo FROM dado WHERE id = ?').bind(dadoId).first<{ ativo: number }>();
  if (!dado?.ativo) throw invalido('dado_invalido');
  const sistema = await db.prepare('SELECT ativo FROM sistema WHERE id = ?').bind(sistemaId).first<{ ativo: number }>();
  if (!sistema?.ativo) throw invalido('sistema_invalido');
  const v: Vinculo = {
    dado_id: dadoId,
    sistema_id: sistemaId,
    papel: lerPapel(b.papel),
    fonte_oficial: lerFonte(b.fonte_oficial),
    ...(await lerAtributos(db, sistemaId, b)),
  };
  if (await buscar(db, v)) throw conflito('vinculo_ja_existe');
  await db.batch([
    db
      .prepare(
        'INSERT INTO dado_sistema (dado_id, sistema_id, papel, fonte_oficial, modulo_id, responsavel_atualizacao_id, responsavel_atualizacao_equipe_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(v.dado_id, v.sistema_id, v.papel, v.fonte_oficial, v.modulo_id, v.responsavel_atualizacao_id, v.responsavel_atualizacao_equipe_id),
    auditar(db, autor, 'INCLUSAO', 'DADO_SISTEMA', v.dado_id, null, v),
  ]);
  return v;
}

/** Altera a marcação de fonte oficial, o módulo de origem e o responsável pela atualização (só os enviados). */
export async function alterarVinculo(db: D1Database, autor: string, chave: Pick<Vinculo, 'dado_id' | 'sistema_id' | 'papel'>, b: Record<string, unknown>) {
  const antes = await buscar(db, chave);
  if (!antes) throw naoEncontrado();
  const depois: Vinculo = {
    ...antes,
    fonte_oficial: 'fonte_oficial' in b ? lerFonte(b.fonte_oficial) : antes.fonte_oficial,
    ...(await lerAtributos(db, antes.sistema_id, b, antes)),
  };
  await db.batch([
    db
      .prepare(
        'UPDATE dado_sistema SET fonte_oficial = ?, modulo_id = ?, responsavel_atualizacao_id = ?, responsavel_atualizacao_equipe_id = ? WHERE dado_id = ? AND sistema_id = ? AND papel = ?',
      )
      .bind(depois.fonte_oficial, depois.modulo_id, depois.responsavel_atualizacao_id, depois.responsavel_atualizacao_equipe_id, antes.dado_id, antes.sistema_id, antes.papel),
    auditar(db, autor, 'ALTERACAO', 'DADO_SISTEMA', antes.dado_id, antes, depois),
  ]);
  return depois;
}

export async function removerVinculo(db: D1Database, autor: string, chave: Pick<Vinculo, 'dado_id' | 'sistema_id' | 'papel'>) {
  const antes = await buscar(db, chave);
  if (!antes) throw naoEncontrado();
  await db.batch([
    db.prepare('DELETE FROM dado_sistema WHERE dado_id = ? AND sistema_id = ? AND papel = ?').bind(antes.dado_id, antes.sistema_id, antes.papel),
    auditar(db, autor, 'EXCLUSAO', 'DADO_SISTEMA', antes.dado_id, antes, null),
  ]);
}
