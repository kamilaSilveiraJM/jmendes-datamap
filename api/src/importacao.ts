import { Hono } from 'hono';
import { temPerfil } from './auth';
import { CLASSIFICACAO as CLASS_DADO, inclusaoDado } from './dados';
import { CLASSIFICACAO as CLASS_DASHBOARD, inclusaoDashboard } from './dashboards';
import { PERFIS_ESCRITA, inclusaoIndicador } from './indicadores';
import { CLASSIFICACAO as CLASS_PLANILHA, inclusaoPlanilha } from './planilhas';
import { CLASSIFICACAO as CLASS_SISTEMA, inclusaoSistema } from './sistemas';
import type { AppEnv, Usuario } from './tipos';
import { type TipoAtivo, VINCULOS } from './vinculos';
import { ErroValidacao, auditar, chaveNome, corpo, invalido, negado, tratarErro } from './validacao';

/**
 * Importação Excel (Etapa 12, #28, AV-20 em validação). O navegador lê o arquivo e envia só as linhas em JSON;
 * o arquivo não é guardado. Duas etapas: /validar (pré-validação e duplicidades, nada é gravado) e /confirmar
 * (valida de novo e grava tudo num único batch: ou entra tudo, ou nada).
 * - Tudo entra como RASCUNHO e segue o fluxo normal (submissão, revisão, aprovação).
 * - As regras de cada cadastro são as mesmas do POST do módulo (inclusaoX.validar): área, listas, permissão e nome livre.
 * - Referências por nome (área, plataforma, dashboard de origem, vínculos) valem para o catálogo e para o próprio arquivo.
 * - Consultas de validação ficam em cache por requisição (limite de consultas do D1 por invocação).
 */

export const MAX_LINHAS = 500;

type Col = { chave: string; titulo: string; obrigatorio?: boolean; lista?: string; ajuda?: string };
type Aba = { id: string; titulo: string; tipo: TipoAtivo; colunas: Col[] };

const BASE: Col[] = [
  { chave: 'nome', titulo: 'Nome', obrigatorio: true },
  { chave: 'area', titulo: 'Área', obrigatorio: true, ajuda: 'Nome da área como está no catálogo' },
];
const ROTULO: Record<string, string> = {
  frequencia: 'Frequência de atualização',
  frequencia_atualizacao: 'Frequência de atualização',
  criticidade: 'Criticidade',
  lgpd: 'LGPD',
  confidencialidade: 'Confidencialidade',
  qualidade_percebida: 'Qualidade percebida',
  confiabilidade: 'Confiabilidade',
  freq_recertificacao: 'Frequência de revisão',
  categoria: 'Categoria',
  ciclo_vida: 'Ciclo de vida',
};
const listas = (c: Record<string, string>): Col[] => Object.entries(c).map(([chave, lista]) => ({ chave, titulo: ROTULO[chave] ?? chave, lista }));

export const ABAS: Aba[] = [
  {
    id: 'sistemas',
    titulo: 'Sistemas',
    tipo: 'SISTEMA',
    colunas: [...BASE, { chave: 'fabricante', titulo: 'Fabricante' }, { chave: 'finalidade', titulo: 'Finalidade' }, ...listas(CLASS_SISTEMA)],
  },
  {
    id: 'planilhas',
    titulo: 'Planilhas',
    tipo: 'PLANILHA',
    colunas: [
      ...BASE,
      { chave: 'finalidade', titulo: 'Finalidade' },
      { chave: 'localizacao', titulo: 'Localização', ajuda: 'Link (https://...) ou caminho de rede; só a referência, nunca o conteúdo' },
      { chave: 'risco', titulo: 'Risco' },
      ...listas(CLASS_PLANILHA),
    ],
  },
  {
    id: 'dados',
    titulo: 'Dados',
    tipo: 'DADO',
    colunas: [...BASE, { chave: 'descricao', titulo: 'Descrição' }, ...listas(CLASS_DADO)],
  },
  {
    id: 'dashboards',
    titulo: 'Dashboards',
    tipo: 'RELATORIO',
    colunas: [
      ...BASE,
      { chave: 'finalidade', titulo: 'Finalidade' },
      { chave: 'audiencia', titulo: 'Audiência' },
      { chave: 'plataforma', titulo: 'Plataforma (sistema)', ajuda: 'Nome de um sistema do catálogo ou da aba Sistemas' },
      ...listas(CLASS_DASHBOARD),
    ],
  },
  {
    id: 'informacoes',
    titulo: 'Informações',
    tipo: 'INDICADOR',
    colunas: [
      ...BASE,
      { chave: 'descricao', titulo: 'Descrição' },
      { chave: 'objetivo', titulo: 'Objetivo' },
      { chave: 'formula', titulo: 'Fórmula' },
      ...listas({ criticidade: 'criticidade', frequencia: 'frequencia', freq_recertificacao: 'freq_recertificacao' }),
      { chave: 'dashboard_origem', titulo: 'Dashboard de origem', ajuda: 'Nome de um dashboard do catálogo ou da aba Dashboards' },
    ],
  },
];

