import { useEffect, useState } from 'react';

export type Aba = { id: string; titulo: string; somenteAdmin?: boolean };
export type Pagina = {
  rota: string;
  titulo: string;
  descricao: string;
  icone: string;
  somenteAdmin?: boolean;
  /** Módulo ainda sem tela: aparece como "Em breve", com a etapa do plano (docs/05_plano_por_etapas.md). */
  emBreve?: string;
  /** Telas atuais reunidas em abas até a etapa que reformula o módulo. A primeira é a padrão. */
  abas?: Aba[];
};

/**
 * Menu principal (reformulação de 08/12/2026, Etapa 6), a partir das telas de referência.
 * A Pesquisa fica na caixa de busca do topo, fora do menu.
 */
export const MENU: Pagina[] = [
  { rota: 'visao-geral', titulo: 'Visão geral', icone: 'inicio', descricao: 'Acompanhe o mapeamento das informações, suas fontes e responsabilidades.' },
  {
    rota: 'informacoes',
    titulo: 'Informações',
    icone: 'documento',
    descricao: 'Gerencie as informações, seus dados, responsáveis e consumidores.',
    abas: [
      { id: 'informacoes', titulo: 'Informações' },
      { id: 'dados', titulo: 'Dados' },
    ],
  },
  {
    rota: 'mapa',
    titulo: 'Mapa de informações',
    icone: 'mapa',
    descricao: 'Explore os dados, as fontes e as pessoas por trás de cada informação.',
  },
  {
    rota: 'fontes',
    titulo: 'Fontes de dados',
    icone: 'banco',
    descricao: 'Consulte as fontes cadastradas (sistemas, planilhas e dashboards) e seus vínculos com dados e informações.',
    abas: [
      { id: 'todas', titulo: 'Todas as fontes' },
      { id: 'sistemas', titulo: 'Sistemas' },
      { id: 'planilhas', titulo: 'Planilhas' },
      { id: 'dashboards', titulo: 'Dashboards' },
    ],
  },
  {
    rota: 'responsaveis',
    titulo: 'Responsáveis',
    icone: 'pessoa',
    descricao: 'Quem responde pelas informações, atualiza os dados e mantém as fontes.',
    abas: [
      { id: 'vinculos', titulo: 'Vínculos' },
      { id: 'pendencias', titulo: 'Sem Dono e por pessoa' },
    ],
  },
  {
    rota: 'consumidores',
    titulo: 'Consumidores',
    icone: 'camadas',
    descricao: 'Quem utiliza cada informação, para qual finalidade e como ela é acessada.',
  },
  {
    rota: 'configuracoes',
    titulo: 'Configurações',
    icone: 'engrenagem',
    descricao: 'Padrões de cadastro, áreas, pessoas, perfis, listas controladas e importação Excel.',
    abas: [
      { id: 'geral', titulo: 'Geral', somenteAdmin: true },
      { id: 'cadastros', titulo: 'Cadastros auxiliares' },
      { id: 'importacao', titulo: 'Importação Excel' },
      { id: 'perfis', titulo: 'Perfis e permissões', somenteAdmin: true },
      { id: 'notificacoes', titulo: 'Notificações', somenteAdmin: true },
      { id: 'auditoria', titulo: 'Auditoria', somenteAdmin: true },
    ],
  },
];

/** Páginas fora do menu, abertas por outros caminhos (busca do topo). */
export const OCULTAS: Pagina[] = [
  { rota: 'pesquisa', titulo: 'Pesquisa', icone: 'busca', descricao: 'Pesquise qualquer ativo, veja a ficha e exporte para Excel.' },
];

/** Endereços anteriores à reformulação → rota e aba novas. Links e favoritos antigos continuam funcionando. */
const ANTIGAS: Record<string, [string, string?]> = {
  painel: ['visao-geral'],
  dados: ['informacoes', 'dados'],
  sistemas: ['fontes', 'sistemas'],
  planilhas: ['fontes', 'planilhas'],
  dashboards: ['fontes', 'dashboards'],
  areas: ['configuracoes', 'cadastros'],
  administracao: ['configuracoes', 'perfis'],
  governanca: ['responsaveis', 'pendencias'],
};

export const INICIAL = MENU[0].rota;
const partes = () => window.location.hash.replace(/^#\/?/, '').split('?');
const lerRota = () => partes()[0] || INICIAL;
const lerConsulta = () => partes()[1] ?? '';

/** Troca um endereço antigo pelo novo, mantendo os parâmetros (ex.: #/dados?indicador_id=1). */
function redirecionarAntiga() {
  const destino = ANTIGAS[lerRota()];
  if (!destino) return false;
  const q = new URLSearchParams(lerConsulta());
  if (destino[1]) q.set('aba', destino[1]);
  const consulta = q.toString();
  window.location.replace(`#/${destino[0]}${consulta ? `?${consulta}` : ''}`);
  return true;
}

/** Parâmetro da rota atual (#/informacoes?dado_id=…), usado na navegação entre telas. */
export function useParametroRota(nome: string): string {
  const [consulta, setConsulta] = useState(lerConsulta);
  useEffect(() => {
    const ouvir = () => setConsulta(lerConsulta());
    window.addEventListener('hashchange', ouvir);
    return () => window.removeEventListener('hashchange', ouvir);
  }, []);
  return new URLSearchParams(consulta).get(nome) ?? '';
}

/** Rota atual pelo hash (#/fontes). Hash evita configurar fallback de SPA no Pages. */
export function useRota(): string {
  const [rota, setRota] = useState(lerRota);
  useEffect(() => {
    const ouvir = () => {
      if (!redirecionarAntiga()) setRota(lerRota());
    };
    ouvir();
    window.addEventListener('hashchange', ouvir);
    return () => window.removeEventListener('hashchange', ouvir);
  }, []);
  return rota;
}
