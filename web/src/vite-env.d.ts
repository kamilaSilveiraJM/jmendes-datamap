/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL base da API (Worker). Vazio em dev: o Vite faz proxy de /api. */
  readonly VITE_API_URL?: string;
}
