import { gerarXlsx, letra } from './xlsx';

/** Modelo Excel da importação (Etapa 12, #28): monta o .xlsx a partir do que a API devolve em /importacao/modelo. */

export type Coluna = { chave: string; titulo: string; obrigatorio?: boolean; lista?: string; opcoes?: string; multi?: boolean; ajuda?: string };
export type AbaModelo = { id: string; titulo: string; colunas: Coluna[] };
export type Modelo = { abas: AbaModelo[]; listas: Record<string, { codigo: string; rotulo: string }[]>; max_linhas: number };

export const NOME_LISTA: Record<string, string> = {
  criticidade: 'Criticidade',
  frequencia: 'Periodicidade',
  lgpd: 'LGPD',
  categoria_sistema: 'Categoria do sistema',
  ciclo_vida: 'Ciclo de vida',
  classificacao_informacao: 'Classificação da informação',
  categoria_informacao: 'Categoria da informação',
  area: 'Áreas',
  sim_nao: 'Sim / Não',
  responsavel: 'Responsáveis (nome)',
};

const cabecalho = (c: Coluna) => (c.obrigatorio ? `${c.titulo} *` : c.titulo);

/** Linhas de exemplo (só orientação: ficam em abas "Exemplo ..." que a importação ignora). */
const EXEMPLOS: Record<string, Record<string, string>[]> = {
  informacoes: [
    {
      nome: 'Taxa de turnover',
      descricao: 'Percentual de desligamentos sobre o quadro médio do mês',
      formula: 'Desligamentos ÷ quadro médio × 100',
      area: '(nome da área)',
      consumidores: '(área); (área)',
      dados: 'Admissões; Desligamentos',
      origem: 'Planilha: Controle de quadro',
    },
  ],
  dados: [
    {
      nome: 'Admissões',
      descricao: 'Quantidade de pessoas admitidas no mês',
      possui_formula: 'Não',
      area: '(nome da área)',
      dono_nome: '(pessoa do cadastro de Responsáveis)',
      curador_nome: '(pessoa do cadastro de Responsáveis)',
      origem: 'Folha de pagamento',
    },
  ],
  sistemas: [{ nome: 'Folha de pagamento', descricao: 'Folha e ponto', area: '(nome da área)', fabricante: 'Fornecedor X', dados: 'Admissões', informacoes: 'Taxa de turnover' }],
  planilhas: [{ nome: 'Controle de quadro', descricao: 'Planilha mensal do quadro', area: '(nome da área)', localizacao: 'https://exemplo.com/controle', origem_bruta: 'Extração da folha', origem_descricao: 'Sistema Folha, módulo Ponto', dados: 'Admissões' }],
  dashboards: [{ nome: 'Painel de pessoas', descricao: 'Painel gerencial', area: '(nome da área)', localizacao: 'https://exemplo.com/painel', origem_bruta: 'Folha de pagamento', origem_descricao: 'Relatório mensal de headcount', informacoes: 'Taxa de turnover' }],
};

