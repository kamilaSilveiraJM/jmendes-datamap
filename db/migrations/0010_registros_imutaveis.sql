-- #27 (RN-WKF-003, RNF Auditoria): registros de governança imutáveis.
-- auditoria já é append-only (0001); revisao já barrava UPDATE. Completa: revisao sem DELETE e workflow_evento sem UPDATE/DELETE.
CREATE TRIGGER tg_revisao_no_delete BEFORE DELETE ON revisao BEGIN SELECT RAISE(ABORT,'revisao é imutável'); END;
CREATE TRIGGER tg_workflow_evento_no_update BEFORE UPDATE ON workflow_evento BEGIN SELECT RAISE(ABORT,'workflow_evento é imutável'); END;
CREATE TRIGGER tg_workflow_evento_no_delete BEFORE DELETE ON workflow_evento BEGIN SELECT RAISE(ABORT,'workflow_evento é imutável'); END;
