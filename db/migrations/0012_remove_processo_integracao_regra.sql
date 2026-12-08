-- Reestruturação dos módulos (decisão da responsável pelo produto em 08/12/2026):
-- saem do produto Processo, Integração e Regra, também do banco. Relatório continua como base do
-- módulo "Dashboard" (catálogo de dashboards; o tipo interno segue RELATORIO).
-- Histórico imutável (auditoria, revisao, workflow_evento) é preservado.
-- As listas de CHECK de ativo_responsavel e oportunidade_vinculo ainda aceitam PROCESSO/INTEGRACAO
-- (mudar exigiria recriar as tabelas); a API não aceita mais esses tipos.

-- 1. Views que leem as tabelas removidas (recriadas no passo 5).
DROP VIEW vw_grafo_nos;
DROP VIEW vw_grafo_nos_p1;
DROP VIEW vw_grafo_nos_p2;
DROP VIEW vw_grafo_arestas;
DROP VIEW vw_grafo_arestas_p1;
DROP VIEW vw_grafo_arestas_p2;
DROP VIEW vw_grafo_arestas_p3;
DROP VIEW vw_grafo_arestas_p4;
DROP VIEW vw_dashboard_resumo;
DROP VIEW vw_vencidos;
DROP VIEW vw_vencidos_p1;
DROP VIEW vw_vencidos_p2;

-- 2. Registros ligados aos tipos removidos (os gatilhos das tabelas somem com elas).
DELETE FROM grafo_aresta WHERE origem_tipo IN ('PROCESSO','INTEGRACAO') OR destino_tipo IN ('PROCESSO','INTEGRACAO');
DELETE FROM busca_fts WHERE tipo IN ('PROCESSO','INTEGRACAO');
DELETE FROM ativo_responsavel WHERE tipo_ativo IN ('PROCESSO','INTEGRACAO');
DELETE FROM oportunidade_vinculo WHERE tipo_ativo = 'PROCESSO';
DELETE FROM alerta WHERE tipo_ativo IN ('PROCESSO','INTEGRACAO');
DELETE FROM recertificacao WHERE tipo_ativo IN ('PROCESSO','INTEGRACAO');

-- 3. Colunas que apontam para processo.
ALTER TABLE dado DROP COLUMN processo_id;
ALTER TABLE oportunidade DROP COLUMN processo_id;

-- 4. Tabelas (vínculos primeiro).
DROP TABLE indicador_processo;
DROP TABLE sistema_processo;
DROP TABLE dado_integracao;
DROP TABLE regra_vinculo;
DROP TABLE integracao;
DROP TABLE processo;
DROP TABLE regra;

-- 5. Views sem os tipos removidos (D1: no máximo 5 termos por SELECT composto).
CREATE VIEW vw_grafo_nos_p1 AS
SELECT 'INDICADOR' AS tipo, id, nome, area_id AS area_id, criticidade AS criticidade, status FROM indicador WHERE ativo=1 UNION ALL
SELECT 'DADO', id, nome, area_id, criticidade, status FROM dado WHERE ativo=1 UNION ALL
SELECT 'SISTEMA', id, nome, area_id, criticidade, status FROM sistema WHERE ativo=1 UNION ALL
SELECT 'RELATORIO', id, nome, area_id, criticidade, status FROM relatorio WHERE ativo=1 UNION ALL
SELECT 'PLANILHA', id, nome, area_id, criticidade, status FROM planilha WHERE ativo=1;

CREATE VIEW vw_grafo_nos_p2 AS
SELECT 'AREA' AS tipo, id, nome, parent_id AS area_id, NULL AS criticidade, NULL AS status FROM area WHERE ativo=1 UNION ALL
SELECT 'PESSOA', id, nome, area_id, NULL, NULL FROM pessoa WHERE ativo=1;

CREATE VIEW vw_grafo_nos AS
SELECT * FROM vw_grafo_nos_p1 UNION ALL
SELECT * FROM vw_grafo_nos_p2;

CREATE VIEW vw_grafo_arestas_p1 AS
SELECT 'INDICADOR' AS origem_tipo, indicador_id AS origem_id, 'DADO' AS destino_tipo, dado_id AS destino_id, 'COMPOSTO_POR' AS relacao FROM indicador_dado
UNION ALL SELECT 'INDICADOR', indicador_id, 'AREA', area_id, 'CONSUMIDO_POR' FROM indicador_consumidor
UNION ALL SELECT 'INDICADOR', indicador_id, 'RELATORIO', relatorio_id, 'EXIBIDO_EM' FROM indicador_relatorio
UNION ALL SELECT 'INDICADOR', indicador_id, 'PLANILHA', planilha_id, 'USA_PLANILHA' FROM indicador_planilha;

