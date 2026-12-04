-- 0008 (#24) mantém busca_fts (FTS5, sem acento) sincronizada com os ativos.
-- Gerada por gatilhos: qualquer inclusão, alteração de nome/descrição ou exclusão atualiza o índice.
-- A coluna de texto livre varia por tipo (descricao, finalidade ou transformacao).
-- Inativos continuam no índice; a pesquisa filtra pela vw_grafo_nos (só ativos).

CREATE TRIGGER tg_fts_indicador_ai AFTER INSERT ON indicador BEGIN INSERT INTO busca_fts (tipo, id, nome, descricao) VALUES ('INDICADOR', NEW.id, NEW.nome, NEW.descricao); END;
CREATE TRIGGER tg_fts_indicador_au AFTER UPDATE OF nome, descricao ON indicador BEGIN DELETE FROM busca_fts WHERE tipo = 'INDICADOR' AND id = OLD.id; INSERT INTO busca_fts (tipo, id, nome, descricao) VALUES ('INDICADOR', NEW.id, NEW.nome, NEW.descricao); END;
CREATE TRIGGER tg_fts_indicador_ad AFTER DELETE ON indicador BEGIN DELETE FROM busca_fts WHERE tipo = 'INDICADOR' AND id = OLD.id; END;
INSERT INTO busca_fts (tipo, id, nome, descricao) SELECT 'INDICADOR', id, nome, descricao FROM indicador;

CREATE TRIGGER tg_fts_dado_ai AFTER INSERT ON dado BEGIN INSERT INTO busca_fts (tipo, id, nome, descricao) VALUES ('DADO', NEW.id, NEW.nome, NEW.descricao); END;
CREATE TRIGGER tg_fts_dado_au AFTER UPDATE OF nome, descricao ON dado BEGIN DELETE FROM busca_fts WHERE tipo = 'DADO' AND id = OLD.id; INSERT INTO busca_fts (tipo, id, nome, descricao) VALUES ('DADO', NEW.id, NEW.nome, NEW.descricao); END;
CREATE TRIGGER tg_fts_dado_ad AFTER DELETE ON dado BEGIN DELETE FROM busca_fts WHERE tipo = 'DADO' AND id = OLD.id; END;
INSERT INTO busca_fts (tipo, id, nome, descricao) SELECT 'DADO', id, nome, descricao FROM dado;

CREATE TRIGGER tg_fts_sistema_ai AFTER INSERT ON sistema BEGIN INSERT INTO busca_fts (tipo, id, nome, descricao) VALUES ('SISTEMA', NEW.id, NEW.nome, NEW.finalidade); END;
CREATE TRIGGER tg_fts_sistema_au AFTER UPDATE OF nome, finalidade ON sistema BEGIN DELETE FROM busca_fts WHERE tipo = 'SISTEMA' AND id = OLD.id; INSERT INTO busca_fts (tipo, id, nome, descricao) VALUES ('SISTEMA', NEW.id, NEW.nome, NEW.finalidade); END;
CREATE TRIGGER tg_fts_sistema_ad AFTER DELETE ON sistema BEGIN DELETE FROM busca_fts WHERE tipo = 'SISTEMA' AND id = OLD.id; END;
INSERT INTO busca_fts (tipo, id, nome, descricao) SELECT 'SISTEMA', id, nome, finalidade FROM sistema;

CREATE TRIGGER tg_fts_processo_ai AFTER INSERT ON processo BEGIN INSERT INTO busca_fts (tipo, id, nome, descricao) VALUES ('PROCESSO', NEW.id, NEW.nome, NEW.finalidade); END;
CREATE TRIGGER tg_fts_processo_au AFTER UPDATE OF nome, finalidade ON processo BEGIN DELETE FROM busca_fts WHERE tipo = 'PROCESSO' AND id = OLD.id; INSERT INTO busca_fts (tipo, id, nome, descricao) VALUES ('PROCESSO', NEW.id, NEW.nome, NEW.finalidade); END;
CREATE TRIGGER tg_fts_processo_ad AFTER DELETE ON processo BEGIN DELETE FROM busca_fts WHERE tipo = 'PROCESSO' AND id = OLD.id; END;
INSERT INTO busca_fts (tipo, id, nome, descricao) SELECT 'PROCESSO', id, nome, finalidade FROM processo;

CREATE TRIGGER tg_fts_relatorio_ai AFTER INSERT ON relatorio BEGIN INSERT INTO busca_fts (tipo, id, nome, descricao) VALUES ('RELATORIO', NEW.id, NEW.nome, NEW.finalidade); END;
CREATE TRIGGER tg_fts_relatorio_au AFTER UPDATE OF nome, finalidade ON relatorio BEGIN DELETE FROM busca_fts WHERE tipo = 'RELATORIO' AND id = OLD.id; INSERT INTO busca_fts (tipo, id, nome, descricao) VALUES ('RELATORIO', NEW.id, NEW.nome, NEW.finalidade); END;
CREATE TRIGGER tg_fts_relatorio_ad AFTER DELETE ON relatorio BEGIN DELETE FROM busca_fts WHERE tipo = 'RELATORIO' AND id = OLD.id; END;
INSERT INTO busca_fts (tipo, id, nome, descricao) SELECT 'RELATORIO', id, nome, finalidade FROM relatorio;

CREATE TRIGGER tg_fts_planilha_ai AFTER INSERT ON planilha BEGIN INSERT INTO busca_fts (tipo, id, nome, descricao) VALUES ('PLANILHA', NEW.id, NEW.nome, NEW.finalidade); END;
CREATE TRIGGER tg_fts_planilha_au AFTER UPDATE OF nome, finalidade ON planilha BEGIN DELETE FROM busca_fts WHERE tipo = 'PLANILHA' AND id = OLD.id; INSERT INTO busca_fts (tipo, id, nome, descricao) VALUES ('PLANILHA', NEW.id, NEW.nome, NEW.finalidade); END;
CREATE TRIGGER tg_fts_planilha_ad AFTER DELETE ON planilha BEGIN DELETE FROM busca_fts WHERE tipo = 'PLANILHA' AND id = OLD.id; END;
INSERT INTO busca_fts (tipo, id, nome, descricao) SELECT 'PLANILHA', id, nome, finalidade FROM planilha;

CREATE TRIGGER tg_fts_integracao_ai AFTER INSERT ON integracao BEGIN INSERT INTO busca_fts (tipo, id, nome, descricao) VALUES ('INTEGRACAO', NEW.id, NEW.nome, NEW.transformacao); END;
CREATE TRIGGER tg_fts_integracao_au AFTER UPDATE OF nome, transformacao ON integracao BEGIN DELETE FROM busca_fts WHERE tipo = 'INTEGRACAO' AND id = OLD.id; INSERT INTO busca_fts (tipo, id, nome, descricao) VALUES ('INTEGRACAO', NEW.id, NEW.nome, NEW.transformacao); END;
CREATE TRIGGER tg_fts_integracao_ad AFTER DELETE ON integracao BEGIN DELETE FROM busca_fts WHERE tipo = 'INTEGRACAO' AND id = OLD.id; END;
INSERT INTO busca_fts (tipo, id, nome, descricao) SELECT 'INTEGRACAO', id, nome, transformacao FROM integracao;
