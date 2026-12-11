// Cria (ou atualiza) uma pessoa com senha provisória no login por senha (AUTH_SENHA=1).
// Usado para o primeiro Admin; depois, o Admin gera senhas na tela Administração > Pessoas.
// A senha provisória aparece uma única vez no terminal e precisa ser trocada no primeiro acesso.
// Só o hash vai para o banco; o SQL temporário (sem a senha) é apagado ao final.
//
// Uso (na pasta do repositório que a API usa):
//   node scripts/senha/definir_senha.mts --email pessoa@jmendes.com.br --nome "Nome Sobrenome" --admin
//   Banco: --local (padrão; é o banco do wrangler dev usado na rede interna) ou --remote (D1 na Cloudflare).
//   --persist-to <pasta>: banco local em outra pasta (a mesma passada ao wrangler dev), útil para testes.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { gerarHash, senhaProvisoria } from '../../api/src/senha-hash.ts';

const { values } = parseArgs({
  options: {
    email: { type: 'string' },
    nome: { type: 'string' },
    admin: { type: 'boolean', default: false },
    remote: { type: 'boolean', default: false },
    local: { type: 'boolean', default: false },
    'persist-to': { type: 'string' },
  },
});
const email = values.email?.trim().toLowerCase() ?? '';
const nome = values.nome?.trim() ?? '';
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !nome || nome.length > 120) {
  console.error('Informe --email válido e --nome (até 120 caracteres).');
  process.exit(1);
}

const lit = (v: string | number) => (typeof v === 'number' ? String(v) : `'${v.replaceAll("'", "''")}'`);
const senha = senhaProvisoria();
const h = await gerarHash(senha);
const id = crypto.randomUUID();
const agora = new Date().toISOString();

const sql = [
  // Pessoa: cria se o e-mail ainda não existe (perfil inicial CONSULTA, como no pré-cadastro).
  `INSERT INTO pessoa (id, nome, email) SELECT ${lit(id)}, ${lit(nome)}, ${lit(email)} WHERE NOT EXISTS (SELECT 1 FROM pessoa WHERE email = ${lit(email)});`,
  `INSERT INTO pessoa_perfil (pessoa_id, perfil, area_id) SELECT id, 'CONSULTA', NULL FROM pessoa WHERE id = ${lit(id)};`,
  values.admin
    ? `INSERT INTO pessoa_perfil (pessoa_id, perfil, area_id) SELECT id, 'ADMIN', NULL FROM pessoa WHERE email = ${lit(email)} AND NOT EXISTS (SELECT 1 FROM pessoa_perfil pp WHERE pp.pessoa_id = pessoa.id AND pp.perfil = 'ADMIN');`
    : '',
  `INSERT INTO credencial (pessoa_id, hash, sal, iteracoes, trocar_senha, atualizado_em)
     SELECT id, ${lit(h.hash)}, ${lit(h.sal)}, ${h.iteracoes}, 1, ${lit(agora)} FROM pessoa WHERE email = ${lit(email)}
     ON CONFLICT(pessoa_id) DO UPDATE SET hash = excluded.hash, sal = excluded.sal, iteracoes = excluded.iteracoes,
       trocar_senha = 1, tentativas = 0, bloqueado_ate = NULL, atualizado_em = excluded.atualizado_em;`,
  `DELETE FROM sessao WHERE pessoa_id = (SELECT id FROM pessoa WHERE email = ${lit(email)});`,
  `INSERT INTO auditoria (id, pessoa_id, acao, tipo_ativo, ativo_id, depois) SELECT ${lit(crypto.randomUUID())}, NULL, 'ALTERACAO', 'CREDENCIAL', id, '{"origem":"script_definir_senha"}' FROM pessoa WHERE email = ${lit(email)};`,
]
  .filter(Boolean)
  .join('\n');

const api = join(dirname(fileURLToPath(import.meta.url)), '../../api');
const pasta = mkdtempSync(join(tmpdir(), 'datamap-senha-'));
const arquivo = join(pasta, 'senha.sql');
try {
  writeFileSync(arquivo, sql);
  const banco = values.remote ? ['--remote'] : ['--local', ...(values['persist-to'] ? [`--persist-to=${values['persist-to']}`] : [])];
  // Chama o wrangler pelo Node, sem shell: os argumentos não passam por interpretação de linha de comando.
  const wrangler = join(api, '../node_modules/wrangler/bin/wrangler.js');
  const rodar = (args: string[]) => execFileSync(process.execPath, [wrangler, ...args], { cwd: api, stdio: 'inherit' });
  rodar(['d1', 'migrations', 'apply', 'jmendes-datamap', ...banco]);
  rodar(['d1', 'execute', 'jmendes-datamap', ...banco, `--file=${arquivo}`]);
} finally {
  rmSync(pasta, { recursive: true, force: true });
}

console.log(`\nPronto: ${email}${values.admin ? ' (Administrador)' : ''}.`);
console.log(`Senha provisória (aparece só agora; troca obrigatória no 1º acesso): ${senha}\n`);
