-- 0005 (#12) perfil único por pessoa e escopo.
-- A PK (pessoa_id, perfil, area_id) não impede duplicados quando area_id é NULL (perfil global),
-- porque no SQLite NULL é sempre distinto. O índice por expressão fecha essa brecha.
CREATE UNIQUE INDEX ux_pessoa_perfil_escopo ON pessoa_perfil(pessoa_id, perfil, COALESCE(area_id, ''));
CREATE INDEX ix_area_parent ON area(parent_id);
