import { Hono } from 'hono';
import type { AppEnv } from './tipos';
import { auditar, conflito, corpo, invalido, naoEncontrado, texto } from './validacao';

/**
 * Listas controladas e parâmetros (#13, ADR 014). Montado dentro de /admin (só ADMIN).
 * - Listas: só as que já existem (o código depende delas). Itens não são apagados nem
 *   têm o código alterado, porque podem estar gravados em ativos; são inativados.
 * - Parâmetros: só as chaves conhecidas, cada uma com sua validação.
 */

type Item = { lista: string; codigo: string; rotulo: string; descricao: string | null; ordem: number; ativo: number };

const CODIGO = /^[A-Z0-9_]{1,40}$/;
const FREQ = ['TRIMESTRAL', 'SEMESTRAL', 'ANUAL'];
/** Telas que podem ser a página inicial (rotas do menu em web/src/navegacao.ts). */
export const PAGINAS_INICIAIS = ['visao-geral', 'informacoes', 'dados', 'mapa', 'fontes'];

/** Liga/desliga: aceita booleano, 0/1 ou '0'/'1' e grava '0' ou '1'. */
function sim(v: unknown) {
  if (v !== '0' && v !== '1' && v !== 0 && v !== 1 && typeof v !== 'boolean') throw invalido('valor_invalido');
  return v === true || v === 1 || v === '1' ? '1' : '0';
}

/** Chaves aceitas e como validar/normalizar cada valor (devolve o texto gravado). */
export const PARAMETROS: Record<string, { descricao: string; validar: (v: unknown) => string }> = {
  produto_nome: {
    descricao: 'Nome do produto exibido nas telas e documentos.',
    validar: (v) => texto(v, 'valor', { obrigatorio: true, max: 60 }) as string,
  },
  alertas_dias: {
    descricao: 'Dias de antecedência dos alertas de recertificação, separados por vírgula (ex.: 30,15,5).',
    validar: (v) => {
      const partes = String(texto(v, 'valor', { obrigatorio: true, max: 40 })).split(',').map((p) => p.trim());
      const dias = partes.map(Number);
      if (dias.length > 5 || dias.some((d, i) => !/^\d+$/.test(partes[i]) || d < 1 || d > 365)) throw invalido('alertas_dias_invalido');
      return [...new Set(dias)].sort((a, b) => b - a).join(',');
    },
  },
  exigir_lgpd_na_submissao: {
    descricao: 'Exigir a classificação LGPD ao submeter um dado para aprovação (1 = sim, 0 = não).',
    validar: sim,
  },
  exigir_vinculo_na_submissao: {
    descricao: 'Exigir ao menos 1 vínculo ao submeter: informação com 1 dado e dado com 1 fonte (1 = sim, 0 = não).',
    validar: sim,
  },
  exigir_tecnico_na_submissao: {
    descricao: 'Exigir Responsável técnico ao submeter, além do Dono (1 = sim, 0 = não). Sistema sempre exige.',
    validar: sim,
  },
  revisao_padrao: {
    descricao: 'Periodicidade de revisão usada quando o item não define a sua (TRIMESTRAL, SEMESTRAL ou ANUAL).',
    validar: (v) => {
      if (!FREQ.includes(String(v))) throw invalido('valor_invalido');
      return String(v);
    },
  },
  pagina_inicial: {
    descricao: 'Tela que abre ao entrar no DataMap, para todos os usuários.',
    validar: (v) => {
      if (!PAGINAS_INICIAIS.includes(String(v))) throw invalido('valor_invalido');
      return String(v);
    },
  },
  notificar_revisao: {
    descricao: 'Avisar no sino do Dono e do Curador as revisões a vencer e vencidas (1 = sim, 0 = não).',
    validar: sim,
  },
  notificar_fila: {
    descricao: 'Avisar no sino os itens aguardando aprovação ou devolvidos para ajuste (1 = sim, 0 = não).',
    validar: sim,
  },
};

/** Parâmetros que qualquer usuário autenticado pode ler (sem dado sensível). */
export const PARAMETROS_PUBLICOS = ['produto_nome', 'pagina_inicial'];

/** Lê parâmetros do banco, com o valor padrão quando a chave não existe. */
export async function lerParametros(db: D1Database) {
  const { results } = await db.prepare('SELECT chave, valor FROM config_parametro').all<{ chave: string; valor: string }>();
  const v = new Map(results.map((p) => [p.chave, p.valor]));
  const flag = (k: string, padrao: string) => (v.get(k) ?? padrao) === '1';
  const dias = String(v.get('alertas_dias') ?? '30')
    .split(',')
    .map(Number)
    .filter((n) => n > 0);
  return {
    produto_nome: v.get('produto_nome') ?? 'J. Mendes DataMap',
    pagina_inicial: v.get('pagina_inicial') ?? 'visao-geral',
    exigir_lgpd: flag('exigir_lgpd_na_submissao', '1'),
    exigir_vinculo: flag('exigir_vinculo_na_submissao', '1'),
    exigir_tecnico: flag('exigir_tecnico_na_submissao', '0'),
    revisao_padrao: v.get('revisao_padrao') ?? 'ANUAL',
    lembrete_dias: dias.length ? Math.max(...dias) : 30,
    notificar_revisao: flag('notificar_revisao', '1'),
    notificar_fila: flag('notificar_fila', '1'),
  };
}

