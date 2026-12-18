import { Hono } from 'hono';
import { temPerfil } from './auth';
import { inclusaoDado } from './dados';
import { inclusaoDashboard } from './dashboards';
import { PERFIS_ESCRITA, inclusaoIndicador } from './indicadores';
import { inclusaoPlanilha } from './planilhas';
import { inclusaoSistema } from './sistemas';
import type { AppEnv, Usuario } from './tipos';
import { type TipoAtivo, VINCULOS } from './vinculos';
import { ErroValidacao, auditar, chaveNome, corpo, invalido, negado, tratarErro } from './validacao';

/**
 * Importação Excel (Etapa 12, #28, AV-20 em validação). O navegador lê o arquivo e envia só as linhas em JSON;
 * o arquivo não é guardado. Duas etapas: /validar (pré-validação e duplicidades, nada é gravado) e /confirmar
 * (valida de novo e grava tudo num único batch: ou entra tudo, ou nada).
 * Layout do modelo (18/12/2026, "Template relatorio importacao"): três abas — Informações, Dados e Fonte de Dados —,
 * com os vínculos na própria linha (campos de várias opções separam os nomes por ponto e vírgula).
 * - Tudo entra como Ativo, sem validação de rascunho; a coluna Status só aceita vazio ou Ativo.
 * - As regras de cada cadastro são as mesmas do POST do módulo (inclusaoX.validar): área, listas, permissão e nome livre.
 * - Referências por nome (dados, fontes, áreas, pessoas) valem para o catálogo e para o próprio arquivo.
 * - Consultas de validação ficam em cache por requisição (limite de consultas do D1 por invocação).
 */

export const MAX_LINHAS = 500;

/** `lista`: lista controlada (grava o código); `opcoes`: só sugestão de preenchimento; `multi`: vários valores separados por ';'. */
type Col = { chave: string; titulo: string; obrigatorio?: boolean; lista?: string; opcoes?: string; multi?: boolean; ajuda?: string };
type Aba = { id: string; titulo: string; colunas: Col[] };

const AREA: Col = { chave: 'area', titulo: 'Área Responsável', obrigatorio: true, opcoes: 'area', ajuda: 'Nome da área como está no catálogo' };
const STATUS: Col = { chave: 'status', titulo: 'Status', opcoes: 'status_importacao', ajuda: 'Tudo entra como Ativo; deixe vazio ou use Ativo' };

