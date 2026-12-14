import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv, PerfilAtribuido, Usuario } from './tipos';
import { SENHA_MIN, agora, b64, daqui, deB64, derivar, gerarHash, iguais, senhaProvisoria, sha256 } from './senha-hash';
import { EMAIL, auditar, conflito, corpo, invalido, naoEncontrado, tratarErro } from './validacao';

/**
 * Login próprio com e-mail e senha (AUTH_SENHA=1), usado enquanto o Entra ID não está em uso.
 * - Senha: PBKDF2-SHA256 com sal por pessoa (100 mil iterações, o máximo do Workers). Só o hash é gravado.
 * - Sessão: token aleatório de 32 bytes, entregue uma vez; o banco guarda só o SHA-256 dele. Expira em 8 h.
 * - Bloqueio: 5 falhas seguidas bloqueiam a conta por 15 min. A resposta de erro é sempre a mesma,
 *   exista ou não o e-mail, para não revelar quem tem cadastro.
 * - A senha inicial é provisória (definida pelo Admin ou pelo script) e precisa ser trocada no 1º acesso.
 */

const SESSAO_HORAS = 8;
const MAX_TENTATIVAS = 5;
const BLOQUEIO_MIN = 15;

export function validarNovaSenha(senha: unknown): string {
  if (typeof senha !== 'string' || senha.length < SENHA_MIN) throw invalido('senha_curta');
  if (senha.length > 128) throw invalido('senha_longa');
  if (!/[A-Za-z]/.test(senha) || !/\d/.test(senha)) throw invalido('senha_fraca');
  return senha;
}

type Credencial = { pessoa_id: string; hash: string; sal: string; iteracoes: number; trocar_senha: number; tentativas: number; bloqueado_ate: string | null };

const SAL_FALSO = new Uint8Array(16);

/** Rotas públicas de login (/api/v1/auth). */
export function rotasLogin() {
  const r = new Hono<AppEnv>();
  r.onError(tratarErro);

  r.post('/login', async (c) => {
    if (c.env.AUTH_SENHA !== '1') return c.json({ erro: 'nao_encontrado' }, 404);
    const db = c.env.DB;
    const b = await corpo(c.req.raw);
    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
    const senha = typeof b.senha === 'string' ? b.senha : '';
    const recusar = () => c.json({ erro: 'credenciais_invalidas' }, 401);
    if (!EMAIL.test(email) || !senha || senha.length > 128) return recusar();

    const cred = await db
      .prepare('SELECT c.* FROM credencial c JOIN pessoa p ON p.id = c.pessoa_id WHERE p.email = ? AND p.ativo = 1')
      .bind(email)
      .first<Credencial>();
    if (!cred) {
      await derivar(senha, SAL_FALSO); // mesmo custo de tempo de um e-mail existente
      return recusar();
    }
    if (cred.bloqueado_ate && cred.bloqueado_ate > agora()) return c.json({ erro: 'conta_bloqueada', ate: cred.bloqueado_ate }, 429);

    const ok = iguais(await derivar(senha, deB64(cred.sal), cred.iteracoes), deB64(cred.hash));
    if (!ok) {
      const tentativas = cred.tentativas + 1;
      const bloquear = tentativas >= MAX_TENTATIVAS;
      await db
        .prepare('UPDATE credencial SET tentativas = ?, bloqueado_ate = ? WHERE pessoa_id = ?')
        .bind(bloquear ? 0 : tentativas, bloquear ? daqui(BLOQUEIO_MIN * 60_000) : null, cred.pessoa_id)
        .run();
      return recusar();
    }

    const token = b64(crypto.getRandomValues(new Uint8Array(32))).replace(/[+/=]/g, (ch) => ({ '+': '-', '/': '_', '=': '' })[ch] as string);
    const expira = daqui(SESSAO_HORAS * 3_600_000);
    await db.batch([
      db.prepare('DELETE FROM sessao WHERE expira_em < ?').bind(agora()),
      db.prepare('UPDATE credencial SET tentativas = 0, bloqueado_ate = NULL WHERE pessoa_id = ?').bind(cred.pessoa_id),
      db.prepare('INSERT INTO sessao (token_hash, pessoa_id, expira_em) VALUES (?, ?, ?)').bind(await sha256(token), cred.pessoa_id, expira),
    ]);
    return c.json({ token, expira_em: expira, trocar_senha: Boolean(cred.trocar_senha) });
  });

  r.post('/logout', async (c) => {
    const token = tokenBearer(c);
    if (token && c.env.AUTH_SENHA === '1') await c.env.DB.prepare('DELETE FROM sessao WHERE token_hash = ?').bind(await sha256(token)).run();
    return c.body(null, 204);
  });

  return r;
}

function tokenBearer(c: Context<AppEnv>) {
  const [tipo, token] = (c.req.header('Authorization') ?? '').split(' ');
  return tipo === 'Bearer' && token ? token : null;
}

/** Rotas que continuam liberadas enquanto a senha provisória não foi trocada. */
const LIBERADAS_NA_TROCA = new Set(['/api/v1/me', '/api/v1/conta/senha']);

