import { useEffect, useState } from 'react';

export type Pagina = {
  rota: string;
  titulo: string;
  descricao: string;
  somenteAdmin?: boolean;
  /** Módulo ainda sem tela: aparece como "Em breve", com a etapa do plano (docs/05_plano_por_etapas.md). */
  emBreve?: string;
};

/** Menu principal (reestruturado em 08/12/2026). A Pesquisa fica na caixa de busca do topo, fora do menu. */
export const MENU: Pagina[] = [
  { rota: 'painel', titulo: 'Painel Executivo', descricao: 'Visão geral do catálogo de informações.' },
  { rota: 'informacoes', titulo: 'Informação', descricao: 'Informações (indicadores), os dados que as compõem e quem as consome.' },
  { rota: 'dados', titulo: 'Dado', descricao: 'Dados de negócio e onde são usados.' },
  { rota: 'sistemas', titulo: 'Sistema', descricao: 'Sistemas de origem, destino e consumo dos dados.' },
  {
    rota: 'planilhas',
    titulo: 'Planilha',
    descricao: 'Planilhas críticas e onde estão (somente referência, nunca o conteúdo).',
    emBreve: 'Etapa 3',
  },
  {
    rota: 'dashboards',
    titulo: 'Dashboard',
    descricao: 'Catálogo de dashboards (Power BI e outros) e das informações e dados que exibem.',
    emBreve: 'Etapa 4',
  },
  { rota: 'areas', titulo: 'Áreas', descricao: 'Áreas e gerências e seus ativos de informação.', emBreve: 'Etapa 5' },
  {
    rota: 'mapa',
    titulo: 'Mapa',
    descricao: 'Mapa Corporativo de Informações: navegue a partir de qualquer ativo.',
    emBreve: 'Etapa 6',
  },
  { rota: 'governanca', titulo: 'Governança', descricao: 'Responsáveis, revisões e fluxo de aprovação.' },
  { rota: 'oportunidades', titulo: 'Oportunidades', descricao: 'Oportunidades de melhoria identificadas no mapeamento.', emBreve: 'V2 (etapas 14 e 15)' },
  {
    rota: 'administracao',
    titulo: 'Administração',
    descricao: 'Áreas, pessoas, perfis e listas controladas.',
    somenteAdmin: true,
  },
];

/** Páginas fora do menu, abertas por outros caminhos (busca do topo). */
export const OCULTAS: Pagina[] = [
  { rota: 'pesquisa', titulo: 'Pesquisa', descricao: 'Pesquise qualquer ativo, veja a ficha e exporte para Excel.' },
];

const INICIAL = MENU[0].rota;
const lerRota = () => window.location.hash.replace(/^#\/?/, '').split('?')[0] || INICIAL;
const lerConsulta = () => window.location.hash.split('?')[1] ?? '';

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

/** Rota atual pelo hash (#/dados). Hash evita configurar fallback de SPA no Pages. */
export function useRota(): string {
  const [rota, setRota] = useState(lerRota);
  useEffect(() => {
    const ouvir = () => setRota(lerRota());
    window.addEventListener('hashchange', ouvir);
    return () => window.removeEventListener('hashchange', ouvir);
  }, []);
  return rota;
}
