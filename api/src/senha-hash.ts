// Hash de senha e senha provisória, sem dependências (usado pela API e por scripts/senha no Node).

export const ITERACOES = 100_000;
export const SENHA_MIN = 10;

export const b64 = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
export const deB64 = (s: string) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));
export const agora = () => new Date().toISOString();
export const daqui = (ms: number) => new Date(Date.now() + ms).toISOString();

export async function derivar(senha: string, sal: Uint8Array, iteracoes = ITERACOES): Promise<Uint8Array> {
  const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: iteracoes }, chave, 256));
}

export async function gerarHash(senha: string) {
  const sal = crypto.getRandomValues(new Uint8Array(16));
  return { hash: b64(await derivar(senha, sal)), sal: b64(sal), iteracoes: ITERACOES };
}

/** Comparação em tempo constante (não para no primeiro byte diferente). */
export function iguais(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let dif = 0;
  for (let i = 0; i < a.length; i++) dif |= a[i] ^ b[i];
  return dif === 0;
}

export async function sha256(texto: string) {
  return b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto)));
}

/** Senha provisória legível: 14 caracteres sem os que se confundem (0/O, 1/l/I). */
export function senhaProvisoria() {
  const alfabeto = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(14));
  return Array.from(bytes, (n) => alfabeto[n % alfabeto.length]).join('');
}

