-- Origem dos dados brutos: descrição em texto livre (ex.: módulo do sistema, nome do relatório). Opcional.
ALTER TABLE planilha ADD COLUMN origem_descricao TEXT;
ALTER TABLE relatorio ADD COLUMN origem_descricao TEXT;