export const ABAS: Aba[] = [
  {
    id: 'informacoes',
    titulo: 'Informações',
    colunas: [
      { chave: 'nome', titulo: 'Nome da Informação', obrigatorio: true },
      { chave: 'descricao', titulo: 'Descrição da Informação' },
      { chave: 'classificacao', titulo: 'Classificação da Informação', lista: 'classificacao_informacao' },
      { chave: 'categoria', titulo: 'Categoria da Informação', lista: 'categoria_informacao' },
      AREA,
      { chave: 'formula', titulo: 'Fórmula de Cálculo' },
      { chave: 'frequencia', titulo: 'Periodicidade', lista: 'frequencia' },
      { chave: 'criticidade', titulo: 'Criticidade', lista: 'criticidade' },
      { chave: 'freq_recertificacao', titulo: 'Recertificação', lista: 'freq_recertificacao' },
      { chave: 'consumidores', titulo: 'Áreas Consumidoras', multi: true, opcoes: 'area', ajuda: 'Nomes de áreas, separados por ;' },
      { chave: 'dados', titulo: 'Dados vinculados', multi: true, ajuda: 'Nomes de dados do catálogo ou da aba Dados, separados por ;' },
      { chave: 'origem', titulo: 'Origem da Informação', multi: true, ajuda: 'Nomes de fontes (catálogo ou aba Fonte de Dados), separados por ;. Se o nome se repetir entre tipos, use Tipo: Nome (ex.: Planilha: Folha)' },
      STATUS,
    ],
  },
  {
    id: 'dados',
    titulo: 'Dados',
    colunas: [
      { chave: 'nome', titulo: 'Nome do Dado', obrigatorio: true },
      { chave: 'descricao', titulo: 'Descrição do Dado' },
      AREA,
      { chave: 'lgpd', titulo: 'LGPD', lista: 'lgpd' },
      { chave: 'dono_nome', titulo: 'Dono do Dado - Nome', opcoes: 'dono', ajuda: 'Pessoa com perfil Dono na área do dado (um só)' },
      { chave: 'dono_cargo', titulo: 'Dono do Dado - Cargo', ajuda: 'Só conferência: deve ser o cargo da pessoa no cadastro' },
      { chave: 'curador_nome', titulo: 'Curador do Dado - Nome', opcoes: 'curador', ajuda: 'Pessoa com perfil Curador na área do dado' },
      { chave: 'curador_cargo', titulo: 'Curador do Dado - Cargo', ajuda: 'Só conferência: deve ser o cargo da pessoa no cadastro' },
      { chave: 'origem', titulo: 'Origem do dado', multi: true, ajuda: 'Nomes de fontes (catálogo ou aba Fonte de Dados), separados por ;. Sistema entra como Origem' },
      { chave: 'possui_formula', titulo: 'O dado possui alguma fórmula ou cálculo?', opcoes: 'sim_nao', ajuda: 'Sim ou Não' },
      { chave: 'formula_calculo', titulo: 'Descreva a fórmula, cálculo ou ajuste realizado' },
      { chave: 'frequencia', titulo: 'Periodicidade (atualização)', lista: 'frequencia' },
      { chave: 'criticidade', titulo: 'Criticidade', lista: 'criticidade' },
      { chave: 'freq_recertificacao', titulo: 'Recertificação', lista: 'freq_recertificacao' },
      STATUS,
    ],
  },
  {
    id: 'fontes',
    titulo: 'Fonte de Dados',
    colunas: [
      { chave: 'nome', titulo: 'Nome da Fonte', obrigatorio: true },
      { chave: 'descricao', titulo: 'Descrição' },
      { chave: 'tipo', titulo: 'Tipo', obrigatorio: true, opcoes: 'tipo_fonte', ajuda: 'Sistema, Planilha ou Dashboard' },
      AREA,
      { chave: 'localizacao', titulo: 'Localização (link ou caminho)', ajuda: 'Só Planilha: link (https://...) ou caminho de rede; só a referência, nunca o conteúdo' },
      { chave: 'origem_bruta', titulo: 'Origem dos dados brutos', ajuda: 'Só Planilha e Dashboard: texto livre' },
      { chave: 'dados', titulo: 'Dados vinculados', multi: true, ajuda: 'Nomes de dados do catálogo ou da aba Dados, separados por ;' },
      { chave: 'informacoes', titulo: 'Informações vinculadas', multi: true, ajuda: 'Nomes de informações do catálogo ou da aba Informações, separados por ;' },
      { chave: 'consumidores', titulo: 'Consumidores', multi: true, ajuda: 'Não é importado: os consumidores vêm das informações vinculadas' },
      { chave: 'criticidade', titulo: 'Criticidade', lista: 'criticidade' },
      { chave: 'frequencia', titulo: 'Periodicidade (atualização)', lista: 'frequencia', ajuda: 'Só Planilha e Dashboard' },
      { chave: 'freq_recertificacao', titulo: 'Recertificação', lista: 'freq_recertificacao' },
      { chave: 'fabricante', titulo: 'Fabricante', ajuda: 'Só Sistema' },
      { chave: 'categoria', titulo: 'Categoria do sistema', lista: 'categoria_sistema', ajuda: 'Só Sistema' },
      { chave: 'ciclo_vida', titulo: 'Ciclo de vida', lista: 'ciclo_vida', ajuda: 'Só Sistema' },
      { chave: 'rotulo', titulo: 'Rótulo', ajuda: 'Só Planilha' },
      { chave: 'risco', titulo: 'Risco', ajuda: 'Só Planilha' },
      { chave: 'plataforma', titulo: 'Plataforma (sistema)', ajuda: 'Só Dashboard: nome de um sistema do catálogo ou da própria aba' },
      { chave: 'audiencia', titulo: 'Audiência', ajuda: 'Só Dashboard' },
      { chave: 'workspace', titulo: 'Workspace', ajuda: 'Só Dashboard' },
      { chave: 'visoes', titulo: 'Visões', ajuda: 'Só Dashboard' },
      { chave: 'item_tipo', titulo: 'Tipo do item', ajuda: 'Só Dashboard (ex.: Relatório, Painel)' },
      { chave: 'item_nome', titulo: 'Nome do item', ajuda: 'Só Dashboard' },
      STATUS,
    ],
  },
];

