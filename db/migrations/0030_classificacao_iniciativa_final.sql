-- Lista final de Classificação da Iniciativa (#138), definida pela área: substitui os valores provisórios da 0029.
-- Automação e Integração já existiam (só ganham descrição e ordem); itens não são apagados.
INSERT OR IGNORE INTO config_lista (lista, codigo, rotulo, ordem) VALUES
 ('classificacao_iniciativa','GOVERNANCA','Governança de Dados',1),
 ('classificacao_iniciativa','QUALIDADE','Qualidade de Dados',2),
 ('classificacao_iniciativa','ANALYTICS','Analytics',3),
 ('classificacao_iniciativa','AUTOMACAO','Automação',4),
 ('classificacao_iniciativa','INTEGRACAO','Integração',5),
 ('classificacao_iniciativa','SISTEMATIZACAO','Sistematização',6),
 ('classificacao_iniciativa','PROCESSO','Processo',7),
 ('classificacao_iniciativa','IA','Inteligência Artificial',8);

UPDATE config_lista SET ordem = 1, descricao = 'Definição de Data Owner' WHERE lista = 'classificacao_iniciativa' AND codigo = 'GOVERNANCA';
UPDATE config_lista SET ordem = 2, descricao = 'Correção de inconsistências' WHERE lista = 'classificacao_iniciativa' AND codigo = 'QUALIDADE';
UPDATE config_lista SET ordem = 3, descricao = 'Novo dashboard' WHERE lista = 'classificacao_iniciativa' AND codigo = 'ANALYTICS';
UPDATE config_lista SET ordem = 4, descricao = 'Workflow automático' WHERE lista = 'classificacao_iniciativa' AND codigo = 'AUTOMACAO';
UPDATE config_lista SET ordem = 5, descricao = 'Integração entre sistemas' WHERE lista = 'classificacao_iniciativa' AND codigo = 'INTEGRACAO';
UPDATE config_lista SET ordem = 6, descricao = 'Substituição de planilha' WHERE lista = 'classificacao_iniciativa' AND codigo = 'SISTEMATIZACAO';
UPDATE config_lista SET ordem = 7, descricao = 'Simplificação operacional' WHERE lista = 'classificacao_iniciativa' AND codigo = 'PROCESSO';
UPDATE config_lista SET ordem = 8, descricao = 'Agente ou Copilot' WHERE lista = 'classificacao_iniciativa' AND codigo = 'IA';
