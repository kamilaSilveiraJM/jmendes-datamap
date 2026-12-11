import {
  InteractionRequiredAuthError,
  PublicClientApplication,
} from '@azure/msal-browser';

const CLIENTE = import.meta.env.VITE_ENTRA_CLIENT_ID;
const TENANT = import.meta.env.VITE_ENTRA_TENANT_ID;
export const API_URL = import.meta.env.VITE_API_URL ?? '';

/** Login só fica ativo quando o registro do app no Entra ID estiver configurado. */
export const authConfigurado = Boolean(CLIENTE && TENANT);
const ESCOPOS = [`api://${CLIENTE}/acesso`];

let msal: PublicClientApplication | null = null;

// ===== Login por e-mail e senha (API com AUTH_SENHA=1) =====
// O token da sessão fica no sessionStorage: some ao fechar a aba. A API guarda só o hash dele.
export type ModoLogin = 'simulado' | 'senha' | 'entra' | 'nenhum';
const CHAVE_SESSAO = 'datamap.sessao';
let modoSenha = false;
let tokenSenha: string | null = null;

async function lerModo(): Promise<ModoLogin> {
  try {
    const r = await fetch(`${API_URL}/api/v1/auth/modo`);
    return r.ok ? (await r.json()).modo : 'nenhum';
  } catch {
    return 'nenhum';
  }
}

/** Entra com e-mail e senha. Lança ErroApi (credenciais_invalidas, conta_bloqueada…) em caso de recusa. */
export async function entrarSenha(email: string, senha: string): Promise<void> {
  const r = await fetch(`${API_URL}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, senha }),
  });
  const corpo = await r.json().catch(() => null);
  if (!r.ok) throw new ErroApi(r.status, corpo?.erro ?? `http_${r.status}`);
  sessionStorage.setItem(CHAVE_SESSAO, corpo.token);
  window.location.reload();
}

export const trocarSenha = (atual: string, nova: string) =>
  apiAutenticada('/api/v1/conta/senha', { metodo: 'POST', corpo: { atual, nova } });

// ===== Login simulado (somente `npm run dev` + API local com AUTH_SIMULADO=1) =====
// No build de produção import.meta.env.DEV é false e este caminho some do pacote; a API também recusa fora de localhost.
export type UsuarioSimulado = { oid: string; nome: string; perfis: string | null };
const CHAVE_SIMULADO = 'datamap.usuario-simulado';
let simulado: string | null = null;

async function carregarSimulados(): Promise<UsuarioSimulado[] | null> {
  if (!import.meta.env.DEV) return null;
  try {
    const r = await fetch(`${API_URL}/api/v1/simulado/usuarios`);
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

export function entrarSimulado(oid: string) {
  sessionStorage.setItem(CHAVE_SIMULADO, oid);
  window.location.reload();
}

/**
 * Inicializa o login. Em dev com a API em modo simulado, usa o usuário fictício escolhido;
 * senão, MSAL (Entra ID) e conclusão do retorno do login (redirect).
 */
export async function iniciarAuth(): Promise<{ logado: boolean; simulados: UsuarioSimulado[] | null; modo: ModoLogin }> {
  const simulados = await carregarSimulados();
  if (simulados) {
    simulado = sessionStorage.getItem(CHAVE_SIMULADO);
    return { logado: Boolean(simulado), simulados, modo: 'simulado' };
  }
  const modo = await lerModo();
  if (modo === 'senha') {
    modoSenha = true;
    tokenSenha = sessionStorage.getItem(CHAVE_SESSAO);
    return { logado: Boolean(tokenSenha), simulados: null, modo };
  }
  if (!authConfigurado) return { logado: false, simulados: null, modo };
  msal = new PublicClientApplication({
    auth: {
      clientId: CLIENTE as string,
      authority: `https://login.microsoftonline.com/${TENANT}`,
      redirectUri: window.location.origin,
      postLogoutRedirectUri: window.location.origin,
    },
    // sessionStorage: a sessão some ao fechar a aba (menor exposição que localStorage).
    cache: { cacheLocation: 'sessionStorage' },
  });
  await msal.initialize();
  const retorno = await msal.handleRedirectPromise();
  const conta = retorno?.account ?? msal.getActiveAccount() ?? msal.getAllAccounts()[0] ?? null;
  if (conta) msal.setActiveAccount(conta);
  return { logado: Boolean(conta), simulados: null, modo };
}

export const entrar = () => msal?.loginRedirect({ scopes: ESCOPOS });
export async function sair() {
  if (modoSenha) {
    if (tokenSenha) await fetch(`${API_URL}/api/v1/auth/logout`, { method: 'POST', headers: { Authorization: `Bearer ${tokenSenha}` } }).catch(() => null);
    sessionStorage.removeItem(CHAVE_SESSAO);
    window.location.reload();
    return;
  }
  if (simulado) {
    sessionStorage.removeItem(CHAVE_SIMULADO);
    window.location.reload();
    return;
  }
  msal?.logoutRedirect();
}

async function obterToken(): Promise<string> {
  if (modoSenha) {
    if (!tokenSenha) throw new Error('sem_sessao');
    return tokenSenha;
  }
  const account = msal?.getActiveAccount();
  if (!msal || !account) throw new Error('sem_sessao');
  try {
    return (await msal.acquireTokenSilent({ scopes: ESCOPOS, account })).accessToken;
  } catch (e) {
    if (e instanceof InteractionRequiredAuthError) await msal.acquireTokenRedirect({ scopes: ESCOPOS, account });
    throw e;
  }
}

/** Erro da API com o código devolvido no corpo ({ erro }). */
export class ErroApi extends Error {
  constructor(public status: number, public codigo: string) {
    super(codigo);
  }
}

/** fetch na API com o token do Entra ID. Corpo é enviado como JSON. */
export async function apiAutenticada<T>(caminho: string, opcoes: { metodo?: string; corpo?: unknown } = {}): Promise<T> {
  const r = await fetch(`${API_URL}${caminho}`, {
    method: opcoes.metodo ?? 'GET',
    headers: {
      ...(simulado ? { 'X-Usuario-Simulado': simulado } : { Authorization: `Bearer ${await obterToken()}` }),
      ...(opcoes.corpo === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: opcoes.corpo === undefined ? undefined : JSON.stringify(opcoes.corpo),
  });
  if (!r.ok) {
    // Sessão vencida ou encerrada: volta para a tela de login.
    if (r.status === 401 && modoSenha && tokenSenha) {
      sessionStorage.removeItem(CHAVE_SESSAO);
      window.location.reload();
    }
    const erro = await r.json().catch(() => null);
    throw new ErroApi(r.status, erro?.erro ?? `http_${r.status}`);
  }
  return (r.status === 204 ? null : await r.json()) as T;
}
