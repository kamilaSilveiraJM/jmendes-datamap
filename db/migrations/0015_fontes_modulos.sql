-- Etapa 8 (Fontes de dados): módulos do sistema e atributos do vínculo dado ↔ sistema.
-- Módulo de origem e responsável pela atualização ficam no vínculo (decisão de 08/12/2026).
-- Responsável pela atualização é pessoa até o cadastro de Equipes/Grupos (Etapa 9).
CREATE TABLE sistema_modulo (
  id         TEXT PRIMARY KEY,
  sistema_id TEXT NOT NULL REFERENCES sistema(id),
  nome       TEXT NOT NULL
);
CREATE UNIQUE INDEX ux_sistema_modulo_nome ON sistema_modulo(sistema_id, nome COLLATE NOCASE);

ALTER TABLE dado_sistema ADD COLUMN modulo_id TEXT REFERENCES sistema_modulo(id);
ALTER TABLE dado_sistema ADD COLUMN responsavel_atualizacao_id TEXT REFERENCES pessoa(id);
