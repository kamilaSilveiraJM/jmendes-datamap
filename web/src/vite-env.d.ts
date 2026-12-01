/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL base da API (Worker). Vazio em dev: o Vite faz proxy de /api. */
  readonly VITE_API_URL?: string;
  /** Client ID do registro do app no Entra ID. Sem ele, o login fica desativado. */
  readonly VITE_ENTRA_CLIENT_ID?: string;
  /** Tenant (diretório) da J. Mendes no Entra ID. */
  readonly VITE_ENTRA_TENANT_ID?: string;
}