const NOME_TIPO: Record<TipoAtivo, string> = { INDICADOR: 'Informação', DADO: 'Dado', SISTEMA: 'Sistema', PLANILHA: 'Planilha', RELATORIO: 'Dashboard' };
const TABELA: Record<TipoAtivo, string> = { INDICADOR: 'indicador', DADO: 'dado', SISTEMA: 'sistema', PLANILHA: 'planilha', RELATORIO: 'relatorio' };

export const ABA_VINCULOS = {
  id: 'vinculos',
  titulo: 'Vínculos',
  colunas: [
    { chave: 'tipo_a', titulo: 'Tipo A', obrigatorio: true, ajuda: Object.values(NOME_TIPO).join(', ') },
    { chave: 'nome_a', titulo: 'Nome A', obrigatorio: true },
    { chave: 'area_a', titulo: 'Área A', obrigatorio: true },
    { chave: 'tipo_b', titulo: 'Tipo B', obrigatorio: true, ajuda: Object.values(NOME_TIPO).join(', ') },
    { chave: 'nome_b', titulo: 'Nome B', obrigatorio: true },
    { chave: 'area_b', titulo: 'Área B', obrigatorio: true },
    { chave: 'papel', titulo: 'Papel do sistema', ajuda: 'Só Dado–Sistema: Origem, Destino ou Consumo' },
    { chave: 'fonte_oficial', titulo: 'Fonte oficial', ajuda: 'Só Dado–Sistema: Sim ou Não' },
  ] as Col[],
};

/** Pares aceitos na aba Vínculos: os simples (vinculos.ts) mais Informação–Dado e Dado–Sistema. */
type Par = { tabela: string; auditoria: string; a: { tipo: TipoAtivo; coluna: string }; b: { tipo: TipoAtivo; coluna: string }; papel?: boolean };
const PARES: Par[] = [
  { tabela: 'indicador_dado', auditoria: 'INDICADOR_DADO', a: { tipo: 'INDICADOR', coluna: 'indicador_id' }, b: { tipo: 'DADO', coluna: 'dado_id' } },
  { tabela: 'dado_sistema', auditoria: 'DADO_SISTEMA', a: { tipo: 'DADO', coluna: 'dado_id' }, b: { tipo: 'SISTEMA', coluna: 'sistema_id' }, papel: true },
  ...VINCULOS,
];
const PAPEIS: Record<string, string> = { origem: 'ORIGEM', destino: 'DESTINO', consumo: 'CONSUMO' };

const INCLUSAO = {
  SISTEMA: inclusaoSistema,
  PLANILHA: inclusaoPlanilha,
  DADO: inclusaoDado,
  RELATORIO: inclusaoDashboard,
  INDICADOR: inclusaoIndicador,
} as const;

/** D1 com cache de leituras (first/all) por SQL e parâmetros; escritas não passam por aqui. */
function comCache(db: D1Database): D1Database {
  const cache = new Map<string, Promise<unknown>>();
  const memo = (k: string, f: () => Promise<unknown>) => {
    if (!cache.has(k)) cache.set(k, f());
    return cache.get(k);
  };
  const envolver = (st: D1PreparedStatement, sql: string, p: unknown[]): D1PreparedStatement =>
    ({
      bind: (...q: unknown[]) => envolver(st.bind(...q), sql, q),
      first: (col?: string) => memo(`f${col ?? ''}|${sql}|${JSON.stringify(p)}`, () => (col ? st.first(col) : st.first())),
      all: () => memo(`a|${sql}|${JSON.stringify(p)}`, () => st.all()),
    }) as unknown as D1PreparedStatement;
  return { prepare: (sql: string) => envolver(db.prepare(sql), sql, []) } as unknown as D1Database;
}

export type Linha = Record<string, unknown> & { _linha?: unknown };
export type Resultado = { aba: string; linha: number; nome: string; situacao: 'OK' | 'ERRO'; erro?: string };
type Item = { id: string; tipo: TipoAtivo; nome: string; area_id: string; status: string; ativo: number; novo?: boolean };

