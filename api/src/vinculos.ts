import type { Hono } from 'hono';
import { temPerfil } from './auth';
import { PERFIS_ESCRITA } from './indicadores';
import type { AppEnv, Usuario } from './tipos';
import { auditar, conflito, corpo, invalido, naoEncontrado, negado, texto } from './validacao';

/**
 * Vínculos simples (sem atributos) entre ativos, mantidos pelos dois lados (#23):
 * Planilha ↔ Dado, Planilha ↔ Informação (indicador) e Planilha ↔ Sistema (#23);
 * Dashboard (relatorio) ↔ Informação e Dashboard ↔ Dado (#22).
 * - Quem edita: quem pode escrever na área do item do lado em que está, com esse item em Rascunho/Devolvido.
 * - O outro item precisa existir e estar ativo.
 * - Auditoria com o nome do vínculo (ex.: DADO_PLANILHA) e ativo_id = id da primeira coluna da tabela;
 *   a auditoria de cada item acha o vínculo pela coluna gravada (VINCULOS_AUDITORIA).
 */

export type TipoAtivo = 'INDICADOR' | 'DADO' | 'SISTEMA' | 'PLANILHA' | 'RELATORIO';

/** Tabela, rota (segmento da URL) e campos exibidos de cada tipo. */
export const ATIVO: Record<TipoAtivo, { tabela: string; rota: string; erroFluxo: string }> = {
  INDICADOR: { tabela: 'indicador', rota: 'indicadores', erroFluxo: 'indicador_em_fluxo' },
  DADO: { tabela: 'dado', rota: 'dados', erroFluxo: 'dado_em_fluxo' },
  SISTEMA: { tabela: 'sistema', rota: 'sistemas', erroFluxo: 'sistema_em_fluxo' },
  PLANILHA: { tabela: 'planilha', rota: 'planilhas', erroFluxo: 'planilha_em_fluxo' },
  RELATORIO: { tabela: 'relatorio', rota: 'dashboards', erroFluxo: 'dashboard_em_fluxo' },
};

/** Vínculo: tabela, as duas colunas (na ordem da tabela) e o nome usado na auditoria. */
type Def = { tabela: string; auditoria: string; a: { tipo: TipoAtivo; coluna: string }; b: { tipo: TipoAtivo; coluna: string } };
export const VINCULOS: Def[] = [
  { tabela: 'dado_planilha', auditoria: 'DADO_PLANILHA', a: { tipo: 'DADO', coluna: 'dado_id' }, b: { tipo: 'PLANILHA', coluna: 'planilha_id' } },
  { tabela: 'indicador_planilha', auditoria: 'INDICADOR_PLANILHA', a: { tipo: 'INDICADOR', coluna: 'indicador_id' }, b: { tipo: 'PLANILHA', coluna: 'planilha_id' } },
  { tabela: 'indicador_relatorio', auditoria: 'INDICADOR_RELATORIO', a: { tipo: 'INDICADOR', coluna: 'indicador_id' }, b: { tipo: 'RELATORIO', coluna: 'relatorio_id' } },
  // Aba Origem da informação (14/12/2026): planilha, dashboard ou sistema.
  { tabela: 'indicador_sistema', auditoria: 'INDICADOR_SISTEMA', a: { tipo: 'INDICADOR', coluna: 'indicador_id' }, b: { tipo: 'SISTEMA', coluna: 'sistema_id' } },
  { tabela: 'relatorio_dado', auditoria: 'RELATORIO_DADO', a: { tipo: 'RELATORIO', coluna: 'relatorio_id' }, b: { tipo: 'DADO', coluna: 'dado_id' } },
  { tabela: 'planilha_sistema', auditoria: 'PLANILHA_SISTEMA', a: { tipo: 'PLANILHA', coluna: 'planilha_id' }, b: { tipo: 'SISTEMA', coluna: 'sistema_id' } },
];

const EDITAVEL = ['RASCUNHO', 'DEVOLVIDO'];

/** Item existente, editável e na área de escrita do usuário. */
export async function exigirEscrita(db: D1Database, u: Usuario, tipo: TipoAtivo, id: string) {
  const a = ATIVO[tipo];
  const item = await db.prepare(`SELECT id, area_id, status FROM ${a.tabela} WHERE id = ?`).bind(id).first<{ id: string; area_id: string; status: string }>();
  if (!item) throw naoEncontrado();
  if (!temPerfil(u, PERFIS_ESCRITA, item.area_id)) throw negado();
  if (!EDITAVEL.includes(item.status)) throw conflito(a.erroFluxo);
  return item;
}

/** Lados do vínculo vistos a partir de `tipo`: `meu` é a coluna do item, `outro` a do vizinho. */
function lados(def: Def, tipo: TipoAtivo) {
  return def.a.tipo === tipo ? { meu: def.a, outro: def.b } : { meu: def.b, outro: def.a };
}

