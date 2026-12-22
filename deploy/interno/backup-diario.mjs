// Cópia consistente do banco D1 local (VACUUM INTO: seguro com a API em uso). Uso: node backup-diario.mjs <pasta do estado> <pasta de destino> <dias a guardar>
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

const [origem, destino, diasTexto = '14'] = process.argv.slice(2);
const dias = Number(diasTexto);
if (!origem || !destino || !Number.isInteger(dias) || dias < 1) throw new Error('Uso: node backup-diario.mjs <origem> <destino> <dias>');

const pastaD1 = join(origem, 'v3', 'd1', 'miniflare-D1DatabaseObject');
const carimbo = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const saida = join(destino, carimbo);
mkdirSync(saida, { recursive: true });

let copiados = 0;
for (const nome of readdirSync(pastaD1).filter((n) => n.endsWith('.sqlite'))) {
  const db = new DatabaseSync(join(pastaD1, nome), { readOnly: true });
  try {
    db.exec(`VACUUM INTO '${join(saida, nome).replaceAll("'", "''")}'`);
    copiados++;
  } finally {
    db.close();
  }
}
console.log(`${new Date().toISOString()} backup ok: ${copiados} banco(s) em ${saida}`);

// Retenção: apaga cópias com nome de data (aaaammdd-hhmmss) mais antigas que o limite.
const limite = Date.now() - dias * 86_400_000;
for (const pasta of readdirSync(destino)) {
  if (!/^\d{8}-\d{6}$/.test(pasta)) continue;
  const caminho = join(destino, pasta);
  if (statSync(caminho).mtimeMs < limite) {
    rmSync(caminho, { recursive: true, force: true });
    console.log(`removido (antigo): ${pasta}`);
  }
}
