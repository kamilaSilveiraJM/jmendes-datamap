-- Etapa 9 (Equipes, Responsáveis e Consumidores), decisões de 08/12/2026:
-- * Cadastro de Equipe/Grupo com membros (os membros não dão permissão); só o Administrador mantém.
-- * Responsável pode ser pessoa ou equipe; equipe só nos papéis Técnico e Atualização do dado.
--   Dono e Curador continuam sendo pessoas (o fluxo de aprovação não muda).
-- * Novo papel ATUALIZACAO ("Atualização do dado"), usado no dado; o vínculo dado ↔ sistema também
--   indica quem atualiza naquela fonte (pessoa ou equipe).
-- * Consumidor de uma informação: área ou equipe/grupo, com Finalidade de uso e Forma de consumo.
-- ativo_responsavel e indicador_consumidor são recriadas (CHECK e chave mudam); views e gatilhos do grafo
-- que leem essas tabelas são removidos antes e recriados depois. Os registros existentes são copiados.

-- 1. Equipes e membros.
CREATE TABLE equipe (
  id            TEXT PRIMARY KEY,
  nome          TEXT NOT NULL,
  tipo          TEXT NOT NULL DEFAULT 'EQUIPE' CHECK (tipo IN ('EQUIPE','GRUPO')),
  area_id       TEXT REFERENCES area(id),
  descricao     TEXT,
  ativo         INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0,1)),
  criado_em     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  atualizado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX ux_equipe_nome ON equipe(nome COLLATE NOCASE);

CREATE TABLE equipe_membro (
  equipe_id TEXT NOT NULL REFERENCES equipe(id),
  pessoa_id TEXT NOT NULL REFERENCES pessoa(id),
  PRIMARY KEY (equipe_id, pessoa_id)
);
CREATE INDEX ix_equipe_membro_pessoa ON equipe_membro(pessoa_id);

-- 2. Views e gatilhos que dependem das tabelas recriadas.
DROP VIEW vw_grafo_arestas;
DROP VIEW vw_grafo_arestas_p1;
DROP VIEW vw_grafo_arestas_p5;
DROP VIEW vw_dashboard_resumo;
DROP VIEW vw_grafo_nos;
DROP VIEW vw_grafo_nos_p2;
DROP TRIGGER tg_ga_ativo_responsavel_1_ai;
DROP TRIGGER tg_ga_ativo_responsavel_1_au;
DROP TRIGGER tg_ga_ativo_responsavel_1_ad;
DROP TRIGGER tg_ga_indicador_consumidor_1_ai;
DROP TRIGGER tg_ga_indicador_consumidor_1_au;
DROP TRIGGER tg_ga_indicador_consumidor_1_ad;

-- 3. Responsáveis: pessoa ou equipe; papel ATUALIZACAO.
CREATE TABLE ativo_responsavel_nova (
  tipo_ativo TEXT NOT NULL CHECK (tipo_ativo IN ('INDICADOR','DADO','SISTEMA','RELATORIO','PLANILHA')),
  ativo_id   TEXT NOT NULL,
  pessoa_id  TEXT REFERENCES pessoa(id),
  equipe_id  TEXT REFERENCES equipe(id),
  papel      TEXT NOT NULL CHECK (papel IN ('DONO','CURADOR','TECNICO','ATUALIZACAO')),
  CHECK ((pessoa_id IS NULL) <> (equipe_id IS NULL)),
  CHECK (equipe_id IS NULL OR papel IN ('TECNICO','ATUALIZACAO'))
);
-- Cópia integral: se houver registro fora das novas regras, a migração falha (nada é descartado em silêncio).
INSERT INTO ativo_responsavel_nova (tipo_ativo, ativo_id, pessoa_id, papel)
  SELECT tipo_ativo, ativo_id, pessoa_id, papel FROM ativo_responsavel;
DROP TABLE ativo_responsavel;
ALTER TABLE ativo_responsavel_nova RENAME TO ativo_responsavel;
CREATE UNIQUE INDEX ux_ativo_responsavel_pessoa ON ativo_responsavel(tipo_ativo, ativo_id, pessoa_id, papel) WHERE pessoa_id IS NOT NULL;
CREATE UNIQUE INDEX ux_ativo_responsavel_equipe ON ativo_responsavel(tipo_ativo, ativo_id, equipe_id, papel) WHERE equipe_id IS NOT NULL;
CREATE UNIQUE INDEX ux_ativo_responsavel_dono ON ativo_responsavel(tipo_ativo, ativo_id) WHERE papel = 'DONO';
CREATE INDEX ix_ativo_responsavel_pessoa ON ativo_responsavel(pessoa_id);
CREATE INDEX ix_ativo_responsavel_equipe ON ativo_responsavel(equipe_id);

