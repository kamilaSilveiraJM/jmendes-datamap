/**
 * Mapa mental: monta a árvore do fluxo a partir de qualquer recurso.
 * Ordem do fluxo: Responsável ou Consumidor > Informação > Origem > Dados.
 * O recurso filtrado fica no centro: à esquerda, o que leva até ele (para fora: origem > informação > responsável/consumidor);
 * à direita, o que vem depois dele (informação > origem > dados). Só metadados.
 */

export type Tipo = 'RESPONSAVEL' | 'INFORMACAO' | 'ORIGEM' | 'DADO' | 'CONSUMIDOR';

export type Grafo = {
  informacoes: { id: string; nome: string; descricao: string | null; area_id: string | null; area_nome: string | null; categoria: string | null; criticidade: string | null; status: string }[];
  dados: { id: string; nome: string; area_id: string | null; area_nome: string | null; criticidade: string | null; lgpd: string | null; status: string; atualizacao: string[] }[];
  fontes: { tipo: 'SISTEMA' | 'PLANILHA' | 'RELATORIO'; id: string; nome: string; area_id: string | null }[];
  responsaveis: { info_id: string; papel: string; tipo: 'PESSOA' | 'EQUIPE'; id: string; nome: string }[];
  consumidores: { info_id: string; tipo: 'AREA' | 'EQUIPE'; id: string; nome: string; equipe_tipo: string | null; finalidade: string | null; forma_consumo_rotulo: string | null }[];
  info_dado: { info_id: string; dado_id: string }[];
  dado_fonte: { dado_id: string; tipo: string; id: string; papel: string | null; fonte_oficial: number | null; modulo: string | null; atualizacao: string | null }[];
  info_fonte: { info_id: string; tipo: string; id: string }[];
};

/** Contexto do ramo: informação e dados pelos quais o nó foi alcançado (para mostrar o detalhe certo no cartão). */
export type Contexto = { info?: string; dados?: string[] };

export type NoMapa = {
  chave: string; // única na árvore (caminho)
  tipo: Tipo;
  id: string; // PESSOA:x | EQUIPE:x | AREA:x | SISTEMA:x … | id puro (informação, dado)
  titulo: string;
  subtipo: string; // rótulo curto do tipo do recurso (Pessoa, Sistema, Grupo…)
  ctx: Contexto;
  filhos: NoMapa[];
};

export type Arvore = { centro: NoMapa; esquerda: NoMapa[]; direita: NoMapa[]; total: number };

export const ROTULO_TIPO: Record<Tipo, string> = { RESPONSAVEL: 'Responsável', INFORMACAO: 'Informação', ORIGEM: 'Origem', DADO: 'Dado', CONSUMIDOR: 'Consumidor' };
export const ROTULO_FONTE: Record<string, string> = { SISTEMA: 'Sistema', PLANILHA: 'Planilha', RELATORIO: 'Dashboard' };
const ROTULO_RESP: Record<string, string> = { PESSOA: 'Pessoa', EQUIPE: 'Equipe' };

const ordenar = (a: string, b: string) => a.localeCompare(b, 'pt-BR');
const agrupar = <T>(itens: T[], chave: (i: T) => string) => {
  const m = new Map<string, T[]>();
  for (const i of itens) m.set(chave(i), [...(m.get(chave(i)) ?? []), i]);
  return m;
};
const unicos = <T>(v: T[]) => [...new Set(v)];

export function consumidorSubtipo(c: { tipo: string; equipe_tipo: string | null }) {
  return c.tipo === 'AREA' ? 'Área' : c.equipe_tipo === 'GRUPO' ? 'Grupo' : 'Equipe';
}

/** Redução das listas pelos filtros Área responsável (informação, dado e fonte) e Categoria da informação (informação). */
export type Reducao = { area: string; categoria: string };
export const SEM_REDUCAO: Reducao = { area: '', categoria: '' };

