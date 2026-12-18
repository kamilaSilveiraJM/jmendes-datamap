-- Remove as listas de confidencialidade, qualidade e confiabilidade (18/12/2026): deixaram de ser usadas.
-- As colunas do dado ficam como estão (sem uso), para não perder o que já foi gravado.
DELETE FROM config_lista WHERE lista IN ('confidencialidade', 'qualidade', 'confiabilidade');
