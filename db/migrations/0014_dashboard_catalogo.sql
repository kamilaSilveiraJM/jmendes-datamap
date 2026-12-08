-- #22 Etapa 4: catálogo de Dashboards (tabela `relatorio`; o tipo interno segue RELATORIO).
-- Decidido com a responsável pelo produto em 08/12/2026:
-- - AV-04: sem campo "tipo"; todos são dashboards e a ferramenta (Power BI, Excel...) é a Plataforma (sistema_id).
-- - AV-26: nome único por área, como em Informação, Dado, Sistema e Planilha.
ALTER TABLE relatorio DROP COLUMN tipo;
DELETE FROM config_lista WHERE lista = 'tipo_relatorio';
CREATE UNIQUE INDEX ux_relatorio_area_nome ON relatorio(area_id, nome COLLATE NOCASE);