const valor = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim());

/** Valida todas as abas; devolve o resultado por linha e os comandos de gravação (vazios se houver erro). */
async function processar(dbReal: D1Database, u: Usuario, abas: Record<string, Linha[]>) {
  const db = comCache(dbReal);
  const total = [...ABAS.map((a) => a.id), ABA_VINCULOS.id].reduce((n, id) => n + (Array.isArray(abas[id]) ? abas[id].length : 0), 0);
  if (total === 0) throw invalido('importacao_vazia');
  if (total > MAX_LINHAS) throw invalido('importacao_muito_grande');

  // Dados de referência, carregados uma vez.
  const areas = (await dbReal.prepare('SELECT id, nome, ativo FROM area').all<{ id: string; nome: string; ativo: number }>()).results;
  const areaPorNome = new Map(areas.filter((a) => a.ativo).map((a) => [chaveNome(a.nome), a.id]));
  const itensLista = (await dbReal.prepare('SELECT lista, codigo, rotulo FROM config_lista WHERE ativo = 1').all<{ lista: string; codigo: string; rotulo: string }>()).results;
  const itens: Item[] = [];
  for (const t of Object.keys(TABELA) as TipoAtivo[]) {
    const { results } = await dbReal.prepare(`SELECT id, nome, area_id, status, ativo FROM ${TABELA[t]}`).all<Omit<Item, 'tipo'>>();
    for (const r of results) itens.push({ ...r, tipo: t });
  }
  const chaveItem = (t: TipoAtivo, areaId: string, nome: string) => `${t}|${areaId}|${chaveNome(nome)}`;
  const porChave = new Map(itens.map((i) => [chaveItem(i.tipo, i.area_id, i.nome), i]));
  /** Busca por nome em todas as áreas (para Plataforma e Dashboard de origem); ambíguo se houver mais de um. */
  const porNome = (t: TipoAtivo, nome: string) => [...porChave.values()].filter((i) => i.tipo === t && i.ativo && chaveNome(i.nome) === chaveNome(nome));

  /** Código da lista a partir do código ou do rótulo (sem diferenciar maiúsculas); desconhecido segue cru e falha na validação. */
  const codigo = (lista: string, v: string) => {
    const k = chaveNome(v);
    return itensLista.find((i) => i.lista === lista && (chaveNome(i.codigo) === k || chaveNome(i.rotulo) === k))?.codigo ?? v;
  };

  const resultados: Resultado[] = [];
  const comandos: D1PreparedStatement[] = [];
  const contagem: Record<string, number> = {};

  for (const aba of ABAS) {
    const linhas = Array.isArray(abas[aba.id]) ? abas[aba.id] : [];
    for (const [i, l] of linhas.entries()) {
      const nome = valor(l && typeof l === 'object' ? l.nome : '');
      const res: Resultado = { aba: aba.id, linha: Number(l?._linha) || i + 2, nome, situacao: 'OK' };
      resultados.push(res);
      try {
        if (!l || typeof l !== 'object') throw invalido('linha_invalida');
        const areaId = areaPorNome.get(chaveNome(valor(l.area)));
        if (!valor(l.area)) throw invalido('area_obrigatorio');
        if (!areaId) throw invalido('area_invalida');
        const b: Record<string, unknown> = { area_id: areaId };
        for (const c of aba.colunas) {
          if (c.chave === 'area' || c.chave === 'plataforma' || c.chave === 'dashboard_origem') continue;
          const v = valor(l[c.chave]);
          b[c.chave] = v ? (c.lista ? codigo(c.lista, v) : v) : null;
        }
        // Referência a item ainda não gravado (do próprio arquivo) é resolvida depois da validação.
        let ref: { campo: string; id: string } | null = null;
        const refNome = valor(aba.tipo === 'RELATORIO' ? l.plataforma : aba.tipo === 'INDICADOR' ? l.dashboard_origem : '');
        if (refNome) {
          const tipoRef: TipoAtivo = aba.tipo === 'RELATORIO' ? 'SISTEMA' : 'RELATORIO';
          const campo = aba.tipo === 'RELATORIO' ? 'sistema_id' : 'relatorio_origem_id';
          const achados = porNome(tipoRef, refNome);
          if (achados.length > 1) throw invalido(`${aba.tipo === 'RELATORIO' ? 'plataforma' : 'dashboard_origem'}_ambiguo`);
          if (!achados.length) throw invalido(`${aba.tipo === 'RELATORIO' ? 'plataforma' : 'dashboard_origem'}_invalido`);
          if (achados[0].novo) ref = { campo, id: achados[0].id };
          else b[campo] = achados[0].id;
        }
        // Duplicidade dentro do arquivo (o catálogo é conferido por validar → nomeLivre).
        if (nome && porChave.get(chaveItem(aba.tipo, areaId, nome))?.novo) throw invalido('duplicado_no_arquivo');
        const inc = INCLUSAO[aba.tipo];
        const campos = (await inc.validar(db, u, b)) as Record<string, unknown>;
        if (ref) campos[ref.campo] = ref.id;
        const id = crypto.randomUUID();
        porChave.set(chaveItem(aba.tipo, areaId, campos.nome as string), { id, tipo: aba.tipo, nome: campos.nome as string, area_id: areaId, status: 'RASCUNHO', ativo: 1, novo: true });
        // biome-ignore lint/suspicious/noExplicitAny: cada módulo tipa os próprios campos
        comandos.push(...inc.comandos(dbReal, u.id, id, campos as any));
        contagem[aba.id] = (contagem[aba.id] ?? 0) + 1;
      } catch (e) {
        if (!(e instanceof ErroValidacao)) throw e;
        res.situacao = 'ERRO';
        res.erro = e.erro;
      }
    }
  }

  // Vínculos: os dois lados existem (catálogo ou arquivo) e ativos; ao menos um lado editável pelo usuário.
  const tipoPorNome = new Map(Object.entries(NOME_TIPO).map(([t, n]) => [chaveNome(n), t as TipoAtivo]));
  tipoPorNome.set('indicador', 'INDICADOR');
  const vistos = new Set<string>();
  const linhasV = Array.isArray(abas[ABA_VINCULOS.id]) ? abas[ABA_VINCULOS.id] : [];
  for (const [i, l] of linhasV.entries()) {
    const res: Resultado = { aba: ABA_VINCULOS.id, linha: Number(l?._linha) || i + 2, nome: `${valor(l?.nome_a)} → ${valor(l?.nome_b)}`, situacao: 'OK' };
    resultados.push(res);
    try {
      if (!l || typeof l !== 'object') throw invalido('linha_invalida');
      const lado = (s: 'a' | 'b') => {
        const tipo = tipoPorNome.get(chaveNome(valor(l[`tipo_${s}`])));
        if (!tipo) throw invalido(`tipo_${s}_invalido`);
        const areaId = areaPorNome.get(chaveNome(valor(l[`area_${s}`])));
        if (!areaId) throw invalido(`area_${s}_invalida`);
        const item = porChave.get(chaveItem(tipo, areaId, valor(l[`nome_${s}`])));
        if (!item?.ativo) throw invalido(`item_${s}_nao_encontrado`);
        return item;
      };
      let [x, y] = [lado('a'), lado('b')];
      let par = PARES.find((p) => p.a.tipo === x.tipo && p.b.tipo === y.tipo);
      if (!par) {
        par = PARES.find((p) => p.a.tipo === y.tipo && p.b.tipo === x.tipo);
        [x, y] = [y, x];
      }
      if (!par) throw invalido('vinculo_nao_permitido');
      // Mesma regra das rotas (#43): Informação–Dado exige a informação editável; Dado–Sistema, o dado;
      // os vínculos simples, ao menos um dos lados. Assim a importação não altera item em fluxo/publicado de outra área.
      const editavel = (it: Item) => it.novo || (['RASCUNHO', 'DEVOLVIDO'].includes(it.status) && temPerfil(u, PERFIS_ESCRITA, it.area_id));
      const dono = par.tabela === 'indicador_dado' || par.tabela === 'dado_sistema' ? [x] : [x, y];
      if (!dono.some(editavel)) throw negado();
      let papel: string | null = null;
      let fonte = 0;
      if (par.papel) {
        papel = PAPEIS[chaveNome(valor(l.papel))] ?? null;
        if (!papel) throw invalido(valor(l.papel) ? 'papel_invalido' : 'papel_obrigatorio');
        fonte = ['sim', 's', 'x', '1'].includes(chaveNome(valor(l.fonte_oficial))) ? 1 : 0;
      }
      const chave = `${par.tabela}|${x.id}|${y.id}|${papel ?? ''}`;
      if (vistos.has(chave)) throw invalido('duplicado_no_arquivo');
      if (!x.novo && !y.novo) {
        const ja = await db
          .prepare(`SELECT 1 FROM ${par.tabela} WHERE ${par.a.coluna} = ? AND ${par.b.coluna} = ?${papel ? ' AND papel = ?' : ''}`)
          .bind(...[x.id, y.id, ...(papel ? [papel] : [])])
          .first();
        if (ja) throw invalido('vinculo_ja_existe');
      }
      vistos.add(chave);
      const reg: Record<string, unknown> = { [par.a.coluna]: x.id, [par.b.coluna]: y.id };
      if (par.papel) {
        Object.assign(reg, { papel, fonte_oficial: fonte, modulo_id: null, responsavel_atualizacao_id: null, responsavel_atualizacao_equipe_id: null });
        comandos.push(dbReal.prepare('INSERT INTO dado_sistema (dado_id, sistema_id, papel, fonte_oficial) VALUES (?, ?, ?, ?)').bind(x.id, y.id, papel, fonte));
      } else {
        comandos.push(dbReal.prepare(`INSERT INTO ${par.tabela} (${par.a.coluna}, ${par.b.coluna}) VALUES (?, ?)`).bind(x.id, y.id));
      }
      comandos.push(auditar(dbReal, u.id, 'INCLUSAO', par.auditoria, x.id, null, reg));
      contagem.vinculos = (contagem.vinculos ?? 0) + 1;
    } catch (e) {
      if (!(e instanceof ErroValidacao)) throw e;
      res.situacao = 'ERRO';
      res.erro = e.erro;
    }
  }

  const erros = resultados.filter((r) => r.situacao === 'ERRO').length;
  return { resultados, comandos, contagem, erros };
}

