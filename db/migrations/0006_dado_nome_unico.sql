-- #17: nome de Dado único por área (AV-26, decidido com a responsável pelo produto), como no Indicador.
-- A API também compara sem diferenciar maiúsculas acentuadas, que o NOCASE não cobre.
CREATE UNIQUE INDEX ux_dado_area_nome ON dado(area_id, nome COLLATE NOCASE);
