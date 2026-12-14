-- Login próprio com e-mail e senha (11/12/2026), enquanto o Entra ID não é usado.
-- Só o hash da senha é guardado (PBKDF2-SHA256 com sal por pessoa); a sessão guarda só o hash do token.
CREATE TABLE credencial (
  pessoa_id     TEXT PRIMARY KEY REFERENCES pessoa(id),
  hash          TEXT NOT NULL,              -- base64 do PBKDF2-SHA256
  sal           TEXT NOT NULL,              -- base64, 16 bytes aleatórios
  iteracoes     INTEGER NOT NULL,
  trocar_senha  INTEGER NOT NULL DEFAULT 1 CHECK (trocar_senha IN (0,1)),  -- senha provisória definida pelo Admin
  tentativas    INTEGER NOT NULL DEFAULT 0,  -- falhas seguidas
  bloqueado_ate TEXT,                        -- ISO-8601; bloqueio temporário após falhas seguidas
  atualizado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE sessao (
  token_hash TEXT PRIMARY KEY,               -- SHA-256 do token (o token em si nunca é gravado)
  pessoa_id  TEXT NOT NULL REFERENCES pessoa(id),
  criada_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expira_em  TEXT NOT NULL
);
CREATE INDEX ix_sessao_pessoa ON sessao(pessoa_id);