const ordem = (v: unknown, padrao: number) => {
  if (v === undefined || v === null || v === '') return padrao;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 9999) throw invalido('ordem_invalida');
  return n;
};

export function rotasConfig() {
  const r = new Hono<AppEnv>();

  // ===== Listas controladas =====
  r.get('/listas', async (c) => {
    const { results } = await c.env.DB.prepare('SELECT * FROM config_lista ORDER BY lista, ordem, rotulo').all<Item>();
    return c.json(results);
  });

  r.post('/listas/:lista', async (c) => {
    const db = c.env.DB;
    const lista = c.req.param('lista');
    const existente = await db.prepare('SELECT MAX(ordem) AS max FROM config_lista WHERE lista = ?').bind(lista).first<{ max: number | null }>();
    if (existente?.max == null) throw naoEncontrado();
    const b = await corpo(c.req.raw);
    const codigo = String(texto(b.codigo, 'codigo', { obrigatorio: true, max: 40 })).toUpperCase();
    if (!CODIGO.test(codigo)) throw invalido('codigo_invalido');
    const item: Item = {
      lista,
      codigo,
      rotulo: texto(b.rotulo, 'rotulo', { obrigatorio: true, max: 80 }) as string,
      descricao: texto(b.descricao, 'descricao', { max: 500 }),
      ordem: ordem(b.ordem, existente.max + 1),
      ativo: 1,
    };
    if (await db.prepare('SELECT 1 FROM config_lista WHERE lista = ? AND codigo = ?').bind(lista, codigo).first()) throw conflito('codigo_duplicado');
    await db.batch([
      db.prepare('INSERT INTO config_lista (lista, codigo, rotulo, descricao, ordem) VALUES (?, ?, ?, ?, ?)').bind(lista, codigo, item.rotulo, item.descricao, item.ordem),
      auditar(db, c.get('usuario').id, 'INCLUSAO', 'CONFIG_LISTA', `${lista}:${codigo}`, null, item),
    ]);
    return c.json(item, 201);
  });

  r.put('/listas/:lista/:codigo', async (c) => {
    const db = c.env.DB;
    const antes = await db
      .prepare('SELECT * FROM config_lista WHERE lista = ? AND codigo = ?')
      .bind(c.req.param('lista'), c.req.param('codigo'))
      .first<Item>();
    if (!antes) throw naoEncontrado();
    const b = await corpo(c.req.raw);
    const depois: Item = {
      ...antes,
      rotulo: texto(b.rotulo, 'rotulo', { obrigatorio: true, max: 80 }) as string,
      descricao: b.descricao === undefined ? antes.descricao : texto(b.descricao, 'descricao', { max: 500 }),
      ordem: ordem(b.ordem, antes.ordem),
      ativo: b.ativo === undefined ? antes.ativo : b.ativo ? 1 : 0,
    };
    if (!depois.ativo && antes.ativo) {
      const ativos = await db.prepare('SELECT COUNT(*) AS n FROM config_lista WHERE lista = ? AND ativo = 1').bind(antes.lista).first<{ n: number }>();
      if ((ativos?.n ?? 0) <= 1) throw conflito('lista_sem_itens_ativos');
    }
    await db.batch([
      db
        .prepare('UPDATE config_lista SET rotulo = ?, descricao = ?, ordem = ?, ativo = ? WHERE lista = ? AND codigo = ?')
        .bind(depois.rotulo, depois.descricao, depois.ordem, depois.ativo, antes.lista, antes.codigo),
      auditar(db, c.get('usuario').id, 'ALTERACAO', 'CONFIG_LISTA', `${antes.lista}:${antes.codigo}`, antes, depois),
    ]);
    return c.json(depois);
  });

  // ===== Parâmetros =====
  r.get('/parametros', async (c) => {
    const { results } = await c.env.DB.prepare('SELECT chave, valor FROM config_parametro').all<{ chave: string; valor: string }>();
    const valores = new Map(results.map((p) => [p.chave, p.valor]));
    return c.json(Object.entries(PARAMETROS).map(([chave, p]) => ({ chave, descricao: p.descricao, valor: valores.get(chave) ?? null })));
  });

  r.put('/parametros/:chave', async (c) => {
    const db = c.env.DB;
    const chave = c.req.param('chave');
    const def = PARAMETROS[chave];
    if (!def) throw naoEncontrado();
    const valor = def.validar((await corpo(c.req.raw)).valor);
    const antes = await db.prepare('SELECT valor FROM config_parametro WHERE chave = ?').bind(chave).first<{ valor: string }>();
    await db.batch([
      db
        .prepare('INSERT INTO config_parametro (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor')
        .bind(chave, valor),
      auditar(db, c.get('usuario').id, antes ? 'ALTERACAO' : 'INCLUSAO', 'CONFIG_PARAMETRO', chave, antes ? { chave, valor: antes.valor } : null, { chave, valor }),
    ]);
    return c.json({ chave, descricao: def.descricao, valor });
  });

  return r;
}