/** Recursos que o usuário pode escolher para cada tipo (valor = id usado na rota). `fonte` restringe a Origem a um tipo de fonte. */
export function opcoes(g: Grafo, tipo: Tipo, r: Reducao = SEM_REDUCAO, fonte?: 'SISTEMA' | 'PLANILHA' | 'RELATORIO'): { id: string; rotulo: string }[] {
  const daArea = (areaId: string | null) => !r.area || areaId === r.area;
  const lista: { id: string; rotulo: string }[] =
    tipo === 'INFORMACAO'
      ? g.informacoes.filter((i) => daArea(i.area_id) && (!r.categoria || i.categoria === r.categoria)).map((i) => ({ id: i.id, rotulo: `${i.nome}${i.area_nome ? ` · ${i.area_nome}` : ''}` }))
      : tipo === 'DADO'
        ? g.dados.filter((d) => daArea(d.area_id)).map((d) => ({ id: d.id, rotulo: `${d.nome}${d.area_nome ? ` · ${d.area_nome}` : ''}` }))
        : tipo === 'ORIGEM'
          ? g.fontes
              .filter((f) => daArea(f.area_id) && (!fonte || f.tipo === fonte))
              .map((f) => ({ id: `${f.tipo}:${f.id}`, rotulo: fonte ? f.nome : `${f.nome} · ${ROTULO_FONTE[f.tipo]}` }))
          : tipo === 'RESPONSAVEL'
            ? [...new Map(g.responsaveis.map((x) => [`${x.tipo}:${x.id}`, { id: `${x.tipo}:${x.id}`, rotulo: `${x.nome} · ${ROTULO_RESP[x.tipo]}` }])).values()]
            : [...new Map(g.consumidores.map((c) => [`${c.tipo}:${c.id}`, { id: `${c.tipo}:${c.id}`, rotulo: `${c.nome} · ${consumidorSubtipo(c)}` }])).values()];
  return lista.sort((a, b) => ordenar(a.rotulo, b.rotulo));
}

