/**
 * Status agrupados para a tela (decisão de 08/12/2026): o fluxo de aprovação continua com 5 situações,
 * mas a tela mostra Rascunho, Em validação (Submetido e Em revisão), Devolvido e Validada (Publicado).
 */
export const GRUPO: Record<string, 'RASCUNHO' | 'EM_VALIDACAO' | 'DEVOLVIDO' | 'VALIDADA'> = {
  RASCUNHO: 'RASCUNHO',
  SUBMETIDO: 'EM_VALIDACAO',
  EM_REVISAO: 'EM_VALIDACAO',
  DEVOLVIDO: 'DEVOLVIDO',
  APROVADO: 'VALIDADA',
  PUBLICADO: 'VALIDADA',
};
export const ROTULO_GRUPO: Record<string, string> = {
  RASCUNHO: 'Rascunho',
  EM_VALIDACAO: 'Em validação',
  DEVOLVIDO: 'Devolvido',
  VALIDADA: 'Validada',
};
/** Etapas do fluxo, para o painel de aprovação e o histórico (onde a diferença importa). */
export const STATUS_FLUXO: Record<string, string> = {
  RASCUNHO: 'Rascunho',
  SUBMETIDO: 'Submetido',
  EM_REVISAO: 'Em revisão',
  DEVOLVIDO: 'Devolvido',
  APROVADO: 'Aprovado',
  PUBLICADO: 'Publicado',
};
const SIMBOLO: Record<string, string> = { RASCUNHO: '–', EM_VALIDACAO: '!', DEVOLVIDO: '↩', VALIDADA: '✓' };

/** Selo de status agrupado; o título mostra a etapa exata do fluxo. Aceita também o grupo já calculado. */
export function SeloStatus({ status, inativo }: { status: string; inativo?: boolean }) {
  const grupo = GRUPO[status] ?? status;
  return (
    <span className={`selo selo-${grupo.toLowerCase()}`} title={STATUS_FLUXO[status] ? `Etapa do fluxo: ${STATUS_FLUXO[status]}` : undefined}>
      <span aria-hidden="true">{SIMBOLO[grupo] ?? ''}</span> {ROTULO_GRUPO[grupo] ?? status}
      {inativo ? ' (inativo)' : ''}
    </span>
  );
}
