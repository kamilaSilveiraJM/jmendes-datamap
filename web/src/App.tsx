import { useEffect, useState } from 'react';
import { type UsuarioSimulado, apiAutenticada, authConfigurado, entrar, entrarSimulado, iniciarAuth, sair } from './auth';
import { Administracao } from './Administracao';
import { Areas } from './Areas';
import { Dados } from './Dados';
import { Dashboards } from './Dashboards';
import { Icone } from './Icone';
import { Indicadores } from './Indicadores';
import { INICIAL, MENU, OCULTAS, useParametroRota, useRota } from './navegacao';
import { Pesquisa } from './Pesquisa';
import { Planilhas } from './Planilhas';
import { Governanca } from './Responsaveis';
import { ResponsaveisLista } from './ResponsaveisLista';
import { ConsumidoresLista } from './ConsumidoresLista';
import { Equipes } from './Equipes';
import { Mapa } from './Mapa';
import { Sistemas } from './Sistemas';
import { Fontes } from './Fontes';
import { VisaoGeral } from './VisaoGeral';

type Usuario = { id: string; nome: string; email: string | null; perfis: { perfil: string; area_id: string | null }[] };

/** Iniciais para o avatar do topo (só o nome já exibido; nada além). */
const iniciais = (nome: string) =>
  nome
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

