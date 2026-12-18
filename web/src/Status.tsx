/** Etapas do histórico de revisões (usado só para rotular eventos antigos em Histórico e auditoria). */
export const STATUS_FLUXO: Record<string, string> = {
  RASCUNHO: 'Rascunho',
  SUBMETIDO: 'Submetido',
  EM_REVISAO: 'Em revisão',
  DEVOLVIDO: 'Devolvido',
  APROVADO: 'Aprovado',
  PUBLICADO: 'Publicado',
};
