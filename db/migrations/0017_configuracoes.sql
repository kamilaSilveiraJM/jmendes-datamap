-- Etapa 11 — Configurações (08/12/2026).
-- Novos parâmetros: exigências de cadastro na submissão, periodicidade padrão de revisão,
-- página inicial e avisos do sino. Status inicial segue fixo em Rascunho (não é parâmetro).
INSERT OR IGNORE INTO config_parametro (chave, valor) VALUES
  ('exigir_vinculo_na_submissao', '1'),
  ('exigir_tecnico_na_submissao', '0'),
  ('revisao_padrao', 'ANUAL'),
  ('pagina_inicial', 'visao-geral'),
  ('notificar_revisao', '1'),
  ('notificar_fila', '1');

-- Próxima revisão dos itens já publicados: última publicação + periodicidade do item (ou anual).
UPDATE indicador SET proxima_revisao = date(ultima_revisao, CASE COALESCE(freq_recertificacao, 'ANUAL') WHEN 'TRIMESTRAL' THEN '+3 months' WHEN 'SEMESTRAL' THEN '+6 months' ELSE '+12 months' END)
  WHERE status = 'PUBLICADO' AND ultima_revisao IS NOT NULL AND proxima_revisao IS NULL;
UPDATE dado SET proxima_revisao = date(ultima_revisao, CASE COALESCE(freq_recertificacao, 'ANUAL') WHEN 'TRIMESTRAL' THEN '+3 months' WHEN 'SEMESTRAL' THEN '+6 months' ELSE '+12 months' END)
  WHERE status = 'PUBLICADO' AND ultima_revisao IS NOT NULL AND proxima_revisao IS NULL;
UPDATE sistema SET proxima_revisao = date(ultima_revisao, CASE COALESCE(freq_recertificacao, 'ANUAL') WHEN 'TRIMESTRAL' THEN '+3 months' WHEN 'SEMESTRAL' THEN '+6 months' ELSE '+12 months' END)
  WHERE status = 'PUBLICADO' AND ultima_revisao IS NOT NULL AND proxima_revisao IS NULL;
UPDATE planilha SET proxima_revisao = date(ultima_revisao, CASE COALESCE(freq_recertificacao, 'ANUAL') WHEN 'TRIMESTRAL' THEN '+3 months' WHEN 'SEMESTRAL' THEN '+6 months' ELSE '+12 months' END)
  WHERE status = 'PUBLICADO' AND ultima_revisao IS NOT NULL AND proxima_revisao IS NULL;
UPDATE relatorio SET proxima_revisao = date(ultima_revisao, CASE COALESCE(freq_recertificacao, 'ANUAL') WHEN 'TRIMESTRAL' THEN '+3 months' WHEN 'SEMESTRAL' THEN '+6 months' ELSE '+12 months' END)
  WHERE status = 'PUBLICADO' AND ultima_revisao IS NOT NULL AND proxima_revisao IS NULL;
