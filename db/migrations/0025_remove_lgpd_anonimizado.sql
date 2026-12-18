-- Remove o item ANONIMIZADO (Dado anonimizado) da lista de classificação LGPD (18/12/2026).
-- Se algum dado ainda usa o valor, o item é apenas inativado (o rótulo dos registros existentes é preservado);
-- sem uso, é excluído da lista.
UPDATE config_lista SET ativo = 0
 WHERE lista = 'lgpd' AND codigo = 'ANONIMIZADO'
   AND EXISTS (SELECT 1 FROM dado WHERE lgpd = 'ANONIMIZADO');

DELETE FROM config_lista
 WHERE lista = 'lgpd' AND codigo = 'ANONIMIZADO' AND ativo = 1;
