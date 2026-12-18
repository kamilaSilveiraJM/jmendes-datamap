-- Remove o item CRITICA da lista de criticidade (18/12/2026).
-- Se algum ativo ainda usa o valor, o item é apenas inativado (não some o rótulo dos registros existentes);
-- sem uso, é excluído da lista.
UPDATE config_lista SET ativo = 0
 WHERE lista = 'criticidade' AND codigo = 'CRITICA'
   AND (EXISTS (SELECT 1 FROM dado WHERE criticidade = 'CRITICA')
     OR EXISTS (SELECT 1 FROM indicador WHERE criticidade = 'CRITICA')
     OR EXISTS (SELECT 1 FROM sistema WHERE criticidade = 'CRITICA')
     OR EXISTS (SELECT 1 FROM planilha WHERE criticidade = 'CRITICA')
     OR EXISTS (SELECT 1 FROM relatorio WHERE criticidade = 'CRITICA'));

DELETE FROM config_lista
 WHERE lista = 'criticidade' AND codigo = 'CRITICA' AND ativo = 1;