export function montarArvore(g: Grafo, tipo: Tipo, id: string): Arvore | null {
  const info = new Map(g.informacoes.map((i) => [i.id, i]));
  const dado = new Map(g.dados.map((d) => [d.id, d]));
  const fonte = new Map(g.fontes.map((f) => [`${f.tipo}:${f.id}`, f]));

  const dadosDaInfo = new Map<string, string[]>();
  const infosDoDado = new Map<string, string[]>();
  for (const x of g.info_dado) {
    dadosDaInfo.set(x.info_id, [...(dadosDaInfo.get(x.info_id) ?? []), x.dado_id]);
    infosDoDado.set(x.dado_id, [...(infosDoDado.get(x.dado_id) ?? []), x.info_id]);
  }
  const fontesDoDado = new Map<string, string[]>();
  const dadosDaFonte = new Map<string, string[]>();
  for (const x of g.dado_fonte) {
    const k = `${x.tipo}:${x.id}`;
    fontesDoDado.set(x.dado_id, unicos([...(fontesDoDado.get(x.dado_id) ?? []), k]));
    dadosDaFonte.set(k, unicos([...(dadosDaFonte.get(k) ?? []), x.dado_id]));
  }
  const fontesDiretas = new Map<string, string[]>();
  const infosDaFonteDireta = new Map<string, string[]>();
  for (const x of g.info_fonte) {
    const k = `${x.tipo}:${x.id}`;
    fontesDiretas.set(x.info_id, unicos([...(fontesDiretas.get(x.info_id) ?? []), k]));
    infosDaFonteDireta.set(k, unicos([...(infosDaFonteDireta.get(k) ?? []), x.info_id]));
  }
  const respDaInfo = agrupar(g.responsaveis, (r) => r.info_id);
  const consDaInfo = agrupar(g.consumidores, (c) => c.info_id);
  const infosDoResp = agrupar(g.responsaveis, (r) => `${r.tipo}:${r.id}`);
  const infosDoCons = agrupar(g.consumidores, (c) => `${c.tipo}:${c.id}`);

  let total = 0;
  const criar = (pai: string, t: Tipo, rid: string, titulo: string, subtipo: string, ctx: Contexto): NoMapa => {
    total += 1;
    return { chave: `${pai}/${t}:${rid}`, tipo: t, id: rid, titulo, subtipo, ctx, filhos: [] };
  };
  const noInfo = (pai: string, iid: string, ctx: Contexto = {}) => {
    const i = info.get(iid);
    return i ? criar(pai, 'INFORMACAO', iid, i.nome, 'Informação', { ...ctx, info: iid }) : null;
  };
  const noFonte = (pai: string, k: string, ctx: Contexto) => {
    const f = fonte.get(k);
    return f ? criar(pai, 'ORIGEM', k, f.nome, ROTULO_FONTE[f.tipo] ?? f.tipo, ctx) : null;
  };
  const noDado = (pai: string, did: string, ctx: Contexto) => {
    const d = dado.get(did);
    return d ? criar(pai, 'DADO', did, d.nome, 'Dado', { ...ctx, dados: [did] }) : null;
  };
  const poeNomes = (nos: (NoMapa | null)[]) => nos.filter((n): n is NoMapa => n !== null).sort((a, b) => ordenar(a.titulo, b.titulo));

  // Todas as informações que usam a origem (via dados ou ligação direta).
  const infosDaFonte = (k: string) => unicos([...(dadosDaFonte.get(k) ?? []).flatMap((d) => infosDoDado.get(d) ?? []), ...(infosDaFonteDireta.get(k) ?? [])]);

  /** Para a direita (depois): responsável/consumidor > informação > origem > dados. */
  const direita = (n: NoMapa): NoMapa[] => {
    if (n.tipo === 'RESPONSAVEL') return poeNomes((infosDoResp.get(n.id) ?? []).map((r) => noInfo(n.chave, r.info_id)));
    if (n.tipo === 'CONSUMIDOR') return poeNomes((infosDoCons.get(n.id) ?? []).map((c) => noInfo(n.chave, c.info_id)));
    if (n.tipo === 'INFORMACAO') {
      const dados = dadosDaInfo.get(n.id) ?? [];
      const chaves = unicos([...dados.flatMap((d) => fontesDoDado.get(d) ?? []), ...(fontesDiretas.get(n.id) ?? [])]);
      return poeNomes(chaves.map((k) => noFonte(n.chave, k, { info: n.id, dados: dados.filter((d) => (fontesDoDado.get(d) ?? []).includes(k)) })));
    }
    if (n.tipo === 'ORIGEM') {
      const dados = n.ctx.info ? (n.ctx.dados ?? []) : (dadosDaFonte.get(n.id) ?? []);
      return poeNomes(dados.map((d) => noDado(n.chave, d, { info: n.ctx.info })));
    }
    return [];
  };
  /** Para a esquerda (o que leva até o nó): dado < origem < informação < responsável/consumidor. */
  const esquerda = (n: NoMapa): NoMapa[] => {
    if (n.tipo === 'DADO') return poeNomes((fontesDoDado.get(n.id) ?? []).map((k) => noFonte(n.chave, k, { dados: [n.id] })));
    if (n.tipo === 'ORIGEM') {
      const doDado = n.ctx.dados?.length === 1 && !n.ctx.info ? (infosDoDado.get(n.ctx.dados[0]) ?? []) : null;
      return poeNomes((doDado ?? infosDaFonte(n.id)).map((i) => noInfo(n.chave, i)));
    }
    if (n.tipo === 'INFORMACAO') {
      const resp = (respDaInfo.get(n.id) ?? []).map((r) => criar(n.chave, 'RESPONSAVEL', `${r.tipo}:${r.id}`, r.nome, ROTULO_RESP[r.tipo], { info: n.id }));
      const cons = (consDaInfo.get(n.id) ?? []).map((c) => criar(n.chave, 'CONSUMIDOR', `${c.tipo}:${c.id}`, c.nome, consumidorSubtipo(c), { info: n.id }));
      return [...poeNomes(resp), ...poeNomes(cons)];
    }
    return [];
  };
  const crescer = (n: NoMapa, lado: (x: NoMapa) => NoMapa[]) => {
    n.filhos = lado(n);
    for (const f of n.filhos) crescer(f, lado);
    return n;
  };

  // Centro.
  let centro: NoMapa | null = null;
  if (tipo === 'INFORMACAO') centro = noInfo('', id);
  else if (tipo === 'DADO') centro = noDado('', id, {});
  else if (tipo === 'ORIGEM') centro = noFonte('', id, {});
  else if (tipo === 'RESPONSAVEL') {
    const r = g.responsaveis.find((x) => `${x.tipo}:${x.id}` === id);
    centro = r ? criar('', 'RESPONSAVEL', id, r.nome, ROTULO_RESP[r.tipo], {}) : null;
  } else {
    const c = g.consumidores.find((x) => `${x.tipo}:${x.id}` === id);
    centro = c ? criar('', 'CONSUMIDOR', id, c.nome, consumidorSubtipo(c), {}) : null;
  }
  if (!centro) return null;
  total = 1;
  const dir = direita(centro).map((n) => crescer(n, direita));
  const esq = esquerda(centro).map((n) => crescer(n, esquerda));
  return { centro, esquerda: esq, direita: dir, total };
}

/** Nós com filhos, em qualquer profundidade, com a profundidade a partir do centro (1 = vizinho do centro). */
export function todosNos(a: Arvore): { no: NoMapa; nivel: number }[] {
  const saida: { no: NoMapa; nivel: number }[] = [];
  const visitar = (n: NoMapa, nivel: number) => {
    saida.push({ no: n, nivel });
    for (const f of n.filhos) visitar(f, nivel + 1);
  };
  for (const n of [...a.esquerda, ...a.direita]) visitar(n, 1);
  return saida;
}