export function App() {
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [estado, setEstado] = useState<'carregando' | 'anonimo' | 'logado' | 'erro'>('carregando');
  const [menuAberto, setMenuAberto] = useState(false);
  const [simulados, setSimulados] = useState<UsuarioSimulado[] | null>(null);
  const [busca, setBusca] = useState('');
  const rota = useRota();
  const abaPedida = useParametroRota('aba');

  useEffect(() => {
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

  // Itens só de Admin aparecem para Admin; a API valida o perfil em cada rota.
  const admin = usuario?.perfis.some((p) => p.perfil === 'ADMIN') ?? false;
  const itens = MENU.filter((p) => !p.somenteAdmin || admin);
  const pagina = [...itens, ...OCULTAS].find((p) => p.rota === rota);
  const abas = pagina?.abas?.filter((a) => !a.somenteAdmin || admin) ?? [];
  const aba = abas.find((a) => a.id === abaPedida) ?? abas[0];

  const pesquisar = (e: { preventDefault: () => void }) => {
    e.preventDefault();
    window.location.hash = `#/pesquisa?q=${encodeURIComponent(busca.trim())}`;
  };

  const conteudo = () => {
    if (!usuario) {
      return (
        <section className="bloco">
          {estado === 'carregando' && <p>Carregando…</p>}
          {estado === 'erro' && <p>Não foi possível concluir o login. Tente novamente.</p>}
          {estado === 'anonimo' && <p>Entre com sua conta corporativa para acessar o catálogo.</p>}
          {estado === 'anonimo' && !authConfigurado && !simulados && <p>Login corporativo ainda não configurado (registro no Entra ID pendente).</p>}
        </section>
      );
    }
    const perfis = usuario.perfis;
    switch (`${rota}/${aba?.id ?? ''}`) {
      case 'visao-geral/':
        return <VisaoGeral />;
      case 'informacoes/informacoes':
        return <Indicadores perfis={perfis} />;
      case 'informacoes/dados':
        return <Dados perfis={perfis} />;
      case 'fontes/todas':
        return <Fontes perfis={perfis} />;
      case 'fontes/sistemas':
        return <Sistemas perfis={perfis} />;
      case 'fontes/planilhas':
        return <Planilhas perfis={perfis} />;
      case 'fontes/dashboards':
        return <Dashboards perfis={perfis} />;
      case 'responsaveis/vinculos':
        return <ResponsaveisLista perfis={perfis} />;
      case 'mapa/':
        return <Mapa />;
      case 'consumidores/':
        return <ConsumidoresLista />;
      case 'configuracoes/equipes':
        return <Equipes perfis={perfis} />;
      case 'responsaveis/pendencias':
        return <Governanca perfis={perfis} meuId={usuario.id} />;
      case 'configuracoes/areas':
        return <Areas />;
      case 'configuracoes/administracao':
        return <Administracao meuId={usuario.id} />;
      case 'pesquisa/':
        return <Pesquisa />;
      default:
        return (
          <section className="bloco">
            <p>Em construção.</p>
          </section>
        );
    }
  };

  return (
    <div className="app">
      <aside id="menu-principal" className={menuAberto ? 'lateral aberto' : 'lateral'}>
        <a className="marca" href={`#/${INICIAL}`}>
          <span>J. Mendes</span>
          <strong>DataMap</strong>
        </a>
        <nav aria-label="Menu principal">
          <ul>
            {itens.map((p) => (
              <li key={p.rota}>
                <a href={`#/${p.rota}`} aria-current={p.rota === rota ? 'page' : undefined}>
                  <Icone nome={p.icone} />
                  <span>{p.titulo}</span>
                  {p.emBreve && <span className="selo-em-breve">Em breve</span>}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      <div className="principal">
        <header className="topo">
          <button type="button" className="botao-menu" aria-expanded={menuAberto} aria-controls="menu-principal" onClick={() => setMenuAberto(!menuAberto)}>
            Menu
          </button>
          <nav className="trilha" aria-label="Você está em">
            <a href={`#/${INICIAL}`}>
              <Icone nome="inicio" tamanho={18} /> DataMap
            </a>
            {pagina && (
              <>
                <span aria-hidden="true">/</span>
                {aba ? <a href={`#/${pagina.rota}`}>{pagina.titulo}</a> : <strong aria-current="page">{pagina.titulo}</strong>}
              </>
            )}
            {aba && (
              <>
                <span aria-hidden="true">/</span>
                <strong aria-current="page">{aba.titulo}</strong>
              </>
            )}
          </nav>
          {simulados && (
            <span className="aviso-simulado" title="Usuários fictícios e banco local. Não existe em produção.">
              Login simulado (dev)
            </span>
          )}
          {estado === 'logado' && (
            <search className="busca-topo">
              <form onSubmit={pesquisar}>
                <input type="search" aria-label="Pesquisar em todo o catálogo" placeholder="Pesquisar informação, dado, fonte…" value={busca} onChange={(e) => setBusca(e.target.value)} />
                <button type="submit" aria-label="Pesquisar">
                  <Icone nome="busca" tamanho={18} />
                </button>
              </form>
            </search>
          )}
          <div className="sessao">
            {estado === 'logado' && usuario && (
              <>
                <span className="avatar" title={usuario.nome} aria-hidden="true">
                  {iniciais(usuario.nome)}
                </span>
                <span className="nome">{usuario.nome}</span>
                <button type="button" className="neutro" onClick={() => sair()}>
                  Sair
                </button>
              </>
            )}
            {simulados && estado === 'anonimo' && (
              <select aria-label="Entrar como usuário fictício" defaultValue="" onChange={(e) => e.target.value && entrarSimulado(e.target.value)}>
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
              <button type="button" onClick={() => entrar()}>
                Entrar
              </button>
            )}
          </div>
        </header>

        <main className="conteudo">
          {!pagina ? (
            <>
              <h1>Página não encontrada</h1>
              <p>
                Volte à <a href={`#/${INICIAL}`}>Visão geral</a>.
              </p>
            </>
          ) : (
            <>
              <div className="cabecalho-pagina">
                <h1>{pagina.titulo}</h1>
                <p className="descricao">{pagina.descricao}</p>
              </div>
              {usuario && abas.length > 1 && (
                <div className="abas-pagina" role="tablist" aria-label={`Seções de ${pagina.titulo}`}>
                  {abas.map((a) => (
                    <a key={a.id} role="tab" aria-selected={a.id === aba?.id} href={`#/${pagina.rota}?aba=${a.id}`}>
                      {a.titulo}
                    </a>
                  ))}
                </div>
              )}
              {pagina.emBreve ? (
                <section className="bloco">
                  <p>
                    <strong>Em breve.</strong> Este módulo está previsto na {pagina.emBreve} do plano de desenvolvimento e será liberado depois da validação das etapas
                    anteriores.
                  </p>
                </section>
              ) : (
                conteudo()
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