-- 4. Consumidores: área ou equipe/grupo; finalidade de uso e forma de consumo.
CREATE TABLE indicador_consumidor_nova (
  indicador_id  TEXT NOT NULL REFERENCES indicador(id),
  area_id       TEXT REFERENCES area(id),
  equipe_id     TEXT REFERENCES equipe(id),
  tipo_consumo  TEXT,
  frequencia    TEXT,
  finalidade    TEXT,
  forma_consumo TEXT,   -- config_lista 'forma_consumo'
  CHECK ((area_id IS NULL) <> (equipe_id IS NULL))
);
INSERT INTO indicador_consumidor_nova (indicador_id, area_id, tipo_consumo, frequencia)
  SELECT indicador_id, area_id, tipo_consumo, frequencia FROM indicador_consumidor;
DROP TABLE indicador_consumidor;
ALTER TABLE indicador_consumidor_nova RENAME TO indicador_consumidor;
CREATE UNIQUE INDEX ux_indicador_consumidor_area ON indicador_consumidor(indicador_id, area_id) WHERE area_id IS NOT NULL;   -- RN-IND-007
CREATE UNIQUE INDEX ux_indicador_consumidor_equipe ON indicador_consumidor(indicador_id, equipe_id) WHERE equipe_id IS NOT NULL;
CREATE INDEX ix_indicador_consumidor_equipe ON indicador_consumidor(equipe_id);

INSERT INTO config_lista (lista, codigo, rotulo, ordem) VALUES
 ('forma_consumo','DASHBOARD','Dashboard',1),
 ('forma_consumo','RELATORIO_GERENCIAL','Relatório gerencial',2),
 ('forma_consumo','PLANILHA','Planilha',3);

-- 5. Quem atualiza o dado naquela fonte também pode ser uma equipe.
ALTER TABLE dado_sistema ADD COLUMN responsavel_atualizacao_equipe_id TEXT REFERENCES equipe(id);

-- 6. Grafo: equipe como nó; arestas de responsável e de consumidor para pessoa/área ou equipe.
CREATE VIEW vw_grafo_nos_p2 AS
SELECT 'AREA' AS tipo, id, nome, parent_id AS area_id, NULL AS criticidade, NULL AS status FROM area WHERE ativo=1 UNION ALL
SELECT 'PESSOA', id, nome, area_id, NULL, NULL FROM pessoa WHERE ativo=1 UNION ALL
SELECT 'EQUIPE', id, nome, area_id, NULL, NULL FROM equipe WHERE ativo=1;

CREATE VIEW vw_grafo_nos AS
SELECT * FROM vw_grafo_nos_p1 UNION ALL
SELECT * FROM vw_grafo_nos_p2;

CREATE VIEW vw_grafo_arestas_p1 AS
SELECT 'INDICADOR' AS origem_tipo, indicador_id AS origem_id, 'DADO' AS destino_tipo, dado_id AS destino_id, 'COMPOSTO_POR' AS relacao FROM indicador_dado
UNION ALL SELECT 'INDICADOR', indicador_id, CASE WHEN area_id IS NULL THEN 'EQUIPE' ELSE 'AREA' END, COALESCE(area_id, equipe_id), 'CONSUMIDO_POR' FROM indicador_consumidor
UNION ALL SELECT 'INDICADOR', indicador_id, 'RELATORIO', relatorio_id, 'EXIBIDO_EM' FROM indicador_relatorio
UNION ALL SELECT 'INDICADOR', indicador_id, 'PLANILHA', planilha_id, 'USA_PLANILHA' FROM indicador_planilha;

CREATE VIEW vw_grafo_arestas_p5 AS
SELECT tipo_ativo AS origem_tipo, ativo_id AS origem_id, CASE WHEN pessoa_id IS NULL THEN 'EQUIPE' ELSE 'PESSOA' END AS destino_tipo,
  COALESCE(pessoa_id, equipe_id) AS destino_id, papel AS relacao FROM ativo_responsavel
UNION ALL SELECT 'PESSOA', id, 'AREA', area_id, 'LOTADO_EM' FROM pessoa WHERE area_id IS NOT NULL;

CREATE VIEW vw_grafo_arestas AS
SELECT * FROM vw_grafo_arestas_p1 UNION ALL
SELECT * FROM vw_grafo_arestas_p2 UNION ALL
SELECT * FROM vw_grafo_arestas_p3 UNION ALL
SELECT * FROM vw_grafo_arestas_p4 UNION ALL
SELECT * FROM vw_grafo_arestas_p5;