async function lerAbas(req: Request) {
  const b = await corpo(req);
  if (!b.abas || typeof b.abas !== 'object' || Array.isArray(b.abas)) throw invalido('abas_invalidas');
  return b.abas as Record<string, Linha[]>;
}

export function rotasImportacao() {
  const r = new Hono<AppEnv>();
  r.onError(tratarErro);

  // Só quem cadastra (Curador, Dono, Entrevistador ou Admin); a área de cada linha é conferida na validação.
  r.use('*', async (c, next) => {
    const u = c.get('usuario');
    if (!u.perfis.some((p) => p.perfil === 'ADMIN' || (PERFIS_ESCRITA as readonly string[]).includes(p.perfil))) throw negado();
    await next();
  });

  /** Colunas de cada aba, listas controladas e áreas ativas: o navegador monta o modelo Excel a partir daqui. */
  r.get('/modelo', async (c) => {
    const db = c.env.DB;
    const { results: itens } = await db.prepare('SELECT lista, codigo, rotulo FROM config_lista WHERE ativo = 1 ORDER BY lista, ordem, rotulo').all<{ lista: string; codigo: string; rotulo: string }>();
    const usadas = new Set(ABAS.flatMap((a) => a.colunas.map((col) => col.lista).filter(Boolean)));
    const listasModelo: Record<string, { codigo: string; rotulo: string }[]> = {};
    for (const i of itens) {
      if (!usadas.has(i.lista)) continue;
      listasModelo[i.lista] = [...(listasModelo[i.lista] ?? []), { codigo: i.codigo, rotulo: i.rotulo }];
    }
    const { results: areas } = await db.prepare('SELECT nome FROM area WHERE ativo = 1 ORDER BY nome COLLATE NOCASE').all<{ nome: string }>();
    return c.json({
      abas: [...ABAS.map(({ id, titulo, colunas }) => ({ id, titulo, colunas })), ABA_VINCULOS],
      listas: listasModelo,
      areas: areas.map((a) => a.nome),
      max_linhas: MAX_LINHAS,
    });
  });

  /** 1ª etapa: pré-validação e duplicidades. Nada é gravado. */
  r.post('/validar', async (c) => {
    const { resultados, contagem, erros } = await processar(c.env.DB, c.get('usuario'), await lerAbas(c.req.raw));
    return c.json({ resultados, validos: contagem, erros, pode_confirmar: erros === 0 });
  });

  /** 2ª etapa: valida de novo e grava tudo (Rascunho) num único batch; com qualquer erro, nada é gravado. */
  r.post('/confirmar', async (c) => {
    const db = c.env.DB;
    const u = c.get('usuario');
    const { resultados, comandos, contagem, erros } = await processar(db, u, await lerAbas(c.req.raw));
    if (erros) return c.json({ erro: 'importacao_com_erros', resultados }, 409);
    const id = crypto.randomUUID();
    await db.batch([...comandos, auditar(db, u.id, 'IMPORTACAO', 'IMPORTACAO', id, null, { incluidos: contagem })]);
    return c.json({ id, incluidos: contagem }, 201);
  });

  return r;
}
