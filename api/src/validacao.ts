/** Validação de entrada e auditoria comuns às rotas de administração. */

type Corpo = Record<string, unknown>;

export class ErroValidacao extends Error {
  constructor(public status: 400 | 403 | 404 | 409, public erro: string) {
    super(erro);
  }
}
export const invalido = (erro: string) => new ErroValidacao(400, erro);
export const conflito = (erro: string) => new ErroValidacao(409, erro);
export const naoEncontrado = () => new ErroValidacao(404, 'nao_encontrado');
export const negado = () => new ErroValidacao(403, 'acesso_negado');

/** Texto obrigatório/opcional, aparado, com limite de tamanho. */
export function texto(v: unknown, campo: string, o: { obrigatorio?: boolean; max?: number } = {}): string | null {
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) {
    if (o.obrigatorio) throw invalido(`${campo}_obrigatorio`);
    return null;
  }
  if (typeof v !== 'string' || v.trim().length > (o.max ?? 200)) throw invalido(`${campo}_invalido`);
  return v.trim();
}
export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function corpo(req: Request): Promise<Corpo> {
  try {
    const c = await req.json();
    if (c && typeof c === 'object' && !Array.isArray(c)) return c as Corpo;
  } catch {}
  throw invalido('corpo_invalido');
}

export const auditar = (db: D1Database, autor: string, acao: 'INCLUSAO' | 'ALTERACAO' | 'EXCLUSAO' | 'SUBMISSAO' | 'DEVOLUCAO' | 'APROVACAO' | 'PUBLICACAO' | 'IMPORTACAO', tipo: string, id: string, antes: unknown, depois: unknown) =>
  // tipo_ativo e ativo_id identificam o que mudou; antes/depois em JSON.
  db
    .prepare('INSERT INTO auditoria (id, pessoa_id, acao, tipo_ativo, ativo_id, antes, depois) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), autor, acao, tipo, id, antes ? JSON.stringify(antes) : null, depois ? JSON.stringify(depois) : null);


/** onError dos routers: erro de validação vira { erro } com o status certo. */
export const tratarErro = (e: Error, c: { json: (b: unknown, s: 400 | 403 | 404 | 409) => Response }) => {
  if (e instanceof ErroValidacao) return c.json({ erro: e.erro }, e.status);
  throw e;
};

/** Compara nomes sem diferenciar maiúsculas nem acentos de caixa ("Ç" = "ç"); NOCASE do SQLite só cobre ASCII. */
export const chaveNome = (s: string) => s.trim().toLocaleLowerCase('pt-BR');

/** Código opcional que precisa existir (ativo) na lista controlada. */
export async function itemDeLista(db: D1Database, lista: string, v: unknown, campo: string): Promise<string | null> {
  const codigo = texto(v, campo, { max: 40 });
  if (!codigo) return null;
  const ok = await db.prepare('SELECT 1 FROM config_lista WHERE lista = ? AND codigo = ? AND ativo = 1').bind(lista, codigo).first();
  if (!ok) throw invalido(`${campo}_invalido`);
  return codigo;
}