/** Colunas da Fonte de Dados que só valem para certos tipos. */
const SO_TIPO: Record<string, TipoAtivo[]> = {
  fabricante: ['SISTEMA'], categoria: ['SISTEMA'], ciclo_vida: ['SISTEMA'],
  rotulo: ['PLANILHA'], risco: ['PLANILHA'],
  plataforma: ['RELATORIO'], audiencia: ['RELATORIO'], workspace: ['RELATORIO'], visoes: ['RELATORIO'], item_tipo: ['RELATORIO'], item_nome: ['RELATORIO'],
};
const NOME_TIPO: Record<TipoAtivo, string> = { INDICADOR: 'Informação', DADO: 'Dado', SISTEMA: 'Sistema', PLANILHA: 'Planilha', RELATORIO: 'Dashboard' };
const TABELA: Record<TipoAtivo, string> = { INDICADOR: 'indicador', DADO: 'dado', SISTEMA: 'sistema', PLANILHA: 'planilha', RELATORIO: 'relatorio' };
const FONTES: TipoAtivo[] = ['SISTEMA', 'PLANILHA', 'RELATORIO'];
const TIPO_FONTE: Record<string, TipoAtivo> = { sistema: 'SISTEMA', planilha: 'PLANILHA', dashboard: 'RELATORIO', 'relatório': 'RELATORIO', relatorio: 'RELATORIO' };

/** Pares aceitos: os simples (vinculos.ts) mais Informação–Dado e Dado–Sistema (com papel). */
type Par = { tabela: string; auditoria: string; a: { tipo: TipoAtivo; coluna: string }; b: { tipo: TipoAtivo; coluna: string }; papel?: boolean };
const PARES: Par[] = [
  { tabela: 'indicador_dado', auditoria: 'INDICADOR_DADO', a: { tipo: 'INDICADOR', coluna: 'indicador_id' }, b: { tipo: 'DADO', coluna: 'dado_id' } },
  { tabela: 'dado_sistema', auditoria: 'DADO_SISTEMA', a: { tipo: 'DADO', coluna: 'dado_id' }, b: { tipo: 'SISTEMA', coluna: 'sistema_id' }, papel: true },
  ...VINCULOS,
];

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
type Pessoa = { id: string; nome: string; cargo: string | null; perfil: string | null; area_id: string | null };

const valor = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim());
const vazioNulo = (v: unknown) => valor(v) || null;
/** Várias opções na mesma célula: separadas por ponto e vírgula ou quebra de linha, sem repetir. */
const varios = (v: unknown) => [...new Set(valor(v).split(/[;\n]/).map((s) => s.trim()).filter(Boolean))];

