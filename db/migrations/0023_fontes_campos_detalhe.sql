-- Fontes de Dados: campos do detalhe de planilha e dashboard.
-- Origem: tipo (SISTEMA, PLANILHA ou RELATORIO) e nome (texto) de onde a fonte é alimentada.
ALTER TABLE planilha ADD COLUMN rotulo TEXT;
ALTER TABLE planilha ADD COLUMN origem_tipo TEXT CHECK (origem_tipo IN ('SISTEMA','PLANILHA','RELATORIO'));
ALTER TABLE planilha ADD COLUMN origem_nome TEXT;

ALTER TABLE relatorio ADD COLUMN workspace TEXT;
ALTER TABLE relatorio ADD COLUMN visoes TEXT;
ALTER TABLE relatorio ADD COLUMN item_tipo TEXT;
ALTER TABLE relatorio ADD COLUMN item_nome TEXT;
ALTER TABLE relatorio ADD COLUMN origem_tipo TEXT CHECK (origem_tipo IN ('SISTEMA','PLANILHA','RELATORIO'));
ALTER TABLE relatorio ADD COLUMN origem_nome TEXT;
