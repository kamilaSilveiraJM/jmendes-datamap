-- #23: nome de Planilha único por área (AV-26, decidido com a responsável pelo produto em 08/12/2026),
-- como em Informação, Dado e Sistema. A API também compara sem diferenciar maiúsculas acentuadas.
CREATE UNIQUE INDEX ux_planilha_area_nome ON planilha(area_id, nome COLLATE NOCASE);
