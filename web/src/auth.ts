import {
  type AccountInfo,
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

/** Inicializa o MSAL e conclui o retorno do login (redirect). Devolve a conta ativa, se houver. */
export async function iniciarAuth(): Promise<AccountInfo | null> {
  if (!authConfigurado) return null;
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
  return conta;
}

export const entrar = () => msal?.loginRedirect({ scopes: ESCOPOS });
export const sair = () => msal?.logoutRedirect();

async function obterToken(): Promise<string> {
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
      Authorization: `Bearer ${await obterToken()}`,
      ...(opcoes.corpo === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: opcoes.corpo === undefined ? undefined : JSON.stringify(opcoes.corpo),
  });
  if (!r.ok) {
    const erro = await r.json().catch(() => null);
    throw new ErroApi(r.status, erro?.erro ?? `http_${r.status}`);
  }
  return (r.status === 204 ? null : await r.json()) as T;
}
