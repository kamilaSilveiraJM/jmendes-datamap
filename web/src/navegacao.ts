import { useEffect, useState } from 'react';

export type Pagina = {
  rota: string;
  titulo: string;
  descricao: string;
  somenteAdmin?: boolean;
  /** Módulo ainda sem tela: aparece como "Em breve", com a etapa do plano (docs/05_plano_por_etapas.md). */
  emBreve?: string;
};

/** Menu principal (BRD 7, Modelo de Navegação). */
export const MENU: Pagina[] = [
  { rota: 'dashboard', titulo: 'Dashboard', descricao: 'Visão geral do mapa corporativo de informações.' },
  { rota: 'pesquisa', titulo: 'Pesquisa', descricao: 'Pesquise qualquer ativo, veja a ficha e exporte para Excel.' },
  { rota: 'areas', titulo: 'Áreas', descricao: 'Áreas e gerências e seus ativos de informação.', emBreve: 'Etapa 5' },
  { rota: 'indicadores', titulo: 'Indicadores', descricao: 'Indicadores, dados que os compõem e quem os consome.' },
  { rota: 'dados', titulo: 'Dados', descricao: 'Dados de negócio e onde são usados.' },
  { rota: 'sistemas', titulo: 'Sistemas', descricao: 'Sistemas de origem, destino e consumo dos dados.', emBreve: 'Etapa 1' },
  { rota: 'processos', titulo: 'Processos', descricao: 'Processos que produzem e utilizam informações.', emBreve: 'Etapa 2' },
  { rota: 'relatorios', titulo: 'Relatórios', descricao: 'Relatórios e dashboards publicados.', emBreve: 'Etapa 3' },
  {
    rota: 'planilhas',
    titulo: 'Planilhas',
    descricao: 'Planilhas críticas e onde estão (somente referência, nunca o conteúdo).',
    emBreve: 'Etapa 4',
  },
  {
    rota: 'integracoes',
    titulo: 'Integrações',
    descricao: 'Integrações e fluxos entre sistemas e os dados que trafegam.',
    emBreve: 'V1 (etapa 9)',
  },
  { rota: 'regras', titulo: 'Regras', descricao: 'Premissas, regras e exceções relevantes.', emBreve: 'V1 (etapa 10)' },
  {
    rota: 'mapa',
    titulo: 'Mapa',
    descricao: 'Mapa Corporativo de Informações: navegue a partir de qualquer ativo.',
    emBreve: 'Etapa 6',
  },
  { rota: 'governanca', titulo: 'Governança', descricao: 'Responsáveis, revisões e fluxo de aprovação.' },
  { rota: 'oportunidades', titulo: 'Oportunidades', descricao: 'Oportunidades de melhoria identificadas no mapeamento.', emBreve: 'V2 (etapas 16 e 17)' },
  {
    rota: 'administracao',
    titulo: 'Administração',
    descricao: 'Áreas, pessoas, perfis e listas controladas.',
    somenteAdmin: true,
  },
];

const INICIAL = MENU[0].rota;
const lerRota = () => window.location.hash.replace(/^#\/?/, '').split('?')[0] || INICIAL;
const lerConsulta = () => window.location.hash.split('?')[1] ?? '';

/** Parâmetro da rota atual (#/indicadores?dado_id=…), usado na navegação entre telas. */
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
