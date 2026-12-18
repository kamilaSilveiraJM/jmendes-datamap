import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { Icone } from './Icone';
import { type Area, EDITAVEL, type ItemLista, type Perfil, podeEscrever, STATUS } from './Indicadores';
import { BlocoLista, Paginacao, usePaginacao } from './Lista';
import { MENU, useParametroRota } from './navegacao';
import { PAPEL } from './Responsaveis';
import { ROTULO_GRUPO, SeloStatus } from './Status';
import { PAPEL_SISTEMA, VinculosDadoSistema } from './VinculosDadoSistema';
import { VinculosSimples } from './VinculosSimples';
import { FluxoAtivo } from './Workflow';

/**
 * Fontes de dados (Etapa 8): Sistema, Planilha e Dashboard numa lista só e o detalhe da fonte
 * (Dados gerais, Vínculos e Histórico). O cadastro de cada tipo continua nas abas Sistemas, Planilhas e Dashboards.
 */

type Tipo = 'SISTEMA' | 'PLANILHA' | 'RELATORIO';
const TIPOS: Record<Tipo, { rotulo: string; aba: string; rota: string; novo: string }> = {
  SISTEMA: { rotulo: 'Sistema', aba: 'sistemas', rota: 'sistemas', novo: 'Novo sistema' },
  PLANILHA: { rotulo: 'Planilha', aba: 'planilhas', rota: 'planilhas', novo: 'Nova planilha' },
  RELATORIO: { rotulo: 'Dashboard', aba: 'dashboards', rota: 'dashboards', novo: 'Novo dashboard' },
};
const ehTipo = (v: string | null): v is Tipo => v === 'SISTEMA' || v === 'PLANILHA' || v === 'RELATORIO';

type Fonte = {
  tipo: Tipo;
  id: string;
  nome: string;
  descricao: string | null;
  area_id: string;
  area_nome: string | null;
  detalhe: string | null;
  status: string;
  ativo: number;
  n_dados: number;
  n_informacoes: number;
};
type Item = { id: string; nome: string; area_id: string; area_nome: string | null; status: string; ativo: number } & Record<string, string | number | null>;
type Ref = { id: string; nome: string };
type DadoVinculado = {
  dado_id: string;
  nome: string;
  ativo: number;
  papel: string | null;
  fonte_oficial: number;
  modulo_id: string | null;
  modulo_nome: string | null;
  responsavel_atualizacao_id: string | null;
  responsavel_atualizacao_equipe_id: string | null;
  responsavel_atualizacao_nome: string | null;
  informacoes: Ref[];
};
type Vinculos = { dados: DadoVinculado[]; informacoes: (Ref & { area_nome: string | null; status_grupo: string })[]; consumidores: Ref[] };
type Modulo = { id: string; nome: string; n_vinculos: number };
type Aviso = { tipo: 'erro' | 'ok'; texto: string };

const mensagem = (e: unknown) => {
  if (!(e instanceof ErroApi)) return 'Falha de comunicação com a API.';
  const textos: Record<string, string> = {
    modulo_duplicado: 'Já existe um módulo com esse nome neste sistema.',
    modulo_em_uso: 'O módulo está em uso em algum vínculo; troque o módulo desses dados antes de remover.',
    modulo_invalido: 'Escolha um módulo deste sistema.',
    responsavel_invalido: 'Escolha uma pessoa ativa.',
    sistema_em_fluxo: 'O sistema está em aprovação ou publicado; só é alterado em Rascunho ou Devolvido.',
  };
  return textos[e.codigo ?? ''] ?? e.message;
};

const FILTRO_VAZIO = { tipo: '', q: '', dado: '', informacao: '', area_id: '', status: '', todos: false };

/** Textos da lista quando a tela mostra um tipo só (abas Sistemas, Planilhas e Dashboards). */
const LISTA_TIPO: Record<Tipo, { titulo: string; singular: string; plural: string; vazio: string; coluna: string | null }> = {
  SISTEMA: { titulo: 'Sistemas cadastrados', singular: 'sistema encontrado', plural: 'sistemas encontrados', vazio: 'Nenhum sistema encontrado.', coluna: 'Fabricante' },
  PLANILHA: { titulo: 'Planilhas cadastradas', singular: 'planilha encontrada', plural: 'planilhas encontradas', vazio: 'Nenhuma planilha encontrada.', coluna: null },
  RELATORIO: { titulo: 'Dashboards cadastrados', singular: 'dashboard encontrado', plural: 'dashboards encontrados', vazio: 'Nenhum dashboard encontrado.', coluna: 'Plataforma' },
};

