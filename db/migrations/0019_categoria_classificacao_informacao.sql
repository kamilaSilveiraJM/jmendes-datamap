-- Categoria e Classificação da Informação (14/12/2026), decisões da responsável pelo produto:
-- dois campos opcionais na informação, cada um de uma lista controlada (Configurações > Listas controladas).
-- Só o rótulo do item é guardado (sem descrição).
ALTER TABLE indicador ADD COLUMN categoria TEXT;      -- config_lista 'categoria_informacao'
ALTER TABLE indicador ADD COLUMN classificacao TEXT;  -- config_lista 'classificacao_informacao'

INSERT OR IGNORE INTO config_lista (lista, codigo, rotulo, ordem) VALUES
 ('classificacao_informacao','INDICADOR','Indicador',1),
 ('classificacao_informacao','CONTROLE_OPERACIONAL','Controle Operacional',2),
 ('classificacao_informacao','DIMENSAO_ANALISE','Dimensão de Análise',3),
 ('classificacao_informacao','CADASTRO','Cadastro',4),
 ('classificacao_informacao','DOCUMENTO','Documento',5),
 ('classificacao_informacao','RELATORIO','Relatório',6),
 ('categoria_informacao','ESTRUTURA_ORGANIZACIONAL','Estrutura Organizacional',1),
 ('categoria_informacao','RECRUTAMENTO_SELECAO','Recrutamento e Seleção',2),
 ('categoria_informacao','DESENVOLVIMENTO_TREINAMENTO','Desenvolvimento e Treinamento',3),
 ('categoria_informacao','REMUNERACAO','Remuneração',4),
 ('categoria_informacao','BENEFICIOS','Benefícios',5),
 ('categoria_informacao','FREQUENCIA_JORNADA','Frequência e Jornada',6),
 ('categoria_informacao','FERIAS_AUSENCIAS','Férias e Ausências',7),
 ('categoria_informacao','RETENCAO_MOVIMENTACAO','Retenção e Movimentação',8),
 ('categoria_informacao','SAUDE_SEGURANCA','Saúde e Segurança',9),
 ('categoria_informacao','DIVERSIDADE_INCLUSAO','Diversidade e Inclusão',10),
 ('categoria_informacao','FINANCEIRO_RH','Financeiro de RH',11),
 ('categoria_informacao','GOVERNANCA_COMPLIANCE','Governança e Compliance',12),
 ('categoria_informacao','SERVICOS_FACILITIES','Serviços e Facilities',13);
