-- Detalhe da informação (14/12/2026), decisões da responsável pelo produto:
-- * Aba "Origem": a informação liga-se a planilhas, dashboards e agora também a sistemas.
--   O antigo campo "Dashboard de origem" (indicador.relatorio_origem_id) vira vínculo em indicador_relatorio.
-- * Consumidores: só áreas. Consumidores do tipo equipe/grupo saem (guardados em tabela de arquivo).
-- * Responsáveis ficam só no dado: os da informação saem (guardados em tabela de arquivo) e a aprovação
--   passa a ser do perfil Dono da área responsável da informação.
-- Nada é apagado sem cópia: as tabelas *_arquivo permitem consultar ou restaurar.

-- 1. Informação ↔ sistema (aba Origem).
CREATE TABLE indicador_sistema (
  indicador_id TEXT NOT NULL REFERENCES indicador(id),
  sistema_id   TEXT NOT NULL REFERENCES sistema(id),
  PRIMARY KEY (indicador_id, sistema_id)
);
CREATE INDEX ix_indicador_sistema_sistema ON indicador_sistema(sistema_id);

CREATE TRIGGER tg_ga_indicador_sistema_1_ai AFTER INSERT ON indicador_sistema BEGIN INSERT INTO grafo_aresta (origem_tipo, origem_id, destino_tipo, destino_id, relacao) SELECT 'INDICADOR', NEW.indicador_id, 'SISTEMA', NEW.sistema_id, 'USA_SISTEMA'; END;
CREATE TRIGGER tg_ga_indicador_sistema_1_au AFTER UPDATE ON indicador_sistema BEGIN DELETE FROM grafo_aresta WHERE origem_tipo = 'INDICADOR' AND origem_id = OLD.indicador_id AND destino_tipo = 'SISTEMA' AND destino_id = OLD.sistema_id AND relacao = 'USA_SISTEMA'; INSERT INTO grafo_aresta (origem_tipo, origem_id, destino_tipo, destino_id, relacao) SELECT 'INDICADOR', NEW.indicador_id, 'SISTEMA', NEW.sistema_id, 'USA_SISTEMA'; END;
CREATE TRIGGER tg_ga_indicador_sistema_1_ad AFTER DELETE ON indicador_sistema BEGIN DELETE FROM grafo_aresta WHERE origem_tipo = 'INDICADOR' AND origem_id = OLD.indicador_id AND destino_tipo = 'SISTEMA' AND destino_id = OLD.sistema_id AND relacao = 'USA_SISTEMA'; END;

DROP VIEW vw_grafo_arestas;
DROP VIEW vw_grafo_arestas_p1;
CREATE VIEW vw_grafo_arestas_p1 AS
SELECT 'INDICADOR' AS origem_tipo, indicador_id AS origem_id, 'DADO' AS destino_tipo, dado_id AS destino_id, 'COMPOSTO_POR' AS relacao FROM indicador_dado
UNION ALL SELECT 'INDICADOR', indicador_id, CASE WHEN area_id IS NULL THEN 'EQUIPE' ELSE 'AREA' END, COALESCE(area_id, equipe_id), 'CONSUMIDO_POR' FROM indicador_consumidor
UNION ALL SELECT 'INDICADOR', indicador_id, 'RELATORIO', relatorio_id, 'EXIBIDO_EM' FROM indicador_relatorio
UNION ALL SELECT 'INDICADOR', indicador_id, 'PLANILHA', planilha_id, 'USA_PLANILHA' FROM indicador_planilha
UNION ALL SELECT 'INDICADOR', indicador_id, 'SISTEMA', sistema_id, 'USA_SISTEMA' FROM indicador_sistema;
CREATE VIEW vw_grafo_arestas AS
SELECT * FROM vw_grafo_arestas_p1 UNION ALL
SELECT * FROM vw_grafo_arestas_p2 UNION ALL
SELECT * FROM vw_grafo_arestas_p3 UNION ALL
SELECT * FROM vw_grafo_arestas_p4 UNION ALL
SELECT * FROM vw_grafo_arestas_p5;

-- 2. Dashboard de origem → vínculo da aba Origem (o campo antigo fica no banco, sem uso na tela).
INSERT OR IGNORE INTO indicador_relatorio (indicador_id, relatorio_id)
  SELECT id, relatorio_origem_id FROM indicador WHERE relatorio_origem_id IS NOT NULL;

-- 3. Consumidores: só áreas. Equipes/grupos consumidores vão para o arquivo.
CREATE TABLE indicador_consumidor_arquivo AS SELECT *, strftime('%Y-%m-%dT%H:%M:%fZ','now') AS arquivado_em FROM indicador_consumidor WHERE equipe_id IS NOT NULL;
DELETE FROM indicador_consumidor WHERE equipe_id IS NOT NULL;

-- 4. Responsáveis da informação vão para o arquivo (responsável fica só no dado).
CREATE TABLE ativo_responsavel_arquivo AS SELECT *, strftime('%Y-%m-%dT%H:%M:%fZ','now') AS arquivado_em FROM ativo_responsavel WHERE tipo_ativo = 'INDICADOR';
DELETE FROM ativo_responsavel WHERE tipo_ativo = 'INDICADOR';
