-- Registro neutro "Não informado": item da lista Classificação da informação e informação de mesmo nome, vinculados.
-- Serve de opção quando a informação ou a classificação ainda não foi identificada (ex.: oportunidade do Backlog).
-- A informação fica sem área (registro neutro), ativa e publicada.
INSERT OR IGNORE INTO config_lista (lista, codigo, rotulo, descricao, ordem) VALUES
 ('classificacao_informacao','NAO_INFORMADO','Não informado','Classificação ainda não identificada.',
  (SELECT COALESCE(MAX(ordem), 0) + 1 FROM config_lista WHERE lista = 'classificacao_informacao'));

INSERT OR IGNORE INTO indicador (id, nome, descricao, area_id, classificacao, status, ativo) VALUES
 ('nao-informado','Não informado','Registro neutro para quando a informação ainda não foi identificada.',NULL,'NAO_INFORMADO','PUBLICADO',1);