/** Ids dos vizinhos de um item, para o snapshot publicado (RN-WKF-003). */
export async function vizinhosParaSnapshot(db: D1Database, tipo: TipoAtivo, id: string) {
  const extra: Record<string, unknown[]> = {};
  for (const def of VINCULOS.filter((d) => d.a.tipo === tipo || d.b.tipo === tipo)) {
    const { meu, outro } = lados(def, tipo);
    const { results } = await db.prepare(`SELECT ${outro.coluna} FROM ${def.tabela} WHERE ${meu.coluna} = ? ORDER BY ${outro.coluna}`).bind(id).all();
    extra[ATIVO[outro.tipo].rota] = results;
  }
  return extra;
}

/** Trecho SQL da auditoria de um item (a.tipo_ativo / ativo_id / antes / depois), para cada vínculo simples. */
export function filtroAuditoria(tipo: TipoAtivo) {
  return VINCULOS.filter((d) => d.a.tipo === tipo || d.b.tipo === tipo)
    .map((d) =>
      d.a.tipo === tipo
        ? `OR (a.tipo_ativo = '${d.auditoria}' AND a.ativo_id = ?2)`
        : `OR (a.tipo_ativo = '${d.auditoria}' AND json_extract(COALESCE(a.depois, a.antes), '$.${d.b.coluna}') = ?2)`,
    )
    .join(' ');
}

/**
 * Registra, no roteador do tipo, GET/POST/DELETE `/:id/<rota do vizinho>` para cada vínculo simples do tipo.
 * Ex.: em /planilhas → /:id/dados, /:id/indicadores, /:id/sistemas; em /dados → /:id/planilhas.
 */
export function rotasVinculos(r: Hono<AppEnv>, tipo: TipoAtivo) {
  for (const def of VINCULOS.filter((d) => d.a.tipo === tipo || d.b.tipo === tipo)) {
    const { meu, outro } = lados(def, tipo);
    const destino = ATIVO[outro.tipo];
    const caminho = `/:id/${destino.rota}`;
    /** Registro na ordem das colunas da tabela, a partir do item e do vizinho. */
    const registro = (meuId: string, outroId: string): Record<string, string> => {
      const k: Record<string, string> = { [meu.coluna]: meuId, [outro.coluna]: outroId };
      return { [def.a.coluna]: k[def.a.coluna], [def.b.coluna]: k[def.b.coluna] };
    };

    r.get(caminho, async (c) => {
      const db = c.env.DB;
      if (!(await db.prepare(`SELECT 1 FROM ${ATIVO[tipo].tabela} WHERE id = ?`).bind(c.req.param('id') as string).first())) throw naoEncontrado();
      const { results } = await db
        .prepare(
          `SELECT o.id, o.nome, o.area_id, ar.nome AS area_nome, o.criticidade, o.status, o.ativo
           FROM ${def.tabela} x JOIN ${destino.tabela} o ON o.id = x.${outro.coluna} LEFT JOIN area ar ON ar.id = o.area_id
           WHERE x.${meu.coluna} = ? ORDER BY o.nome COLLATE NOCASE`,
        )
        .bind(c.req.param('id') as string)
        .all();
      return c.json(results);
    });

    r.post(caminho, async (c) => {
      const db = c.env.DB;
      const u = c.get('usuario');
      const item = await exigirEscrita(db, u, tipo, c.req.param('id') as string);
      const campo = outro.coluna;
      const outroId = texto((await corpo(c.req.raw))[campo], campo, { obrigatorio: true, max: 64 }) as string;
      const viz = await db.prepare(`SELECT ativo FROM ${destino.tabela} WHERE id = ?`).bind(outroId).first<{ ativo: number }>();
      if (!viz?.ativo) throw invalido(`${destino.tabela}_invalido`);
      const reg = registro(item.id, outroId);
      if (await db.prepare(`SELECT 1 FROM ${def.tabela} WHERE ${def.a.coluna} = ? AND ${def.b.coluna} = ?`).bind(reg[def.a.coluna], reg[def.b.coluna]).first())
        throw conflito('vinculo_ja_existe');
      await db.batch([
        db.prepare(`INSERT INTO ${def.tabela} (${def.a.coluna}, ${def.b.coluna}) VALUES (?, ?)`).bind(reg[def.a.coluna], reg[def.b.coluna]),
        auditar(db, u.id, 'INCLUSAO', def.auditoria, reg[def.a.coluna], null, reg),
      ]);
      return c.json(reg, 201);
    });

    r.delete(`${caminho}/:outro`, async (c) => {
      const db = c.env.DB;
      const u = c.get('usuario');
      const item = await exigirEscrita(db, u, tipo, c.req.param('id') as string);
      const reg = registro(item.id, c.req.param('outro') as string);
      if (!(await db.prepare(`SELECT 1 FROM ${def.tabela} WHERE ${def.a.coluna} = ? AND ${def.b.coluna} = ?`).bind(reg[def.a.coluna], reg[def.b.coluna]).first()))
        throw naoEncontrado();
      await db.batch([
        db.prepare(`DELETE FROM ${def.tabela} WHERE ${def.a.coluna} = ? AND ${def.b.coluna} = ?`).bind(reg[def.a.coluna], reg[def.b.coluna]),
        auditar(db, u.id, 'EXCLUSAO', def.auditoria, reg[def.a.coluna], reg, null),
      ]);
      return c.body(null, 204);
    });
  }
}
