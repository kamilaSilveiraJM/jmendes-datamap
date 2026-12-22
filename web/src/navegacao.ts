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
    rota: 'mapa',
    titulo: 'Mapa de informações',
    icone: 'mapa',
    descricao: 'Explore os dados, as fontes e as pessoas por trás de cada informação.',
  },
  {
    rota: 'informacoes',
    titulo: 'Informações',
    icone: 'documento',
    descricao: 'Gerencie as informações e filtre por área responsável e consumidores.',
  },
  {
    rota: 'dados',
    titulo: 'Dados',
    icone: 'tabela',
    descricao: 'Consulte e cadastre os dados que compõem as informações e suas fontes de origem.',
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
    rota: 'oportunidades',
    titulo: 'Backlog de Oportunidades',
    icone: 'lampada',
    descricao: 'Registre as oportunidades identificadas nas imersões nas áreas, ligadas às informações mapeadas.',
  },
  {
    rota: 'configuracoes',
    titulo: 'Configurações',
    icone: 'engrenagem',
    descricao: 'Padrões de cadastro, áreas, pessoas, perfis, listas controladas, importação Excel e auditoria.',
    abas: [
      { id: 'geral', titulo: 'Geral', somenteAdmin: true },
      { id: 'cadastros', titulo: 'Cadastros auxiliares' },
      { id: 'importacao', titulo: 'Importação Excel' },
      { id: 'perfis', titulo: 'Perfis e permissões', somenteAdmin: true },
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
  sistemas: ['fontes', 'sistemas'],
  planilhas: ['fontes', 'planilhas'],
  dashboards: ['fontes', 'dashboards'],
  areas: ['configuracoes', 'cadastros'],
  administracao: ['configuracoes', 'perfis'],
  // Responsáveis e Consumidores saíram do menu (14/12/2026): filtros na lista de Informações; "Sem Dono" na Visão geral.
  governanca: ['visao-geral'],
  responsaveis: ['visao-geral'],
  consumidores: ['informacoes'],
};

export const INICIAL = MENU[0].rota;
const partes = () => window.location.hash.replace(/^#\/?/, '').split('?');
const lerRota = () => partes()[0] || INICIAL;
const lerConsulta = () => partes()[1] ?? '';

/** Troca um endereço antigo pelo novo, mantendo os parâmetros (ex.: #/dados?indicador_id=1). */
function redirecionarAntiga() {
  const q = new URLSearchParams(lerConsulta());
  // Dados era aba de Informações (#/informacoes?aba=dados) e virou módulo próprio.
  const destino: [string, string?] | undefined = lerRota() === 'informacoes' && q.get('aba') === 'dados' ? ['dados'] : ANTIGAS[lerRota()];
  if (!destino) return false;
  q.delete('aba');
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