CREATE VIEW vw_grafo_arestas_p2 AS
SELECT 'DADO' AS origem_tipo, dado_id AS origem_id, 'SISTEMA' AS destino_tipo, sistema_id AS destino_id, papel AS relacao FROM dado_sistema
UNION ALL SELECT 'DADO', dado_id, 'PLANILHA', planilha_id, 'ARMAZENADO_EM' FROM dado_planilha
UNION ALL SELECT 'RELATORIO', relatorio_id, 'DADO', dado_id, 'CONSOME' FROM relatorio_dado
UNION ALL SELECT 'PLANILHA', planilha_id, 'SISTEMA', sistema_id, 'LIGADA_A' FROM planilha_sistema;

CREATE VIEW vw_grafo_arestas_p3 AS
SELECT 'RELATORIO' AS origem_tipo, id AS origem_id, 'SISTEMA' AS destino_tipo, sistema_id AS destino_id, 'EXECUTA_EM' AS relacao FROM relatorio WHERE sistema_id IS NOT NULL
UNION ALL SELECT 'INDICADOR', id, 'AREA', area_id, 'PERTENCE_A' FROM indicador WHERE area_id IS NOT NULL;

CREATE VIEW vw_grafo_arestas_p4 AS
SELECT 'DADO' AS origem_tipo, id AS origem_id, 'AREA' AS destino_tipo, area_id AS destino_id, 'PERTENCE_A' AS relacao FROM dado WHERE area_id IS NOT NULL
UNION ALL SELECT 'SISTEMA', id, 'AREA', area_id, 'PERTENCE_A' FROM sistema WHERE area_id IS NOT NULL
UNION ALL SELECT 'RELATORIO', id, 'AREA', area_id, 'PERTENCE_A' FROM relatorio WHERE area_id IS NOT NULL
UNION ALL SELECT 'PLANILHA', id, 'AREA', area_id, 'PERTENCE_A' FROM planilha WHERE area_id IS NOT NULL;

CREATE VIEW vw_grafo_arestas AS
SELECT * FROM vw_grafo_arestas_p1 UNION ALL
SELECT * FROM vw_grafo_arestas_p2 UNION ALL
SELECT * FROM vw_grafo_arestas_p3 UNION ALL
SELECT * FROM vw_grafo_arestas_p4 UNION ALL
SELECT * FROM vw_grafo_arestas_p5;

-- Painel Executivo (RF-DASH-001). Filtros por área aplicados na API.
CREATE VIEW vw_dashboard_resumo AS
SELECT
  (SELECT COUNT(*) FROM indicador WHERE ativo=1) AS total_indicadores,
  (SELECT COUNT(*) FROM dado      WHERE ativo=1) AS total_dados,
  (SELECT COUNT(*) FROM sistema   WHERE ativo=1) AS total_sistemas,
  (SELECT COUNT(*) FROM relatorio WHERE ativo=1) AS total_dashboards,
  (SELECT COUNT(*) FROM dado d WHERE d.ativo=1 AND NOT EXISTS (SELECT 1 FROM ativo_responsavel r WHERE r.tipo_ativo='DADO' AND r.ativo_id=d.id AND r.papel='DONO')) AS dados_sem_dono,
  (SELECT COUNT(*) FROM dado WHERE ativo=1 AND lgpd IS NULL) AS dados_sem_lgpd,
  (SELECT COUNT(*) FROM planilha  WHERE ativo=1) AS total_planilhas;

CREATE VIEW vw_vencidos_p1 AS
SELECT 'INDICADOR' AS tipo_ativo, id, nome, area_id, proxima_revisao FROM indicador WHERE ativo=1 AND proxima_revisao < date('now')
UNION ALL SELECT 'DADO', id, nome, area_id, proxima_revisao FROM dado WHERE ativo=1 AND proxima_revisao < date('now')
UNION ALL SELECT 'SISTEMA', id, nome, area_id, proxima_revisao FROM sistema WHERE ativo=1 AND proxima_revisao < date('now');

CREATE VIEW vw_vencidos_p2 AS
SELECT 'RELATORIO' AS tipo_ativo, id, nome, area_id, proxima_revisao FROM relatorio WHERE ativo=1 AND proxima_revisao < date('now')
UNION ALL SELECT 'PLANILHA', id, nome, area_id, proxima_revisao FROM planilha WHERE ativo=1 AND proxima_revisao < date('now');

CREATE VIEW vw_vencidos AS
SELECT * FROM vw_vencidos_p1 UNION ALL
SELECT * FROM vw_vencidos_p2;