CREATE TRIGGER tg_ga_ativo_responsavel_1_ai AFTER INSERT ON ativo_responsavel BEGIN INSERT INTO grafo_aresta (origem_tipo, origem_id, destino_tipo, destino_id, relacao) SELECT NEW.tipo_ativo, NEW.ativo_id, CASE WHEN NEW.pessoa_id IS NULL THEN 'EQUIPE' ELSE 'PESSOA' END, COALESCE(NEW.pessoa_id, NEW.equipe_id), NEW.papel; END;
CREATE TRIGGER tg_ga_ativo_responsavel_1_au AFTER UPDATE ON ativo_responsavel BEGIN DELETE FROM grafo_aresta WHERE origem_tipo = OLD.tipo_ativo AND origem_id = OLD.ativo_id AND destino_tipo = CASE WHEN OLD.pessoa_id IS NULL THEN 'EQUIPE' ELSE 'PESSOA' END AND destino_id = COALESCE(OLD.pessoa_id, OLD.equipe_id) AND relacao = OLD.papel; INSERT INTO grafo_aresta (origem_tipo, origem_id, destino_tipo, destino_id, relacao) SELECT NEW.tipo_ativo, NEW.ativo_id, CASE WHEN NEW.pessoa_id IS NULL THEN 'EQUIPE' ELSE 'PESSOA' END, COALESCE(NEW.pessoa_id, NEW.equipe_id), NEW.papel; END;
CREATE TRIGGER tg_ga_ativo_responsavel_1_ad AFTER DELETE ON ativo_responsavel BEGIN DELETE FROM grafo_aresta WHERE origem_tipo = OLD.tipo_ativo AND origem_id = OLD.ativo_id AND destino_tipo = CASE WHEN OLD.pessoa_id IS NULL THEN 'EQUIPE' ELSE 'PESSOA' END AND destino_id = COALESCE(OLD.pessoa_id, OLD.equipe_id) AND relacao = OLD.papel; END;
CREATE TRIGGER tg_ga_indicador_consumidor_1_ai AFTER INSERT ON indicador_consumidor BEGIN INSERT INTO grafo_aresta (origem_tipo, origem_id, destino_tipo, destino_id, relacao) SELECT 'INDICADOR', NEW.indicador_id, CASE WHEN NEW.area_id IS NULL THEN 'EQUIPE' ELSE 'AREA' END, COALESCE(NEW.area_id, NEW.equipe_id), 'CONSUMIDO_POR'; END;
CREATE TRIGGER tg_ga_indicador_consumidor_1_au AFTER UPDATE ON indicador_consumidor BEGIN DELETE FROM grafo_aresta WHERE origem_tipo = 'INDICADOR' AND origem_id = OLD.indicador_id AND destino_tipo = CASE WHEN OLD.area_id IS NULL THEN 'EQUIPE' ELSE 'AREA' END AND destino_id = COALESCE(OLD.area_id, OLD.equipe_id) AND relacao = 'CONSUMIDO_POR'; INSERT INTO grafo_aresta (origem_tipo, origem_id, destino_tipo, destino_id, relacao) SELECT 'INDICADOR', NEW.indicador_id, CASE WHEN NEW.area_id IS NULL THEN 'EQUIPE' ELSE 'AREA' END, COALESCE(NEW.area_id, NEW.equipe_id), 'CONSUMIDO_POR'; END;
CREATE TRIGGER tg_ga_indicador_consumidor_1_ad AFTER DELETE ON indicador_consumidor BEGIN DELETE FROM grafo_aresta WHERE origem_tipo = 'INDICADOR' AND origem_id = OLD.indicador_id AND destino_tipo = CASE WHEN OLD.area_id IS NULL THEN 'EQUIPE' ELSE 'AREA' END AND destino_id = COALESCE(OLD.area_id, OLD.equipe_id) AND relacao = 'CONSUMIDO_POR'; END;

-- 7. Painel executivo (sem mudança de conteúdo; recriado porque lê ativo_responsavel).
CREATE VIEW vw_dashboard_resumo AS
SELECT
  (SELECT COUNT(*) FROM indicador WHERE ativo=1) AS total_indicadores,
  (SELECT COUNT(*) FROM dado      WHERE ativo=1) AS total_dados,
  (SELECT COUNT(*) FROM sistema   WHERE ativo=1) AS total_sistemas,
  (SELECT COUNT(*) FROM relatorio WHERE ativo=1) AS total_dashboards,
  (SELECT COUNT(*) FROM dado d WHERE d.ativo=1 AND NOT EXISTS (SELECT 1 FROM ativo_responsavel r WHERE r.tipo_ativo='DADO' AND r.ativo_id=d.id AND r.papel='DONO')) AS dados_sem_dono,
  (SELECT COUNT(*) FROM dado WHERE ativo=1 AND lgpd IS NULL) AS dados_sem_lgpd,
  (SELECT COUNT(*) FROM planilha  WHERE ativo=1) AS total_planilhas;
