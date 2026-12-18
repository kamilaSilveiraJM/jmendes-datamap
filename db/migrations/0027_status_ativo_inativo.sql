-- Status dos registros simplificado (decisão de 18/12/2026): todo registro nasce Ativo, sem validação de rascunho.
-- O status exibido é Ativo/Inativo (coluna `ativo`); a coluna `status` é mantida por compatibilidade e passa a valer sempre PUBLICADO.
-- Registros que estavam em Rascunho, em validação ou devolvidos tornam-se Ativos; o histórico do fluxo (workflow_evento) é preservado.
UPDATE indicador SET status = 'PUBLICADO' WHERE status <> 'PUBLICADO';
UPDATE dado      SET status = 'PUBLICADO' WHERE status <> 'PUBLICADO';
UPDATE sistema   SET status = 'PUBLICADO' WHERE status <> 'PUBLICADO';
UPDATE planilha  SET status = 'PUBLICADO' WHERE status <> 'PUBLICADO';
UPDATE relatorio SET status = 'PUBLICADO' WHERE status <> 'PUBLICADO';
