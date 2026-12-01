import { useEffect, useState } from 'react';
import { API_URL, apiAutenticada, authConfigurado, entrar, iniciarAuth, sair } from './auth';

type Saude = { status: string; produto: string; db: string };
type Usuario = { nome: string; email: string | null; perfis: { perfil: string; area_id: string | null }[] };

const ROTULO: Record<string, string> = {
  ADMIN: 'Administrador',
  DONO: 'Dono',
  CURADOR: 'Curador',
  ENTREVISTADOR: 'Entrevistador',
  CONSULTA: 'Consulta',
  SEGURANCA_PRIVACIDADE: 'Segurança e Privacidade',
};

export function App() {
  const [saude, setSaude] = useState<Saude | null>(null);
  const [erroApi, setErroApi] = useState(false);
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [estado, setEstado] = useState<'carregando' | 'anonimo' | 'logado' | 'erro'>('carregando');

  useEffect(() => {
    fetch(`${API_URL}/api/v1/health`)
      .then((r) => r.json())
      .then(setSaude)
      .catch(() => setErroApi(true));
    iniciarAuth()
      .then(async (conta) => {
        if (!conta) return setEstado('anonimo');
        setUsuario(await apiAutenticada<Usuario>('/api/v1/me'));
        setEstado('logado');
      })
      .catch(() => setEstado('erro'));
  }, []);

  return (
    <main>
      <header>
        <h1>J. Mendes DataMap</h1>
        {estado === 'logado' && usuario && (
          <button type="button" onClick={() => sair()}>
            Sair
          </button>
        )}
      </header>
      <p>Mapa corporativo de informações — ambiente de desenvolvimento.</p>
      <p>
        API: {erroApi ? 'indisponível' : saude ? `${saude.status} (banco: ${saude.db})` : 'verificando…'}
      </p>

      {!authConfigurado && <p>Login corporativo ainda não configurado (registro no Entra ID pendente).</p>}
      {authConfigurado && estado === 'anonimo' && (
        <button type="button" onClick={() => entrar()}>
          Entrar com a conta J. Mendes
        </button>
      )}
      {estado === 'erro' && <p>Não foi possível concluir o login. Tente novamente.</p>}
      {estado === 'logado' && usuario && (
        <section>
          <p>
            Olá, <strong>{usuario.nome}</strong>
          </p>
          <p>
            Perfis:{' '}
            {usuario.perfis
              .map((p) => ROTULO[p.perfil] + (p.area_id ? ` (área ${p.area_id})` : ''))
              .join(', ')}
          </p>
        </section>
      )}
    </main>
  );
}
