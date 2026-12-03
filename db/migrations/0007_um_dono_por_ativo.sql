-- 0007 (#25) um único Dono por ativo (decisão da responsável pelo produto, 03/12/2026).
-- Curadores e Técnicos continuam sem limite. A API troca o Dono numa única transação (substituir: true).
CREATE UNIQUE INDEX ux_ativo_responsavel_dono ON ativo_responsavel(tipo_ativo, ativo_id) WHERE papel = 'DONO';
