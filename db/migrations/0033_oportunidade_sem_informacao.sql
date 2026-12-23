-- Backlog: a oportunidade pode ser registrada sem informação; nesse caso Categoria e Área são escolhidas nela
-- (obrigatórias pela API). Com informação, Categoria e Área vêm dela; categoria/area_id só guardam o que a informação não tem.
-- O registro neutro "Não informado" deixa de existir.
-- SQLite não permite tornar indicador_id opcional: a tabela é recriada (ninguém referencia oportunidade).
CREATE TABLE oportunidade_nova (
  id                        TEXT PRIMARY KEY,
  titulo                    TEXT NOT NULL,
  descricao                 TEXT NOT NULL,
  indicador_id              TEXT REFERENCES indicador(id),
  categoria                 TEXT,                        -- config_lista 'categoria_informacao'
  area_id                   TEXT REFERENCES area(id),
  classificacao_iniciativa  TEXT NOT NULL,
  responsavel_id            TEXT NOT NULL REFERENCES pessoa(id),
  registrado_em             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  criado_por                TEXT REFERENCES pessoa(id),
  atualizado_em             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  atualizado_por            TEXT REFERENCES pessoa(id)
);
-- As que usavam "Não informado" ficam sem informação, categoria e área até serem editadas.
INSERT INTO oportunidade_nova (id, titulo, descricao, indicador_id, classificacao_iniciativa, responsavel_id, registrado_em, criado_por, atualizado_em, atualizado_por)
  SELECT id, titulo, descricao, NULLIF(indicador_id, 'nao-informado'), classificacao_iniciativa, responsavel_id, registrado_em, criado_por, atualizado_em, atualizado_por FROM oportunidade;
DROP TABLE oportunidade;
ALTER TABLE oportunidade_nova RENAME TO oportunidade;
CREATE INDEX ix_oportunidade_indicador ON oportunidade(indicador_id);

-- Remove o registro neutro só se nada mais o usa (se algo usar, ele permanece e deve ser tratado à mão).
DELETE FROM indicador WHERE id = 'nao-informado'
  AND NOT EXISTS (SELECT 1 FROM oportunidade WHERE indicador_id = 'nao-informado')
  AND NOT EXISTS (SELECT 1 FROM indicador_dado WHERE indicador_id = 'nao-informado')
  AND NOT EXISTS (SELECT 1 FROM indicador_consumidor WHERE indicador_id = 'nao-informado')
  AND NOT EXISTS (SELECT 1 FROM indicador_relatorio WHERE indicador_id = 'nao-informado')
  AND NOT EXISTS (SELECT 1 FROM indicador_planilha WHERE indicador_id = 'nao-informado')
  AND NOT EXISTS (SELECT 1 FROM indicador_sistema WHERE indicador_id = 'nao-informado')
  AND NOT EXISTS (SELECT 1 FROM ativo_responsavel WHERE tipo_ativo = 'INDICADOR' AND ativo_id = 'nao-informado');
DELETE FROM config_lista WHERE lista = 'classificacao_informacao' AND codigo = 'NAO_INFORMADO'
  AND NOT EXISTS (SELECT 1 FROM indicador WHERE classificacao = 'NAO_INFORMADO');