/** Valida todas as abas; devolve o resultado por linha e os comandos de gravação (vazios se houver erro). */
async function processar(dbReal: D1Database, u: Usuario, abas: Record<string, Linha[]>) {
  const db = comCache(dbReal);
  const total = ABAS.reduce((n, a) => n + (Array.isArray(abas[a.id]) ? abas[a.id].length : 0), 0);
  if (total === 0) throw invalido('importacao_vazia');
  if (total > MAX_LINHAS) throw invalido('importacao_muito_grande');

  // Dados de referência, carregados uma vez.
  const areas = (await dbReal.prepare('SELECT id, nome, ativo FROM area').all<{ id: string; nome: string; ativo: number }>()).results;
  const areaPorNome = new Map(areas.filter((a) => a.ativo).map((a) => [chaveNome(a.nome), a.id]));
  const itensLista = (await dbReal.prepare('SELECT lista, codigo, rotulo FROM config_lista WHERE ativo = 1').all<{ lista: string; codigo: string; rotulo: string }>()).results;
  const pessoas = (
    await dbReal
      .prepare('SELECT p.id, p.nome, p.cargo, pp.perfil, pp.area_id FROM pessoa p LEFT JOIN pessoa_perfil pp ON pp.pessoa_id = p.id WHERE p.ativo = 1')
      .all<Pessoa>()
  ).results;
  const itens: Item[] = [];
  for (const t of Object.keys(TABELA) as TipoAtivo[]) {
    const { results } = await dbReal.prepare(`SELECT id, nome, area_id, status, ativo FROM ${TABELA[t]}`).all<Omit<Item, 'tipo'>>();
    for (const r of results) itens.push({ ...r, tipo: t });
  }
  const chaveItem = (t: TipoAtivo, areaId: string, nome: string) => `${t}|${areaId}|${chaveNome(nome)}`;
  const porChave = new Map(itens.map((i) => [chaveItem(i.tipo, i.area_id, i.nome), i]));

  /** Item ativo (catálogo ou arquivo) pelo nome; com mais de um, vale o da mesma área; ainda ambíguo, é erro. */
  const achar = (campo: string, nomeRef: string, tipos: TipoAtivo[], areaPref: string): Item => {
    let tiposBusca = tipos;
    let nome = nomeRef;
    const prefixo = /^([^:]+):\s*(.+)$/.exec(nomeRef);
    if (prefixo && TIPO_FONTE[chaveNome(prefixo[1])] && tipos.includes(TIPO_FONTE[chaveNome(prefixo[1])])) {
      tiposBusca = [TIPO_FONTE[chaveNome(prefixo[1])]];
      nome = prefixo[2];
    }
    let achados = [...porChave.values()].filter((i) => i.ativo && tiposBusca.includes(i.tipo) && chaveNome(i.nome) === chaveNome(nome));
    if (achados.length > 1) achados = achados.filter((i) => i.area_id === areaPref).length === 1 ? achados.filter((i) => i.area_id === areaPref) : achados;
    if (!achados.length) throw invalido(`${campo}_nao_encontrado`);
    if (achados.length > 1) throw invalido(`${campo}_ambiguo`);
    return achados[0];
  };

  /** Código da lista a partir do código ou do rótulo (sem diferenciar maiúsculas); desconhecido segue cru e falha na validação. */
  const codigo = (lista: string, v: unknown) => {
    const t = valor(v);
    if (!t) return null;
    const k = chaveNome(t);
    return itensLista.find((i) => i.lista === lista && (chaveNome(i.codigo) === k || chaveNome(i.rotulo) === k))?.codigo ?? t;
  };

  /** Pessoa pelo nome, com o perfil exigido na área do dado (a mesma regra da atribuição de responsáveis). */
  const pessoaPor = (campo: 'dono' | 'curador', nome: string, cargo: string, areaId: string) => {
    const perfil = campo === 'dono' ? 'DONO' : 'CURADOR';
    const doNome = pessoas.filter((p) => chaveNome(p.nome) === chaveNome(nome));
    if (!doNome.length) throw invalido(`${campo}_nao_encontrado`);
    const elegiveis = doNome.filter((p) => p.perfil === perfil && (p.area_id === null || p.area_id === areaId));
    const ids = [...new Set(elegiveis.map((p) => p.id))];
    if (!ids.length) throw invalido(`${campo}_inelegivel`);
    if (ids.length > 1) throw invalido(`${campo}_ambiguo`);
    const p = elegiveis[0];
    if (cargo && chaveNome(p.cargo ?? '') !== chaveNome(cargo)) throw invalido(`${campo}_cargo_divergente`);
    return p.id;
  };

  const resultados: Resultado[] = [];
  const comandos: D1PreparedStatement[] = [];
  const contagem: Record<string, number> = {};
  const vistos = new Set<string>();
  /** Vínculos adiados: só dá para resolvê-los depois que todos os itens do arquivo foram registrados. */
  const adiados: { res: Resultado; f: () => void }[] = [];

  // Mesma regra das rotas (#43): Informação–Dado exige a informação editável; Dado–Sistema, o dado;
  // os vínculos simples, ao menos um dos lados. Assim a importação não altera item em fluxo/publicado de outra área.
  const editavel = (it: Item) => it.novo || (Boolean(it.ativo) && temPerfil(u, PERFIS_ESCRITA, it.area_id));
  const vincular = (a: Item, b: Item) => {
    let [x, y] = [a, b];
    let par = PARES.find((p) => p.a.tipo === x.tipo && p.b.tipo === y.tipo);
    if (!par) {
      par = PARES.find((p) => p.a.tipo === y.tipo && p.b.tipo === x.tipo);
      [x, y] = [y, x];
    }
    if (!par) throw invalido('vinculo_nao_permitido');
    const dono = par.tabela === 'indicador_dado' || par.tabela === 'dado_sistema' ? [x] : [x, y];
    if (!dono.some(editavel)) throw negado();
    const papel = par.papel ? 'ORIGEM' : null; // Sistema ↔ Dado pela planilha entra como Origem, sem fonte oficial
    const chave = `${par.tabela}|${x.id}|${y.id}|${papel ?? ''}`;
    if (vistos.has(chave)) return; // o mesmo vínculo pode aparecer nas duas abas
    vistos.add(chave);
    const reg: Record<string, unknown> = { [par.a.coluna]: x.id, [par.b.coluna]: y.id };
    if (papel) {
      Object.assign(reg, { papel, fonte_oficial: 0, modulo_id: null, responsavel_atualizacao_id: null, responsavel_atualizacao_equipe_id: null });
      comandos.push(dbReal.prepare('INSERT INTO dado_sistema (dado_id, sistema_id, papel, fonte_oficial) VALUES (?, ?, ?, 0)').bind(x.id, y.id, papel));
    } else {
      comandos.push(dbReal.prepare(`INSERT INTO ${par.tabela} (${par.a.coluna}, ${par.b.coluna}) VALUES (?, ?)`).bind(x.id, y.id));
    }
    comandos.push(auditar(dbReal, u.id, 'INCLUSAO', par.auditoria, x.id, null, reg));
    contagem.vinculos = (contagem.vinculos ?? 0) + 1;
  };

  for (const aba of ABAS) {
    const linhas = Array.isArray(abas[aba.id]) ? abas[aba.id] : [];
    // Na Fonte de Dados, os sistemas entram primeiro: o dashboard pode apontar para um sistema do próprio arquivo.
    const ordem = [...linhas.keys()].sort((x, y) => Number(chaveNome(valor(linhas[x]?.tipo)) !== 'sistema') - Number(chaveNome(valor(linhas[y]?.tipo)) !== 'sistema') || x - y);
    for (const [i, l] of ordem.map((k) => [k, linhas[k]] as const)) {
      const nome = valor(l && typeof l === 'object' ? l.nome : '');
      const res: Resultado = { aba: aba.id, linha: Number(l?._linha) || i + 2, nome, situacao: 'OK' };
      resultados.push(res);
      try {
        if (!l || typeof l !== 'object') throw invalido('linha_invalida');
        if (valor(l.status) && chaveNome(valor(l.status)) !== 'ativo') throw invalido('status_nao_ativo');
        if (!valor(l.area)) throw invalido('area_obrigatorio');
        const areaId = areaPorNome.get(chaveNome(valor(l.area)));
        if (!areaId) throw invalido('area_invalida');

        let tipo: TipoAtivo = aba.id === 'informacoes' ? 'INDICADOR' : 'DADO';
        const b: Record<string, unknown> = { area_id: areaId, nome: valor(l.nome) };
        const responsaveis: { papel: string; pessoa: string }[] = [];
        let refDados: string[] = [];
        let refInfos: string[] = [];
        let refFontes: string[] = [];
        let plataforma: Item | null = null;

        if (aba.id === 'informacoes') {
          const consumidoras = varios(l.consumidores).map((n) => areaPorNome.get(chaveNome(n)) ?? '');
          if (consumidoras.includes('')) throw invalido('area_consumidora_invalida');
          Object.assign(b, {
            descricao: vazioNulo(l.descricao),
            formula: vazioNulo(l.formula),
            classificacao: codigo('classificacao_informacao', l.classificacao),
            categoria: codigo('categoria_informacao', l.categoria),
            criticidade: codigo('criticidade', l.criticidade),
            frequencia: codigo('frequencia', l.frequencia),
            freq_recertificacao: codigo('freq_recertificacao', l.freq_recertificacao),
            consumidores_areas: consumidoras,
          });
          refDados = varios(l.dados);
          refFontes = varios(l.origem);
        } else if (aba.id === 'dados') {
          const formula = vazioNulo(l.formula_calculo);
          const sn = chaveNome(valor(l.possui_formula));
          Object.assign(b, {
            descricao: vazioNulo(l.descricao),
            lgpd: codigo('lgpd', l.lgpd),
            possui_formula: ['sim', 's'].includes(sn) ? 'sim' : ['não', 'nao', 'n'].includes(sn) ? 'nao' : sn ? 'x' : formula ? 'sim' : null,
            formula_calculo: formula,
            frequencia_atualizacao: codigo('frequencia', l.frequencia),
            criticidade: codigo('criticidade', l.criticidade),
            freq_recertificacao: codigo('freq_recertificacao', l.freq_recertificacao),
          });
          const donos = varios(l.dono_nome);
          if (donos.length > 1) throw invalido('dono_unico');
          const curadores = varios(l.curador_nome);
          if (curadores.length > 1) throw invalido('curador_unico');
          if (donos.length) responsaveis.push({ papel: 'DONO', pessoa: pessoaPor('dono', donos[0], valor(l.dono_cargo), areaId) });
          if (curadores.length) responsaveis.push({ papel: 'CURADOR', pessoa: pessoaPor('curador', curadores[0], valor(l.curador_cargo), areaId) });
          refFontes = varios(l.origem);
        } else {
          const t = TIPO_FONTE[chaveNome(valor(l.tipo))];
          if (!valor(l.tipo)) throw invalido('tipo_obrigatorio');
          if (!t) throw invalido('tipo_invalido');
          tipo = t;
          if (valor(l.localizacao) && t !== 'PLANILHA') throw invalido('localizacao_so_planilha');
          if (valor(l.origem_bruta) && t === 'SISTEMA') throw invalido('origem_bruta_so_planilha_dashboard');
          for (const [k, tipos] of Object.entries(SO_TIPO)) if (valor(l[k]) && !tipos.includes(t)) throw invalido('campo_nao_se_aplica');
          if (valor(l.frequencia) && t === 'SISTEMA') throw invalido('campo_nao_se_aplica');
          Object.assign(b, {
            finalidade: vazioNulo(l.descricao),
            criticidade: codigo('criticidade', l.criticidade),
            freq_recertificacao: codigo('freq_recertificacao', l.freq_recertificacao),
          });
          if (t === 'SISTEMA') Object.assign(b, { fabricante: vazioNulo(l.fabricante), categoria: codigo('categoria_sistema', l.categoria), ciclo_vida: codigo('ciclo_vida', l.ciclo_vida) });
          else Object.assign(b, { frequencia: codigo('frequencia', l.frequencia) });
          if (t === 'PLANILHA') Object.assign(b, { rotulo: vazioNulo(l.rotulo), risco: vazioNulo(l.risco) });
          if (t === 'RELATORIO') {
            Object.assign(b, { audiencia: vazioNulo(l.audiencia), workspace: vazioNulo(l.workspace), visoes: vazioNulo(l.visoes), item_tipo: vazioNulo(l.item_tipo), item_nome: vazioNulo(l.item_nome) });
            if (valor(l.plataforma)) {
              plataforma = achar('plataforma', valor(l.plataforma), ['SISTEMA'], areaId);
              if (!plataforma.novo) b.sistema_id = plataforma.id;
            }
          }
          if (t === 'PLANILHA') Object.assign(b, { localizacao: vazioNulo(l.localizacao) });
          if (t !== 'SISTEMA') Object.assign(b, { origem_nome: vazioNulo(l.origem_bruta) });
          refDados = varios(l.dados);
          refInfos = varios(l.informacoes);
        }

        // Duplicidade dentro do arquivo (o catálogo é conferido por validar → nomeLivre).
        if (nome && porChave.get(chaveItem(tipo, areaId, nome))?.novo) throw invalido('duplicado_no_arquivo');
        const inc = INCLUSAO[tipo];
        const campos = (await inc.validar(db, u, b)) as Record<string, unknown>;
        const id = crypto.randomUUID();
        if (plataforma?.novo) campos.sistema_id = plataforma.id; // sistema do próprio arquivo: ainda não existia na validação
        const novo: Item = { id, tipo, nome: campos.nome as string, area_id: areaId, status: 'PUBLICADO', ativo: 1, novo: true };
        porChave.set(chaveItem(tipo, areaId, novo.nome), novo);
        // biome-ignore lint/suspicious/noExplicitAny: cada módulo tipa os próprios campos
        comandos.push(...inc.comandos(dbReal, u.id, id, campos as any));
        for (const r of responsaveis) {
          comandos.push(
            dbReal.prepare('INSERT INTO ativo_responsavel (tipo_ativo, ativo_id, pessoa_id, equipe_id, papel) VALUES (?, ?, ?, NULL, ?)').bind(tipo, id, r.pessoa, r.papel),
            auditar(dbReal, u.id, 'INCLUSAO', tipo, id, { responsaveis: [] }, { responsavel: { pessoa_id: r.pessoa, papel: r.papel } }),
          );
        }
        contagem[aba.id] = (contagem[aba.id] ?? 0) + 1;

        // Vínculos: resolvidos depois, quando todos os itens do arquivo já estão registrados.
        for (const [campo, nomes, tipos] of [
          ['dado', refDados, ['DADO']],
          ['informacao', refInfos, ['INDICADOR']],
          ['fonte', refFontes, FONTES],
        ] as [string, string[], TipoAtivo[]][]) {
          for (const n of nomes) adiados.push({ res, f: () => vincular(novo, achar(campo, n, tipos, areaId)) });
        }
      } catch (e) {
        if (!(e instanceof ErroValidacao)) throw e;
        res.situacao = 'ERRO';
        res.erro = e.erro;
      }
    }
  }

  for (const { res, f } of adiados) {
    if (res.situacao === 'ERRO') continue; // mantém o primeiro erro da linha
    try {
      f();
    } catch (e) {
      if (!(e instanceof ErroValidacao)) throw e;
      res.situacao = 'ERRO';
      res.erro = e.erro;
    }
  }

  resultados.sort((x, y) => ABAS.findIndex((a) => a.id === x.aba) - ABAS.findIndex((a) => a.id === y.aba) || x.linha - y.linha);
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

  /** Colunas de cada aba, listas controladas, áreas e pessoas elegíveis: o navegador monta o modelo Excel a partir daqui. */
  r.get('/modelo', async (c) => {
    const db = c.env.DB;
    const { results: itens } = await db.prepare('SELECT lista, codigo, rotulo FROM config_lista WHERE ativo = 1 ORDER BY lista, ordem, rotulo').all<{ lista: string; codigo: string; rotulo: string }>();
    const usadas = new Set(ABAS.flatMap((a) => a.colunas.map((col) => col.lista).filter(Boolean)));
    const listas: Record<string, { codigo: string; rotulo: string }[]> = {};
    for (const i of itens) {
      if (!usadas.has(i.lista)) continue;
      listas[i.lista] = [...(listas[i.lista] ?? []), { codigo: i.codigo, rotulo: i.rotulo }];
    }
    const { results: areas } = await db.prepare('SELECT nome FROM area WHERE ativo = 1 ORDER BY nome COLLATE NOCASE').all<{ nome: string }>();
    listas.area = areas.map((a) => ({ codigo: a.nome, rotulo: a.nome }));
    listas.tipo_fonte = Object.values(NOME_TIPO).filter((n) => n !== 'Informação' && n !== 'Dado').map((n) => ({ codigo: n, rotulo: n }));
    listas.sim_nao = ['Sim', 'Não'].map((n) => ({ codigo: n, rotulo: n }));
    listas.status_importacao = [{ codigo: 'Ativo', rotulo: 'Ativo' }];
    // Só nome e cargo de quem pode ser Dono ou Curador (a validação confere o perfil na área de cada dado).
    for (const [chave, perfil] of [['dono', 'DONO'], ['curador', 'CURADOR']] as const) {
      const { results } = await db
        .prepare('SELECT DISTINCT p.nome, p.cargo FROM pessoa p JOIN pessoa_perfil pp ON pp.pessoa_id = p.id WHERE p.ativo = 1 AND pp.perfil = ? ORDER BY p.nome COLLATE NOCASE')
        .bind(perfil)
        .all<{ nome: string; cargo: string | null }>();
      listas[chave] = results.map((p) => ({ codigo: p.cargo ?? '', rotulo: p.nome }));
    }
    return c.json({ abas: ABAS, listas, max_linhas: MAX_LINHAS });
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
