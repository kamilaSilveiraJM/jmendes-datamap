// Prepara o ambiente de desenvolvimento com login simulado: banco D1 LOCAL (--local, nunca o remoto),
// usuários fictícios por perfil e um catálogo fictício pequeno. Nenhum dado real ou pessoal.
// Uso: npm run dev:simulado:preparar   (depois: npm run dev:api e npm run dev:web)
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { semearCatalogo } from '../../api/test/carga/semente.ts';

const api = join(dirname(fileURLToPath(import.meta.url)), '../../api');
// Argumentos fixos deste script (sem entrada externa); o caminho vai entre aspas.
const wrangler = (args: string) => execSync(`npx wrangler ${args}`, { cwd: api, stdio: 'inherit' });

// 1. Liga o modo simulado só nesta máquina (.dev.vars está no .gitignore e não vai para o deploy).
const devVars = join(api, '.dev.vars');
if (!existsSync(devVars)) {
  writeFileSync(devVars, 'AUTH_SIMULADO=1\nCORS_ORIGIN=http://localhost:5173\n');
  console.log('Criado api/.dev.vars com AUTH_SIMULADO=1.');
}

// 2. Gera o SQL da semente (idempotente: INSERT OR IGNORE).
const linhas: string[] = [];
const literal = (v: unknown) =>
  v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replaceAll("'", "''")}'`;
semearCatalogo(
  {
    exec: () => {}, // BEGIN/COMMIT: o D1 não aceita transação explícita em arquivo
    prepare: (q: string) => ({
      run: (...p: unknown[]) => {
        let i = 0;
        linhas.push(`${q.replace('INSERT INTO', 'INSERT OR IGNORE INTO').replace(/\?/g, () => literal(p[i++]))};`);
      },
    }),
  },
  200,
);

const USUARIOS = [
  ['admin', 'Admin Fictício', 'ADMIN'],
  ['curador', 'Curador Fictício', 'CURADOR'],
  ['dono', 'Dono Fictício', 'DONO'],
  ['entrevistador', 'Entrevistador Fictício', 'ENTREVISTADOR'],
  ['seguranca', 'Segurança e Privacidade Fictício', 'SEGURANCA_PRIVACIDADE'],
  ['consulta', 'Consulta Fictício', 'CONSULTA'],
];
for (const [chave, nome, perfil] of USUARIOS) {
  linhas.push(`INSERT OR IGNORE INTO pessoa (id, entra_oid, nome, area_id) VALUES ('sim-${chave}', 'simulado-${chave}', '${nome}', 'ca0');`);
  linhas.push(`INSERT OR IGNORE INTO pessoa_perfil (pessoa_id, perfil, area_id) VALUES ('sim-${chave}', '${perfil}', NULL);`);
}
// Curador e Dono fictícios respondem por 5 indicadores e 5 dados em rascunho, para testar o fluxo de aprovação.
for (const [tipo, prefixo] of [['INDICADOR', 'ci'], ['DADO', 'cd']]) {
  const ids = [0, 1, 2, 3, 4].map((i) => `'${prefixo}${i}'`).join(', ');
  linhas.push(`UPDATE ${tipo.toLowerCase()} SET status = 'RASCUNHO' WHERE id IN (${ids});`);
  for (const [papel, pessoa] of [['DONO', 'sim-dono'], ['CURADOR', 'sim-curador']]) {
    linhas.push(`DELETE FROM ativo_responsavel WHERE tipo_ativo = '${tipo}' AND papel = '${papel}' AND ativo_id IN (${ids});`);
    linhas.push(
      `INSERT INTO ativo_responsavel (tipo_ativo, ativo_id, pessoa_id, papel) SELECT '${tipo}', id, '${pessoa}', '${papel}' FROM ${tipo.toLowerCase()} WHERE id IN (${ids});`,
    );
  }
}

const arquivo = join(api, '.wrangler', 'semente-simulada.sql');
mkdirSync(dirname(arquivo), { recursive: true });
writeFileSync(arquivo, `${linhas.join('\n')}\n`);

// 3. Migrações e semente no D1 local.
wrangler('d1 migrations apply jmendes-datamap --local');
wrangler(`d1 execute jmendes-datamap --local --file="${arquivo}"`);
console.log(`\nPronto: ${USUARIOS.length} usuários fictícios e catálogo de exemplo no banco local.`);
