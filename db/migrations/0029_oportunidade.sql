-- Backlog de Oportunidades (#135): oportunidades identificadas nas imersões nas áreas, ligadas a uma informação.
-- Classificação da informação e Área não são gravadas: vêm sempre da informação vinculada.
-- As tabelas oportunidade e oportunidade_vinculo da modelagem inicial (rascunho da V2) nunca tiveram API nem tela
-- e têm formato diferente do cadastro definido agora; são substituídas.
DROP TABLE oportunidade_vinculo;
DROP TABLE oportunidade;

CREATE TABLE oportunidade (
  id                        TEXT PRIMARY KEY,
  titulo                    TEXT NOT NULL,
  descricao                 TEXT NOT NULL,
  indicador_id              TEXT NOT NULL REFERENCES indicador(id),
  classificacao_iniciativa  TEXT NOT NULL,        -- config_lista 'classificacao_iniciativa'
  responsavel_id            TEXT NOT NULL REFERENCES pessoa(id),  -- Responsável pela identificação (o cargo vem da pessoa)
  registrado_em             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  criado_por                TEXT REFERENCES pessoa(id),
  atualizado_em             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  atualizado_por            TEXT REFERENCES pessoa(id)
);
CREATE INDEX ix_oportunidade_indicador ON oportunidade(indicador_id);

-- Lista Classificação da Iniciativa (#134). Valores iniciais PROVISÓRIOS: a área de negócio define a lista final
-- em Configurações > Cadastros auxiliares (itens não são apagados; inativam-se).
INSERT INTO config_lista (lista, codigo, rotulo, ordem) VALUES
 ('classificacao_iniciativa','AUTOMACAO','Automação',1),
 ('classificacao_iniciativa','INTEGRACAO','Integração',2);