/** Middleware do modo senha: valida a sessão e carrega os perfis. */
export async function autenticarSenha(c: Context<AppEnv>, next: () => Promise<void>) {
  const token = tokenBearer(c);
  if (!token) {
    c.header('WWW-Authenticate', 'Bearer');
    return c.json({ erro: 'token_ausente' }, 401);
  }
  const db = c.env.DB;
  const s = await db
    .prepare(
      `SELECT p.id, p.nome, p.email, p.ativo, COALESCE(c.trocar_senha, 0) AS trocar_senha
         FROM sessao s JOIN pessoa p ON p.id = s.pessoa_id LEFT JOIN credencial c ON c.pessoa_id = p.id
        WHERE s.token_hash = ? AND s.expira_em > ?`,
    )
    .bind(await sha256(token), agora())
    .first<{ id: string; nome: string; email: string | null; ativo: number; trocar_senha: number }>();
  if (!s) {
    c.header('WWW-Authenticate', 'Bearer');
    return c.json({ erro: 'token_invalido' }, 401);
  }
  if (!s.ativo) return c.json({ erro: 'usuario_inativo' }, 403);
  if (s.trocar_senha && !LIBERADAS_NA_TROCA.has(c.req.path)) return c.json({ erro: 'troca_senha_obrigatoria' }, 403);
  const { results } = await db
    .prepare('SELECT perfil, area_id FROM pessoa_perfil WHERE pessoa_id = ? ORDER BY perfil')
    .bind(s.id)
    .all<PerfilAtribuido>();
  const usuario: Usuario = { id: s.id, oid: s.id, nome: s.nome, email: s.email, perfis: results, trocar_senha: Boolean(s.trocar_senha) };
  c.set('usuario', usuario);
  await next();
}

/** Troca da própria senha (/api/v1/conta). Exige a senha atual; encerra as outras sessões. */
export function rotasConta() {
  const r = new Hono<AppEnv>();
  r.onError(tratarErro);
  r.post('/senha', async (c) => {
    if (c.env.AUTH_SENHA !== '1') return c.json({ erro: 'nao_encontrado' }, 404);
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const b = await corpo(c.req.raw);
    const cred = await db.prepare('SELECT * FROM credencial WHERE pessoa_id = ?').bind(usuario.id).first<Credencial>();
    if (!cred) throw naoEncontrado();
    const atual = typeof b.atual === 'string' ? b.atual : '';
    if (!iguais(await derivar(atual, deB64(cred.sal), cred.iteracoes), deB64(cred.hash))) throw invalido('senha_atual_incorreta');
    const nova = validarNovaSenha(b.nova);
    if (nova === atual) throw invalido('senha_igual_a_atual');
    const h = await gerarHash(nova);
    const token = tokenBearer(c) as string;
    await db.batch([
      db
        .prepare('UPDATE credencial SET hash = ?, sal = ?, iteracoes = ?, trocar_senha = 0, tentativas = 0, bloqueado_ate = NULL, atualizado_em = ? WHERE pessoa_id = ?')
        .bind(h.hash, h.sal, h.iteracoes, agora(), usuario.id),
      db.prepare('DELETE FROM sessao WHERE pessoa_id = ? AND token_hash <> ?').bind(usuario.id, await sha256(token)),
      auditar(db, usuario.id, 'ALTERACAO', 'CREDENCIAL', usuario.id, null, { origem: 'troca_pela_pessoa' }),
    ]);
    return c.body(null, 204);
  });
  return r;
}

/**
 * Admin gera uma senha provisória para a pessoa (devolvida uma única vez, nunca gravada em claro).
 * Encerra as sessões abertas dela e exige troca no próximo acesso.
 */
export function rotaSenhaProvisoria() {
  const r = new Hono<AppEnv>();
  r.post('/pessoas/:id/senha', async (c) => {
    if (c.env.AUTH_SENHA !== '1') throw conflito('login_por_senha_desligado');
    const db = c.env.DB;
    const p = await db.prepare('SELECT id, email, ativo FROM pessoa WHERE id = ?').bind(c.req.param('id')).first<{ id: string; email: string | null; ativo: number }>();
    if (!p) throw naoEncontrado();
    if (!p.email) throw conflito('pessoa_sem_email');
    if (!p.ativo) throw conflito('pessoa_inativa');
    const senha = senhaProvisoria();
    const h = await gerarHash(senha);
    await db.batch([
      db
        .prepare(
          `INSERT INTO credencial (pessoa_id, hash, sal, iteracoes, trocar_senha, tentativas, bloqueado_ate, atualizado_em)
           VALUES (?, ?, ?, ?, 1, 0, NULL, ?)
           ON CONFLICT(pessoa_id) DO UPDATE SET hash = excluded.hash, sal = excluded.sal, iteracoes = excluded.iteracoes,
             trocar_senha = 1, tentativas = 0, bloqueado_ate = NULL, atualizado_em = excluded.atualizado_em`,
        )
        .bind(p.id, h.hash, h.sal, h.iteracoes, agora()),
      db.prepare('DELETE FROM sessao WHERE pessoa_id = ?').bind(p.id),
      auditar(db, c.get('usuario').id, 'ALTERACAO', 'CREDENCIAL', p.id, null, { origem: 'senha_provisoria_admin' }),
    ]);
    return c.json({ senha_provisoria: senha });
  });
  return r;
}