export function Fontes({ perfis, tipoFixo }: { perfis: Perfil[]; tipoFixo?: Tipo }) {
  const [lista, setLista] = useState<Fonte[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [itens, setItens] = useState<ItemLista[]>([]);
  const [filtro, setFiltro] = useState(FILTRO_VAZIO);
  const [aviso, setAviso] = useState<Aviso | null>(() => {
    // Mensagem deixada pelo formulário de cadastro/edição (Sistemas, Planilhas, Dashboards).
    const texto = sessionStorage.getItem('fontes_aviso');
    sessionStorage.removeItem('fontes_aviso');
    return texto ? { tipo: 'ok', texto } : null;
  });
  const [novaAberta, setNovaAberta] = useState(false);
  const detalheId = useParametroRota('id');
  const detalheTipo = useParametroRota('tipo');
  const pag = usePaginacao(lista);
  const abasFontes = MENU.find((p) => p.rota === 'fontes')?.abas ?? [];

  const carregar = useCallback(async () => {
    const q = new URLSearchParams();
    for (const k of ['q', 'dado', 'informacao', 'area_id', 'status'] as const) if (filtro[k].trim()) q.set(k, filtro[k].trim());
    if (tipoFixo) q.set('tipo', tipoFixo);
    if (filtro.todos) q.set('ativo', 'todos');
    try {
      setLista(await apiAutenticada<Fonte[]>(`/api/v1/fontes?${q}`));
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagem(e) });
    }
  }, [filtro, tipoFixo]);

  useEffect(() => {
    Promise.all([apiAutenticada<Area[]>('/api/v1/areas'), apiAutenticada<ItemLista[]>('/api/v1/listas')])
      .then(([a, l]) => {
        setAreas(a);
        setItens(l);
      })
      .catch((e) => setAviso({ tipo: 'erro', texto: mensagem(e) }));
  }, []);
  useEffect(() => {
    if (detalheId) return;
    const t = setTimeout(carregar, 250); // espera a digitação da busca
    return () => clearTimeout(t);
  }, [carregar, detalheId]);

  const rotulo = (l: string, codigo: unknown) =>
    typeof codigo === 'string' && codigo ? (itens.find((i) => i.lista === l && i.codigo === codigo)?.rotulo ?? codigo) : '—';
  const podeCadastrar = areas.some((a) => podeEscrever(perfis, a.id));
  const texto = (k: 'q' | 'dado' | 'informacao') => ({
    value: filtro[k],
    onChange: (e: { target: { value: string } }) => setFiltro({ ...filtro, [k]: e.target.value }),
  });

  if (detalheId && ehTipo(detalheTipo)) return <DetalheFonte tipo={detalheTipo} id={detalheId} perfis={perfis} rotulo={rotulo} />;

  return (
    <>
      {aviso && (
        <p className={`aviso ${aviso.tipo}`} role={aviso.tipo === 'erro' ? 'alert' : 'status'}>
          {aviso.texto}
        </p>
      )}
      <div className="barra-filtros">
        <label>
          Fonte
          <input type="search" placeholder="Nome da fonte" {...texto('q')} />
        </label>
        <label>
          Dado
          <input type="search" placeholder="Nome do dado" {...texto('dado')} />
        </label>
        <label>
          Informação
          <input type="search" placeholder="Nome da informação" {...texto('informacao')} />
        </label>
        <label>
          Área responsável
          <select value={filtro.area_id} onChange={(e) => setFiltro({ ...filtro, area_id: e.target.value })}>
            <option value="">Todas as áreas</option>
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nome}
              </option>
            ))}
          </select>
        </label>
        <label>
          Status
          <select value={filtro.status} onChange={(e) => setFiltro({ ...filtro, status: e.target.value })}>
            <option value="">Todos</option>
            {Object.entries(ROTULO_GRUPO).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="marcacao">
          <input type="checkbox" checked={filtro.todos} onChange={(e) => setFiltro({ ...filtro, todos: e.target.checked })} /> Incluir inativas
        </label>
        <button type="button" className="neutro" onClick={() => setFiltro(FILTRO_VAZIO)}>
          Limpar filtros
        </button>
      </div>

      <div className="abas-pagina" role="tablist" aria-label="Seções de Fontes de dados">
        {abasFontes.map((a) => (
          <a key={a.id} role="tab" aria-selected={a.id === (tipoFixo ? TIPOS[tipoFixo].aba : 'todas')} href={`#/fontes?aba=${a.id}`}>
            {a.titulo}
          </a>
        ))}
        {podeCadastrar && tipoFixo && (
          <div className="menu-nova">
            <a className="botao" href={`#/fontes?aba=${TIPOS[tipoFixo].aba}&novo=1`}>
              <Icone nome="mais" /> {TIPOS[tipoFixo].novo}
            </a>
          </div>
        )}
        {podeCadastrar && !tipoFixo && (
          <div className="menu-nova">
            <button type="button" aria-expanded={novaAberta} onClick={() => setNovaAberta(!novaAberta)}>
              <Icone nome="mais" /> Nova fonte
            </button>
            {novaAberta && (
              <ul className="opcoes-nova">
                {(Object.keys(TIPOS) as Tipo[]).map((t) => (
                  <li key={t}>
                    <a href={`#/fontes?aba=${TIPOS[t].aba}&novo=1`}>{TIPOS[t].novo}</a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <BlocoLista icone="banco" titulo={tipoFixo ? LISTA_TIPO[tipoFixo].titulo : 'Fontes cadastradas'} total={lista.length} singular={tipoFixo ? LISTA_TIPO[tipoFixo].singular : 'fonte encontrada'} plural={tipoFixo ? LISTA_TIPO[tipoFixo].plural : 'fontes encontradas'}>
        <div className="tabela">
          <table>
            <thead>
              <tr>
                <th>Fonte</th>
                {(!tipoFixo || LISTA_TIPO[tipoFixo].coluna) && <th>{tipoFixo ? LISTA_TIPO[tipoFixo].coluna : 'Tipo'}</th>}
                <th>Área responsável</th>
                <th>Dados vinculados</th>
                <th>Informações vinculadas</th>
                <th>Status</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {lista.length === 0 && (
                <tr>
                  <td colSpan={7}>{tipoFixo ? LISTA_TIPO[tipoFixo].vazio : 'Nenhuma fonte encontrada.'}</td>
                </tr>
              )}
              {pag.itens.map((f) => {
                const link = `#/fontes?tipo=${f.tipo}&id=${encodeURIComponent(f.id)}`;
                return (
                  <tr key={`${f.tipo}-${f.id}`} title={f.descricao ?? undefined}>
                    <td>
                      <strong>{f.nome}</strong>
                    </td>
                    {!tipoFixo && (
                      <td>
                        {TIPOS[f.tipo].rotulo}
                        {f.detalhe && <span className="subtitulo">{f.tipo === 'RELATORIO' ? `Plataforma: ${f.detalhe}` : f.detalhe}</span>}
                      </td>
                    )}
                    {tipoFixo && LISTA_TIPO[tipoFixo].coluna && <td>{f.detalhe ?? '—'}</td>}
                    <td>{f.area_nome ?? '—'}</td>
                    <td>
                      <a className="contagem" href={`${link}&secao=vinculos`}>
                        {f.n_dados} {f.n_dados === 1 ? 'dado' : 'dados'}
                      </a>
                    </td>
                    <td>
                      {f.n_informacoes} {f.n_informacoes === 1 ? 'informação' : 'informações'}
                    </td>
                    <td>
                      <SeloStatus status={f.status} inativo={!f.ativo} />
                    </td>
                    <td>
                      <a className="botao-detalhes" href={link}>
                        Ver mais detalhes ›
                      </a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Paginacao p={pag} nome="fontes" />
      </BlocoLista>
    </>
  );
}

const SECOES: [string, string][] = [
  ['geral', 'Dados gerais'],
  ['vinculos', 'Vínculos'],
  ['historico', 'Histórico'],
];

/** Detalhe da fonte. Aberto por #/fontes?tipo=…&id=…&secao=… */
function DetalheFonte({ tipo, id, perfis, rotulo }: { tipo: Tipo; id: string; perfis: Perfil[]; rotulo: (l: string, c: unknown) => string }) {
  const t = TIPOS[tipo];
  const [item, setItem] = useState<Item | null>(null);
  const [vinculos, setVinculos] = useState<Vinculos | null>(null);
  const [responsaveis, setResponsaveis] = useState<{ nome: string; papel: string }[]>([]);
  const [erro, setErro] = useState(false);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const secaoPedida = useParametroRota('secao');
  const secao = SECOES.find(([k]) => k === secaoPedida)?.[0] ?? 'geral';
  const base = `#/fontes?tipo=${tipo}&id=${encodeURIComponent(id)}`;

  const carregar = useCallback(async () => {
    try {
      const [i, v, r] = await Promise.all([
        apiAutenticada<Item>(`/api/v1/${t.rota}/${encodeURIComponent(id)}`),
        apiAutenticada<Vinculos>(`/api/v1/fontes/${tipo}/${encodeURIComponent(id)}/vinculos`),
        apiAutenticada<{ nome: string; papel: string }[]>(`/api/v1/responsaveis?tipo_ativo=${tipo}&ativo_id=${encodeURIComponent(id)}`).catch(() => []),
      ]);
      setItem(i);
      setVinculos(v);
      setResponsaveis(r);
    } catch {
      setErro(true);
    }
  }, [t.rota, tipo, id]);
  useEffect(() => {
    carregar();
  }, [carregar]);

  if (erro) {
    return (
      <p className="aviso erro" role="alert">
        Fonte não encontrada. <a href="#/fontes">Voltar para fontes de dados</a>
      </p>
    );
  }
  if (!item || !vinculos) return <p>Carregando…</p>;
  const editavel = podeEscrever(perfis, item.area_id) && EDITAVEL.includes(item.status) && Boolean(item.ativo);
  const quem = (papel: string) =>
    responsaveis
      .filter((r) => r.papel === papel)
      .map((r) => r.nome)
      .join(', ') || '—';
  const txt = (k: string) => (item[k] as string | null) || '—';
  const campos: [string, string][] = [
    ['Nome', item.nome],
    ['Tipo', t.rotulo],
    ['Descrição', txt('finalidade')],
    ['Área responsável', item.area_nome ?? '—'],
    ...((tipo === 'SISTEMA'
      ? [
          ['Fabricante', txt('fabricante')],
          ['Responsável técnico', quem('TECNICO')],
        ]
      : tipo === 'PLANILHA'
        ? [
            ['Rótulo da planilha', txt('rotulo')],
            ['Caminho do arquivo', txt('localizacao')],
            ['Frequência de atualização', rotulo('frequencia', item.frequencia)],
          ]
        : [
            ['Workspace', txt('workspace')],
            ['Visões disponíveis no dashboard', txt('visoes')],
          ]) as [string, string][]),
    ['Status', STATUS[item.status] ?? item.status],
  ];

  return (
    <>
      <a className="voltar" href="#/fontes">
        ‹ Voltar para fontes de dados
      </a>
      <div className="cabecalho-detalhe">
        <h2>
          {item.nome} <SeloStatus status={item.status} inativo={!item.ativo} />
        </h2>
        {editavel && (
          <a className="botao neutro" href={`#/fontes?aba=${t.aba}&editar=${encodeURIComponent(id)}`}>
            Editar {t.rotulo.toLowerCase()}
          </a>
        )}
      </div>
      <div className="abas-pagina" role="tablist" aria-label="Seções da fonte">
        {SECOES.map(([k, titulo]) => (
          <a key={k} role="tab" aria-selected={k === secao} href={`${base}&secao=${k}`}>
            {titulo}
          </a>
        ))}
      </div>
      {aviso && (
        <p className={`aviso ${aviso.tipo}`} role={aviso.tipo === 'erro' ? 'alert' : 'status'}>
          {aviso.texto}
        </p>
      )}

      {secao === 'geral' && (
        <div className="grade-detalhe">
          <section className="bloco">
            <h3 className="bloco-titulo">Detalhes da fonte</h3>
            <dl className="ficha">
              {campos.map(([titulo, v]) => (
                <div key={titulo}>
                  <dt>{titulo}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </section>
          <div>
            <section className="bloco">
              <h3 className="bloco-titulo">Relacionamentos</h3>
              <ul className="relacionamentos">
                <li>
                  <a href={`${base}&secao=vinculos`}>
                    <Icone nome="banco" /> <strong>{vinculos.dados.length}</strong> {vinculos.dados.length === 1 ? 'vínculo com dado' : 'vínculos com dados'}
                  </a>
                </li>
                <li>
                  <Icone nome="documento" /> <strong>{vinculos.informacoes.length}</strong>{' '}
                  {vinculos.informacoes.length === 1 ? 'informação vinculada' : 'informações vinculadas'}
                </li>
                <li>
                  <Icone nome="camadas" /> Consumidores: {vinculos.consumidores.map((c) => c.nome).join(', ') || 'nenhum'}
                </li>
              </ul>
            </section>
            {tipo === 'SISTEMA' && <Modulos sistemaId={id} editavel={editavel} avisar={setAviso} aoMudar={carregar} />}
          </div>
        </div>
      )}
      {secao === 'vinculos' && <VinculosFonte tipo={tipo} item={item} vinculos={vinculos} editavel={editavel} avisar={setAviso} aoMudar={carregar} />}
      {secao === 'historico' && (
        <FluxoAtivo
          tipo={tipo}
          id={item.id}
          nome={item.nome}
          status={item.status}
          aoMudar={carregar}
          fechar={() => {
            window.location.hash = base;
          }}
        />
      )}
    </>
  );
}

/** Módulos do sistema (Etapa 8): usados como módulo de origem nos vínculos com dados. */
function Modulos({ sistemaId, editavel, avisar, aoMudar }: { sistemaId: string; editavel: boolean; avisar: (a: Aviso) => void; aoMudar: () => void }) {
  const url = `/api/v1/sistemas/${encodeURIComponent(sistemaId)}/modulos`;
  const [modulos, setModulos] = useState<Modulo[]>([]);
  const [nome, setNome] = useState('');
  const carregar = useCallback(() => {
    apiAutenticada<Modulo[]>(url)
      .then(setModulos)
      .catch(() => setModulos([]));
  }, [url]);
  useEffect(() => {
    carregar();
  }, [carregar]);

  const agir = async (f: () => Promise<unknown>, ok: string) => {
    try {
      await f();
      avisar({ tipo: 'ok', texto: ok });
      carregar();
      aoMudar();
    } catch (e) {
      avisar({ tipo: 'erro', texto: mensagem(e) });
    }
  };
  const incluir = (e: FormEvent) => {
    e.preventDefault();
    if (!nome.trim()) return;
    agir(() => apiAutenticada(url, { metodo: 'POST', corpo: { nome } }), 'Módulo incluído.').then(() => setNome(''));
  };

  return (
    <section className="bloco">
      <h3 className="bloco-titulo">Módulos</h3>
      <ul className="vinculos">
        {modulos.length === 0 && <li>Nenhum módulo cadastrado.</li>}
        {modulos.map((m) => (
          <li key={m.id}>
            <span>
              <strong>{m.nome}</strong> — {m.n_vinculos} {m.n_vinculos === 1 ? 'vínculo' : 'vínculos'}
            </span>
            {editavel && (
              <button type="button" className="neutro" onClick={() => agir(() => apiAutenticada(`${url}/${m.id}`, { metodo: 'DELETE' }), 'Módulo removido.')}>
                Remover
              </button>
            )}
          </li>
        ))}
      </ul>
      {editavel && (
        <form className="formulario" onSubmit={incluir}>
          <label>
            Novo módulo
            <input value={nome} maxLength={100} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Folha de pagamento" />
          </label>
          <div className="acoes">
            <button type="submit">Incluir módulo</button>
          </div>
        </form>
      )}
    </section>
  );
}

/** Valor do seletor de quem atualiza: id da pessoa ou "e:" + id da equipe. */
const valorResponsavel = (d: DadoVinculado) =>
  d.responsavel_atualizacao_equipe_id ? `e:${d.responsavel_atualizacao_equipe_id}` : (d.responsavel_atualizacao_id ?? '');
const corpoResponsavel = (v: string): Record<string, string | null> =>
  !v
    ? { responsavel_atualizacao_id: null, responsavel_atualizacao_equipe_id: null }
    : v.startsWith('e:')
      ? { responsavel_atualizacao_equipe_id: v.slice(2) }
      : { responsavel_atualizacao_id: v };

/** Vínculos da fonte: dado × módulo de origem × responsável pela atualização × informações, e manutenção dos vínculos. */
function VinculosFonte({
  tipo,
  item,
  vinculos,
  editavel,
  avisar,
  aoMudar,
}: { tipo: Tipo; item: Item; vinculos: Vinculos; editavel: boolean; avisar: (a: Aviso) => void; aoMudar: () => void }) {
  const sistema = tipo === 'SISTEMA';
  const [modulos, setModulos] = useState<Modulo[]>([]);
  const [pessoas, setPessoas] = useState<Ref[]>([]);
  const [equipes, setEquipes] = useState<Ref[]>([]);
  const [gerenciar, setGerenciar] = useState(false);

  useEffect(() => {
    if (!sistema) return;
    apiAutenticada<Modulo[]>(`/api/v1/sistemas/${encodeURIComponent(item.id)}/modulos`)
      .then(setModulos)
      .catch(() => setModulos([]));
    if (editavel)
      apiAutenticada<Ref[]>(`/api/v1/responsaveis/candidatos?tipo_ativo=SISTEMA&ativo_id=${encodeURIComponent(item.id)}&papel=TECNICO`)
        .then(setPessoas)
        .catch(() => setPessoas([]));
    if (editavel)
      apiAutenticada<Ref[]>('/api/v1/equipes')
        .then(setEquipes)
        .catch(() => setEquipes([]));
  }, [sistema, editavel, item.id]);

  const alterar = async (d: DadoVinculado, corpo: Record<string, string | null>) => {
    try {
      await apiAutenticada(`/api/v1/sistemas/${encodeURIComponent(item.id)}/dados/${encodeURIComponent(d.dado_id)}/${d.papel}`, { metodo: 'PUT', corpo });
      avisar({ tipo: 'ok', texto: 'Vínculo atualizado.' });
      aoMudar();
    } catch (e) {
      avisar({ tipo: 'erro', texto: mensagem(e) });
    }
  };
  const fecharGerenciar = () => {
    setGerenciar(false);
    aoMudar();
  };

  const ORIGEM: Record<string, string> = { SISTEMA: 'Sistema', PLANILHA: 'Planilha', RELATORIO: 'Dashboard' };
  const origemTipo = item.origem_tipo as string | null;
  const origemNome = item.origem_nome as string | null;

  return (
    <>
      {!sistema && (
        <section className="bloco">
          <h3 className="bloco-titulo">Origem dos dados brutos</h3>
          <dl className="ficha ficha-lado">
            <div>
              <dt>Tipo</dt>
              <dd>{(origemTipo && ORIGEM[origemTipo]) || '—'}</dd>
            </div>
            <div>
              <dt>Nome</dt>
              <dd>{origemNome || '—'}</dd>
            </div>
          </dl>
        </section>
      )}
      <section className="bloco">
        <h3 className="bloco-titulo">Dados vinculados</h3>
        <div className="acoes-bloco">
          {editavel && !gerenciar && (
            <button type="button" className="neutro" onClick={() => setGerenciar(true)}>
              Incluir ou remover vínculos
            </button>
          )}
        </div>
        <div className="tabela">
          <table>
            <thead>
              <tr>
                <th>Dado</th>
                {sistema && <th>Papel do sistema</th>}
                {sistema && <th>Módulo de origem</th>}
                {sistema && <th>Responsável pela atualização</th>}
                <th>Informações</th>
              </tr>
            </thead>
            <tbody>
              {vinculos.dados.length === 0 && (
                <tr>
                  <td colSpan={sistema ? 5 : 2}>Nenhum dado vinculado.</td>
                </tr>
              )}
              {vinculos.dados.map((d) => (
                <tr key={`${d.dado_id}-${d.papel ?? ''}`}>
                  <td>
                    <strong>{d.nome}</strong>
                    {d.ativo ? '' : ' (inativo)'}
                  </td>
                  {sistema && (
                    <td>
                      {PAPEL_SISTEMA[d.papel ?? ''] ?? d.papel}
                      {d.fonte_oficial ? <span className="subtitulo">Fonte oficial</span> : null}
                    </td>
                  )}
                  {sistema && (
                    <td>
                      {editavel ? (
                        <select
                          aria-label={`Módulo de origem de ${d.nome}`}
                          value={d.modulo_id ?? ''}
                          onChange={(e) => alterar(d, { modulo_id: e.target.value || null })}
                        >
                          <option value="">Não informado</option>
                          {modulos.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.nome}
                            </option>
                          ))}
                        </select>
                      ) : (
                        (d.modulo_nome ?? '—')
                      )}
                    </td>
                  )}
                  {sistema && (
                    <td>
                      {editavel ? (
                        <select
                          aria-label={`Responsável pela atualização de ${d.nome}`}
                          value={valorResponsavel(d)}
                          onChange={(e) => alterar(d, corpoResponsavel(e.target.value))}
                        >
                          <option value="">Não informado</option>
                          {valorResponsavel(d) && ![...pessoas.map((p) => p.id), ...equipes.map((q) => `e:${q.id}`)].includes(valorResponsavel(d)) && (
                            <option value={valorResponsavel(d)}>{d.responsavel_atualizacao_nome}</option>
                          )}
                          <optgroup label="Pessoas">
                            {pessoas.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.nome}
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label="Equipes e grupos">
                            {equipes.map((q) => (
                              <option key={q.id} value={`e:${q.id}`}>
                                {q.nome}
                              </option>
                            ))}
                          </optgroup>
                        </select>
                      ) : (
                        (d.responsavel_atualizacao_nome ?? '—')
                      )}
                    </td>
                  )}
                  <td>
                    {d.informacoes.length === 0
                      ? '—'
                      : d.informacoes.map((i, n) => (
                          <span key={i.id}>
                            {n > 0 && ', '}
                            <a href={`#/informacoes?id=${encodeURIComponent(i.id)}`}>{i.nome}</a>
                          </span>
                        ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {sistema && editavel && modulos.length === 0 && vinculos.dados.length > 0 && (
          <p className="dica">Cadastre os módulos do sistema em Dados gerais para indicar o módulo de origem de cada dado.</p>
        )}
      </section>

      {gerenciar && (
        <>
          {sistema && <VinculosDadoSistema lado="SISTEMA" id={item.id} nome={item.nome} editavel={editavel} fechar={fecharGerenciar} />}
          {!sistema && <VinculosSimples de={tipo} id={item.id} nome={item.nome} para="DADO" editavel={editavel} fechar={fecharGerenciar} />}
          {!sistema && <VinculosSimples de={tipo} id={item.id} nome={item.nome} para="INDICADOR" editavel={editavel} fechar={fecharGerenciar} />}
          {tipo !== 'RELATORIO' && (
            <VinculosSimples de={tipo} id={item.id} nome={item.nome} para={sistema ? 'PLANILHA' : 'SISTEMA'} editavel={editavel} fechar={fecharGerenciar} />
          )}
        </>
      )}

      <div className="grade-detalhe">
        <section className="bloco">
          <h3 className="bloco-titulo">Informações vinculadas</h3>
          <ul className="vinculos">
            {vinculos.informacoes.length === 0 && <li>Nenhuma informação vinculada.</li>}
            {vinculos.informacoes.map((i) => (
              <li key={i.id}>
                <span>
                  <a href={`#/informacoes?id=${encodeURIComponent(i.id)}`}>{i.nome}</a> · {i.area_nome ?? '—'}
                </span>
                <SeloStatus status={i.status_grupo} />
              </li>
            ))}
          </ul>
        </section>
        <section className="bloco">
          <h3 className="bloco-titulo">Consumidores</h3>
          <ul className="vinculos">
            {vinculos.consumidores.length === 0 && <li>Nenhum consumidor registrado nas informações vinculadas.</li>}
            {vinculos.consumidores.map((c) => (
              <li key={c.id}>{c.nome}</li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
