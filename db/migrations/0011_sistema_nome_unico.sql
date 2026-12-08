-- #19: nome de Sistema único por área proprietária (AV-26, decidido com a responsável pelo produto em 08/12/2026),
-- como no Indicador e no Dado. A API também compara sem diferenciar maiúsculas acentuadas, que o NOCASE não cobre.
CREATE UNIQUE INDEX ux_sistema_area_nome ON sistema(area_id, nome COLLATE NOCASE);
