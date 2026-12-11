export const PERFIS = [
  'ADMIN',
  'DONO',
  'CURADOR',
  'ENTREVISTADOR',
  'CONSULTA',
  'SEGURANCA_PRIVACIDADE',
] as const;
export type Perfil = (typeof PERFIS)[number];

/** Perfil atribuído; area_id nulo = vale para todas as áreas. */
export type PerfilAtribuido = { perfil: Perfil; area_id: string | null };

export type Usuario = {
  id: string;
  oid: string;
  nome: string;
  email: string | null;
  perfis: PerfilAtribuido[];
  /** Modo senha: a senha provisória ainda precisa ser trocada. */
  trocar_senha?: boolean;
};

export type Bindings = {
  DB: D1Database;
  PRODUCT_NAME: string;
  CORS_ORIGIN?: string;
  /** Diretório (tenant) da J. Mendes no Entra ID. */
  ENTRA_TENANT_ID?: string;
  /** Client ID do registro do app no Entra ID (audiência do token). */
  ENTRA_CLIENT_ID?: string;
  /** objectId (oid) de quem recebe ADMIN no primeiro acesso (bootstrap). */
  ADMIN_INICIAL_OID?: string;
  /** '1' liga o login simulado de desenvolvimento (só em .dev.vars; recusado fora de localhost). */
  AUTH_SIMULADO?: string;
  /** '1' liga o login próprio por e-mail e senha (enquanto o Entra ID não é usado). */
  AUTH_SENHA?: string;
};

export type AppEnv = { Bindings: Bindings; Variables: { usuario: Usuario } };