export function gerarModelo(m: Modelo): Blob {
  // Aba Listas: uma coluna por lista (Responsáveis ganham a coluna do cargo ao lado); colunas de escolha única viram lista suspensa.
  const colunasLista: { chave: string; titulo: string; valores: string[] }[] = [];
  for (const [chave, v] of Object.entries(m.listas)) {
    colunasLista.push({ chave, titulo: NOME_LISTA[chave] ?? chave, valores: v.map((i) => i.rotulo) });
    if (chave === 'responsavel') colunasLista.push({ chave: `${chave}_cargo`, titulo: (NOME_LISTA[chave] ?? chave).replace('(nome)', '(cargo)'), valores: v.map((i) => i.codigo) });
  }
  const refDe = (chave?: string) => {
    const i = colunasLista.findIndex((c) => c.chave === chave);
    return i < 0 ? null : `Listas!$${letra(i)}$2:$${letra(i)}$${Math.max(2, colunasLista[i].valores.length + 1)}`;
  };
  const maior = Math.max(1, ...colunasLista.map((c) => c.valores.length));
  const instrucoes = [
    ['COMO PREENCHER O MODELO DE IMPORTAÇÃO'],
    [''],
    ['PASSO A PASSO'],
    ['1', 'Preencha uma linha por item, nas abas Informações, Dados, Sistemas, Planilhas e Dashboards (veja as abas "Exemplo ..." para orientação). Colunas com * são obrigatórias.'],
    ['2', 'Colunas com lista suspensa: escolha o valor na seta da célula. Os valores válidos estão na aba Listas.'],
    ['3', 'Colunas de vários valores (Áreas Consumidoras, Dados vinculados, Informações vinculadas): escreva os nomes separados por ponto e vírgula ( ; ).'],
    ['4', 'Vínculos usam o nome do item: ele pode já estar no catálogo ou ser uma linha de outra aba deste arquivo. Se uma fonte tiver o mesmo nome de outro tipo, escreva Tipo: Nome (ex.: Planilha: Folha).'],
    ['5', 'Registre só metadados (nome, descrição, localização). Nunca cole dados pessoais nem o conteúdo das planilhas.'],
    ['6', 'Salve como .xlsx e envie em Configurações > Importação Excel. O sistema mostra os erros por aba e linha antes de gravar.'],
    ['7', 'Tudo entra como Ativo, sem etapa de validação; para desativar um registro, use o botão Inativar na tela.'],
    [''],
    ['REGRAS IMPORTANTES'],
    ['•', 'Dono e Curador do dado: um de cada, qualquer pessoa ativa do cadastro de Responsáveis (Configurações > Cadastros auxiliares). O Cargo é só conferência e precisa bater com o cadastro.'],
    ['•', 'Origem da Informação e Origem do dado: uma só fonte, que pode já estar no catálogo ou ser uma linha das abas Sistemas, Planilhas ou Dashboards.'],
    ['•', 'Sistemas, Planilhas e Dashboards: o vínculo com dados entra uma vez só, mesmo que apareça nas duas abas. Sistema ligado a dado entra como Origem, sem fonte oficial.'],
    ['•', `Limite: ${m.max_linhas} linhas por arquivo (somando as abas).`],
    [''],
    ['COLUNAS DE CADA ABA'],
    ['Aba', 'Coluna', 'Obrigatória', 'Como preencher'],
    ...m.abas.flatMap((a) =>
      a.colunas.map((c) => [
        a.titulo,
        c.titulo,
        c.obrigatorio ? 'Sim' : '',
        c.ajuda ?? (c.lista ? `Escolha na lista: ${NOME_LISTA[c.lista] ?? c.lista}` : c.multi ? 'Vários valores, separados por ;' : 'Texto livre'),
      ]),
    ),
  ];
  const exemplo = (a: AbaModelo) => ({
    nome: `Exemplo ${a.titulo}`.slice(0, 31),
    linhas: [a.colunas.map(cabecalho), ...(EXEMPLOS[a.id] ?? []).map((l) => a.colunas.map((c) => l[c.chave] ?? ''))],
    larguras: a.colunas.map((c) => Math.max(18, c.titulo.length + 4)),
  });
  return gerarXlsx([
    { nome: 'Instruções', linhas: instrucoes, larguras: [26, 48, 12, 90] },
    ...m.abas.map((a) => ({
      nome: a.titulo,
      linhas: [a.colunas.map(cabecalho)],
      larguras: a.colunas.map((c) => Math.max(18, c.titulo.length + 4)),
      listas: a.colunas.flatMap((c, i) => {
        const ref = c.multi ? null : refDe(c.lista ?? c.opcoes);
        return ref ? [{ coluna: i, ref }] : [];
      }),
    })),
    {
      nome: 'Listas',
      linhas: [colunasLista.map((c) => c.titulo), ...Array.from({ length: maior }, (_, i) => colunasLista.map((c) => c.valores[i] ?? ''))],
      larguras: colunasLista.map(() => 26),
    },
    ...m.abas.map(exemplo),
  ]);
}
