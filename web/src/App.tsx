import { useEffect, useState } from 'react';
import {
  API_URL,
  type UsuarioSimulado,
  apiAutenticada,
  authConfigurado,
  entrar,
  entrarSimulado,
  iniciarAuth,
  sair,
} from './auth';
import { Administracao } from './Administracao';
import { Dados } from './Dados';
import { Indicadores } from './Indicadores';
import { MENU, OCULTAS, useRota } from './navegacao';
import { Pesquisa } from './Pesquisa';
import { Planilhas } from './Planilhas';
import { Dashboards } from './Dashboards';
import { Areas } from './Areas';
import { Governanca } from './Responsaveis';
import { Sistemas } from './Sistemas';
import { ROTULO_PERFIL } from './perfis';

type Saude = { status: string; produto: string; db: string };
type Usuario = { id: string; nome: string; email: string | null; perfis: { perfil: string; area_id: string | null }[] };

export function App() {
  const [saude, setSaude] = useState<Saude | null>(null);
  const [erroApi, setErroApi] = useState(false);
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [estado, setEstado] = useState<'carregando' | 'anonimo' | 'logado' | 'erro'>('carregando');
  const [menuAberto, setMenuAberto] = useState(false);
  const [simulados, setSimulados] = useState<UsuarioSimulado[] | null>(null);
  const rota = useRota();

  useEffect(() => {
    fetch(`${API_URL}/api/v1/health`)
      .then((r) => r.json())
      .then(setSaude)
      .catch(() => setErroApi(true));
    iniciarAuth()
      .then(async ({ logado, simulados }) => {
        setSimulados(simulados);
        if (!logado) return setEstado('anonimo');
        setUsuario(await apiAutenticada<Usuario>('/api/v1/me'));
        setEstado('logado');
      })
      .catch(() => setEstado('erro'));
  }, []);

  // Fecha o menu no celular ao trocar de página.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reage só à troca de rota
  useEffect(() => setMenuAberto(false), [rota]);

  // Administração só aparece para Admin; a API valida o perfil em cada rota.
  const admin = usuario?.perfis.some((p) => p.perfil === 'ADMIN') ?? false;
  const itens = MENU.filter((p) => !p.somenteAdmin || admin);
  const pagina = [...itens, ...OCULTAS].find((p) => p.rota === rota);
  const [busca, setBusca] = useState('');
  const pesquisar = (e: { preventDefault: () => void }) => {
    e.preventDefault();
    window.location.hash = `#/pesquisa?q=${encodeURIComponent(busca.trim())}`;
  };

  return (
    <div className="app">
      <header className="topo">
        <button
          type="button"
          className="botao-menu"
          aria-expanded={menuAberto}
          aria-controls="menu-principal"
          onClick={() => setMenuAberto(!menuAberto)}
        >
          Menu
        </button>
        <a className="marca" href="#/painel">
          J. Mendes <strong>DataMap</strong>
        </a>
        {simulados && (
          <span className="aviso-simulado" title="Usuários fictícios e banco local. Não existe em produção.">
            Login simulado (dev)
          </span>
        )}
        {estado === 'logado' && (
          <search className="busca-topo">
          <form onSubmit={pesquisar}>
            <input
              type="search"
              aria-label="Pesquisar em todo o catálogo"
              placeholder="Pesquisar informação, dado, sistema…"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
            <button type="submit" className="secundario">
              Pesquisar
            </button>
          </form>
          </search>
        )}
        <div className="sessao">
          {estado === 'logado' && usuario && (
            <>
              <span className="nome">{usuario.nome}</span>
              <button type="button" className="secundario" onClick={() => sair()}>
                Sair
              </button>
            </>
          )}
          {simulados && estado === 'anonimo' && (
            <select
              aria-label="Entrar como usuário fictício"
              defaultValue=""
              onChange={(e) => e.target.value && entrarSimulado(e.target.value)}
            >
              <option value="">Entrar como…</option>
              {simulados.map((u) => (
                <option key={u.oid} value={u.oid}>
                  {u.nome}
                  {u.perfis ? ` (${u.perfis})` : ''}
                </option>
              ))}
            </select>
          )}
          {!simulados && authConfigurado && estado === 'anonimo' && (
            <button type="button" className="secundario" onClick={() => entrar()}>
              Entrar
            </button>
          )}
        </div>
      </header>

      <nav id="menu-principal" className={menuAberto ? 'menu aberto' : 'menu'} aria-label="Menu principal">
        <ul>
          {itens.map((p) => (
            <li key={p.rota}>
              <a href={`#/${p.rota}`} aria-current={p.rota === rota ? 'page' : undefined}>
                {p.titulo}
                {p.emBreve && <span className="selo-em-breve">Em breve</span>}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <main className="conteudo">
        {!pagina ? (
          <>
            <h1>Página não encontrada</h1>
            <p>
              Volte ao <a href="#/painel">Painel Executivo</a>.
            </p>
          </>
        ) : (
          <>
            <h1>{pagina.titulo}</h1>
            <p className="descricao">{pagina.descricao}</p>
            {pagina.emBreve ? (
              <section className="painel">
                <p>
                  <strong>Em breve.</strong> Este módulo está previsto na {pagina.emBreve} do plano de
                  desenvolvimento e será liberado depois da validação das etapas anteriores.
                </p>
              </section>
            ) : pagina.rota === 'painel' ? (
              <section className="painel">
                <p>
                  <strong>Em breve:</strong> totais do catálogo, itens sem Dono, sem classificação LGPD e com
                  recertificação vencida, por área (etapa 11 do plano).
                </p>
                <h2>Ambiente</h2>
                <p>
                  API:{' '}
                  {erroApi ? 'indisponível' : saude ? `${saude.status} (banco: ${saude.db})` : 'verificando…'}
                </p>
                {!authConfigurado && !simulados && (
                  <p>Login corporativo ainda não configurado (registro no Entra ID pendente).</p>
                )}
                {estado === 'erro' && <p>Não foi possível concluir o login. Tente novamente.</p>}
                {estado === 'logado' && usuario && (
                  <p>
                    Seus perfis:{' '}
                    {usuario.perfis
                      .map((p) => ROTULO_PERFIL[p.perfil] + (p.area_id ? ` (área ${p.area_id})` : ''))
                      .join(', ')}
                  </p>
                )}
              </section>
            ) : pagina.rota === 'pesquisa' && usuario ? (
              <Pesquisa />
            ) : pagina.rota === 'informacoes' && usuario ? (
              <Indicadores perfis={usuario.perfis} />
            ) : pagina.rota === 'dados' && usuario ? (
              <Dados perfis={usuario.perfis} />
            ) : pagina.rota === 'sistemas' && usuario ? (
              <Sistemas perfis={usuario.perfis} />
            ) : pagina.rota === 'planilhas' && usuario ? (
              <Planilhas perfis={usuario.perfis} />
            ) : pagina.rota === 'areas' && usuario ? (
              <Areas />
            ) : pagina.rota === 'dashboards' && usuario ? (
              <Dashboards perfis={usuario.perfis} />
            ) : pagina.rota === 'governanca' && usuario ? (
              <Governanca perfis={usuario.perfis} meuId={usuario.id} />
            ) : pagina.rota === 'administracao' && usuario ? (
              <Administracao meuId={usuario.id} />
            ) : (
              <section className="painel">
                <p>Em construção.</p>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
