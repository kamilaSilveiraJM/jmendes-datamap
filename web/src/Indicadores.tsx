import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { useParametroRota } from './navegacao';
import { OrigemInformacao, OrigemResumo } from './OrigemInformacao';
import { GRUPO, ROTULO_GRUPO, SeloStatus } from './Status';
import { FluxoAtivo } from './Workflow';
import { Icone } from './Icone';
import { BlocoLista, Paginacao, usePaginacao } from './Lista';

export type Perfil = { perfil: string; area_id: string | null };
export type Area = { id: string; nome: string };
export type ItemLista = { lista: string; codigo: string; rotulo: string; descricao?: string | null };
type Indicador = {
  id: string;
  nome: string;
  descricao: string | null;
  formula: string | null;
  area_id: string;
  area_nome: string | null;
  categoria: string | null;
  classificacao: string | null;
  criticidade: string | null;
  frequencia: string | null;
  freq_recertificacao: string | null;
  status: string;
  status_grupo: string;
  n_dados: number;
  consumidores_nomes: string | null;
  consumidores_areas: string[];
  ativo: number;
};

// Mesma regra da API (api/src/indicadores.ts); a API é quem decide de fato.
const ESCRITA = ['CURADOR', 'DONO', 'ENTREVISTADOR'];
export const podeEscrever = (perfis: Perfil[], areaId?: string) =>
  perfis.some((p) => p.perfil === 'ADMIN' || (ESCRITA.includes(p.perfil) && (p.area_id === null || p.area_id === areaId)));
export const EDITAVEL = ['RASCUNHO', 'DEVOLVIDO'];

/** Rótulos de status como a tela mostra (agrupados, ver Status.tsx). O fluxo usa STATUS_FLUXO. */
export const STATUS: Record<string, string> = Object.fromEntries(Object.entries(GRUPO).map(([k, g]) => [k, ROTULO_GRUPO[g]]));

const MENSAGEM: Record<string, string> = {
  nome_obrigatorio: 'Informe o nome.',
  area_id_obrigatorio: 'Escolha a área.',
  area_invalida: 'Escolha uma área ativa.',
  nome_duplicado_na_area: 'Já existe uma informação com esse nome nessa área.',
  criticidade_invalido: 'Criticidade inválida.',
  categoria_invalido: 'Categoria da informação inválida.',
  classificacao_invalido: 'Classificação da informação inválida.',
  frequencia_invalido: 'Frequência inválida.',
  freq_recertificacao_invalido: 'Frequência de recertificação inválida.',
  indicador_em_fluxo: 'Informação em aprovação ou publicada não pode ser editada diretamente.',
  area_consumidora_invalida: 'Escolha só áreas ativas como consumidoras.',
  consumidores_areas_invalido: 'Lista de áreas consumidoras inválida.',
  dado_invalido: 'Escolha um dado ativo.',
  dado_ja_vinculado: 'Esse dado já está relacionado à informação.',
  acesso_negado: 'Você não tem permissão para alterar informações dessa área.',
};
const mensagem = (e: unknown) =>
  e instanceof ErroApi ? (MENSAGEM[e.codigo] ?? `Erro ao salvar (${e.codigo}).`) : 'Não foi possível falar com a API.';

const PENDENCIA: Record<string, string> = { dados: 'ao menos um dado', dono_area: 'um Dono (perfil) na área responsável, para aprovar' };

const VAZIO = { nome: '', area_id: '', descricao: '', formula: '', categoria: '', classificacao: '', criticidade: '', frequencia: '', freq_recertificacao: '', consumidores_areas: [] as string[], ativo: true };
type Form = typeof VAZIO & { id?: string };
/** Põe o balão da descrição logo abaixo do nome da informação (posição fixa na tela, fora do recorte da tabela). */
const posicionarBalao = (e: { currentTarget: HTMLTableRowElement }) => {
  const nome = e.currentTarget.querySelector('strong');
  const balao = e.currentTarget.querySelector<HTMLElement>('.balao');
  if (!nome || !balao) return;
  const r = nome.getBoundingClientRect();
  balao.style.top = `${r.bottom}px`;
  balao.style.left = `${r.left}px`;
};
type OpcaoFiltro ={ tipo: 'EQUIPE' | 'AREA'; id: string; nome: string };
const FILTRO_VAZIO = { q: '', area_id: '', consumidor: '', status: '', todos: false };

export function Indicadores({ perfis }: { perfis: Perfil[] }) {
  const [lista, setLista] = useState<Indicador[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [itens, setItens] = useState<ItemLista[]>([]);
  // Consumidor no formato TIPO:id (AREA/EQUIPE). Pode vir no endereço (#/informacoes?consumidor=EQUIPE:…).
  const consumidorRota = useParametroRota('consumidor');
  const [filtro, setFiltro] = useState(() => ({ ...FILTRO_VAZIO, consumidor: consumidorRota }));
  const [consumidores, setConsumidores] = useState<OpcaoFiltro[]>([]);
  const detalheId = useParametroRota('id'); // #/informacoes?id=… abre o detalhe
  const dadoFiltro = useParametroRota('dado_id'); // vindo da tela de Dados (RF-DAD-002)
  const [pendencias, setPendencias] = useState<string[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);

  const areasEscrita = areas.filter((a) => podeEscrever(perfis, a.id));
  const pag = usePaginacao(lista);
  const limpar = () => setFiltro(FILTRO_VAZIO);
  const novo = () => setForm({ ...VAZIO, area_id: filtro.area_id && podeEscrever(perfis, filtro.area_id) ? filtro.area_id : '' });
  const opcoes = (l: string) => itens.filter((i) => i.lista === l);
  const rotulo = (l: string, codigo: string | null) => (codigo ? (itens.find((i) => i.lista === l && i.codigo === codigo)?.rotulo ?? codigo) : '—');

  const carregar = useCallback(async () => {
    const q = new URLSearchParams();
    if (filtro.q.trim()) q.set('q', filtro.q.trim());
    if (filtro.area_id) q.set('area_id', filtro.area_id);
    const [tipoCons, idCons] = filtro.consumidor.split(':');
    if (idCons) q.set(tipoCons === 'EQUIPE' ? 'consumidor_equipe_id' : 'consumidor_area_id', idCons);
    if (filtro.status) q.set('status', filtro.status);
    if (filtro.todos) q.set('ativo', 'todos');
    if (dadoFiltro) q.set('dado_id', dadoFiltro);
    try {
      setLista(await apiAutenticada<Indicador[]>(`/api/v1/indicadores?${q}`));
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagem(e) });
    }
  }, [filtro, dadoFiltro]);

  useEffect(() => {
    Promise.all([
      apiAutenticada<Area[]>('/api/v1/areas'),
      apiAutenticada<ItemLista[]>('/api/v1/listas'),
      apiAutenticada<{ consumidores: OpcaoFiltro[] }>('/api/v1/indicadores/filtros'),
    ])
      .then(([a, l, f]) => {
        setAreas(a);
        setItens(l);
        setConsumidores(f.consumidores);
      })
      .catch((e) => setAviso({ tipo: 'erro', texto: mensagem(e) }));
  }, []);
  useEffect(() => {
    const t = setTimeout(carregar, 250); // espera a digitação da busca
    return () => clearTimeout(t);
  }, [carregar]);

  const atualizarPendencias = (id: string) =>
    apiAutenticada<{ pendencias: string[] }>(`/api/v1/indicadores/${id}/pendencias`)
      .then((r) => setPendencias(r.pendencias))
      .catch(() => {}); // só informativo

  const editar = (i: Indicador) => {
    setPendencias([]);
    atualizarPendencias(i.id);
    setForm({
      id: i.id,
      nome: i.nome,
      area_id: i.area_id,
      descricao: i.descricao ?? '',
      formula: i.formula ?? '',
      categoria: i.categoria ?? '',
      classificacao: i.classificacao ?? '',
      criticidade: i.criticidade ?? '',
      frequencia: i.frequencia ?? '',
      freq_recertificacao: i.freq_recertificacao ?? '',
      consumidores_areas: i.consumidores_areas ?? [],
      ativo: Boolean(i.ativo),
    });
  };

  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const { id, ...corpo } = form;
    try {
      await apiAutenticada(id ? `/api/v1/indicadores/${id}` : '/api/v1/indicadores', { metodo: id ? 'PUT' : 'POST', corpo });
      setAviso({ tipo: 'ok', texto: id ? 'Alteração salva.' : 'Informação cadastrada como rascunho.' });
      setForm(null);
      await carregar();
    } catch (erro) {
      setAviso({ tipo: 'erro', texto: mensagem(erro) });
    }
  };

  const campo = (k: keyof typeof VAZIO) => ({
    value: form ? String(form[k]) : '',
    onChange: (e: { target: { value: string } }) => form && setForm({ ...form, [k]: e.target.value }),
  });
  const selecao = (l: string, k: keyof typeof VAZIO, titulo: string) => (
    <label>
      {titulo}
      <select {...campo(k)}>
        <option value="">Não informado</option>
        {opcoes(l).map((o) => (
          <option key={o.codigo} value={o.codigo}>
            {o.rotulo}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <>
      {aviso && (
        <p className={`aviso ${aviso.tipo}`} role={aviso.tipo === 'erro' ? 'alert' : 'status'}>
          {aviso.texto}
        </p>
      )}

      {dadoFiltro && (
        <p className="aviso ok">
          Mostrando só as informações que usam o dado escolhido. <a href="#/informacoes">Mostrar todos</a>
        </p>
      )}

      {form ? (
        <form className="formulario painel" onSubmit={salvar}>
          <h2>{form.id ? 'Editar informação' : 'Nova informação'}</h2>
          <p className="ajuda">Só a área e o nome são obrigatórios agora. Os demais campos serão exigidos na submissão para aprovação.</p>
          {form.id && pendencias.length > 0 && (
            <p className="ajuda">Falta para submeter: {pendencias.map((p) => PENDENCIA[p] ?? p).join(', ')}.</p>
          )}
          <label>
            Nome
            <input required maxLength={150} {...campo('nome')} />
          </label>
          <label>
            Área
            <select required {...campo('area_id')}>
              <option value="">Escolha</option>
              {areasEscrita.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nome}
                </option>
              ))}
            </select>
          </label>
          {selecao('classificacao_informacao', 'classificacao', 'Classificação da informação')}
          {selecao('categoria_informacao', 'categoria', 'Categoria da informação')}
          {selecao('criticidade', 'criticidade', 'Criticidade')}
          {selecao('frequencia', 'frequencia', 'Frequência de apuração')}
          {selecao('freq_recertificacao', 'freq_recertificacao', 'Recertificação')}
          <fieldset className="largo marcadores">
            <legend>Áreas consumidoras (que usam ou recebem a informação)</legend>
            {areas.map((a) => (
              <label key={a.id} className="marcar">
                <input
                  type="checkbox"
                  checked={form.consumidores_areas.includes(a.id)}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      consumidores_areas: e.target.checked ? [...form.consumidores_areas, a.id] : form.consumidores_areas.filter((x) => x !== a.id),
                    })
                  }
                />
                {a.nome}
              </label>
            ))}
          </fieldset>
          <label className="largo">
            Descrição
            <textarea maxLength={2000} rows={3} {...campo('descricao')} />
          </label>
          <label className="largo">
            Fórmula de cálculo
            <textarea maxLength={2000} rows={2} {...campo('formula')} />
          </label>
          {form.id && (
            <label className="marcar">
              <input type="checkbox" checked={form.ativo} onChange={(e) => setForm({ ...form, ativo: e.target.checked })} />
              Ativo
            </label>
          )}
          <div className="acoes">
            <button type="submit">{form.id ? 'Salvar' : 'Cadastrar'}</button>
            <button type="button" className="neutro" onClick={() => setForm(null)}>
              Cancelar
            </button>
          </div>
        </form>
      ) : detalheId ? (
        <DetalheInformacao
          key={detalheId}
          id={detalheId}
          perfis={perfis}
          areas={areas}
          opcoes={opcoes}
          rotulo={rotulo}
          avisar={setAviso}
          editar={editar}
        />
      ) : (
        <>
          {areasEscrita.length > 0 && (
            <div className="acoes-pagina">
              <button type="button" onClick={novo}>
                <Icone nome="mais" tamanho={18} /> Nova informação
              </button>
            </div>
          )}
          <div className="barra-filtros">
            <label>
              Nome da informação
              <input type="search" placeholder="Buscar informação" value={filtro.q} onChange={(e) => setFiltro({ ...filtro, q: e.target.value })} />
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
              Consumidor
              <select value={filtro.consumidor} onChange={(e) => setFiltro({ ...filtro, consumidor: e.target.value })}>
                <option value="">Todos</option>
                {consumidores.map((o) => (
                  <option key={`${o.tipo}:${o.id}`} value={`${o.tipo}:${o.id}`}>
                    {o.nome}
                    {o.tipo === 'EQUIPE' ? ' (equipe/grupo)' : ' (área)'}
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
            <label className="marcar">
              <input type="checkbox" checked={filtro.todos} onChange={(e) => setFiltro({ ...filtro, todos: e.target.checked })} />
              Incluir inativas
            </label>
            <button type="button" className="neutro" onClick={limpar}>
              Limpar filtros
            </button>
          </div>

          <BlocoLista icone="documento" titulo="Informações cadastradas" total={lista.length} singular="informação encontrada" plural="informações encontradas">
            <div className="tabela">
              <table>
                <thead>
                  <tr>
                    <th>Informação</th>
                    <th>Classificação</th>
                    <th>Categoria</th>
                    <th>Área responsável</th>
                    <th>Dados vinculados</th>
                    <th>Consumidores</th>
                    <th>Status</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {lista.length === 0 && (
                    <tr>
                      <td colSpan={8}>Nenhuma informação encontrada.</td>
                    </tr>
                  )}
                  {pag.itens.map((i) => (
                    <tr
                      key={i.id}
                      className={i.ativo ? 'com-balao' : 'com-balao inativo'}
                      tabIndex={i.descricao ? 0 : undefined}
                      aria-describedby={i.descricao ? `desc-${i.id}` : undefined}
                      onMouseEnter={posicionarBalao}
                      onFocus={posicionarBalao}
                    >
                      <td>
                        <strong>{i.nome}</strong>
                        {/* Descrição em balão ao passar o mouse (ou focar) no registro. */}
                        {i.descricao && (
                          <span className="balao" role="tooltip" id={`desc-${i.id}`}>
                            {i.descricao}
                          </span>
                        )}
                      </td>
                      <td>{rotulo('classificacao_informacao', i.classificacao)}</td>
                      <td>{rotulo('categoria_informacao', i.categoria)}</td>
                      <td>{i.area_nome ?? '—'}</td>
                      <td>
                        <a className="contagem" href={`#/informacoes?id=${i.id}&secao=dados`}>
                          <Icone nome="banco" tamanho={16} /> {i.n_dados} {i.n_dados === 1 ? 'dado' : 'dados'}
                        </a>
                      </td>
                      <td>{i.consumidores_nomes ?? '—'}</td>
                      <td>
                        <SeloStatus status={i.status} inativo={!i.ativo} />
                      </td>
                      <td>
                        <a className="botao-detalhes" href={`#/informacoes?id=${i.id}`}>
                          Ver mais detalhes ›
                        </a>{' '}
                        {i.ativo && (
                          <a className="botao-detalhes" href={`#/mapa?id=${i.id}`}>
                            Abrir mapa
                          </a>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Paginacao p={pag} nome="informações" />
          </BlocoLista>
        </>
      )}
    </>
  );
}

/** Seções do detalhe da informação (Etapa 7). */
const SECOES = [
  ['geral', 'Dados gerais'],
  ['dados', 'Dados vinculados'],
  ['origem', 'Origem'],
  ['fluxo', 'Fluxo e histórico'],
] as const;

/**
 * Detalhe da informação: dados gerais (com as áreas consumidoras), dados vinculados, origem e fluxo, em abas.
 * Sem aba de responsáveis: a responsabilidade fica no dado; quem aprova é o Dono da área (perfil). Aberto por #/informacoes?id=…&secao=…
 */
function DetalheInformacao({
  id,
  perfis,
  areas,
  opcoes,
  rotulo,
  avisar,
  editar,
}: {
  id: string;
  perfis: Perfil[];
  areas: Area[];
  opcoes: (l: string) => ItemLista[];
  rotulo: (l: string, codigo: string | null) => string;
  avisar: (a: { tipo: 'erro' | 'ok'; texto: string }) => void;
  editar: (i: Indicador) => void;
}) {
  const [item, setItem] = useState<Indicador | null>(null);
  const [erro, setErro] = useState(false);
  const secaoPedida = useParametroRota('secao');
  // Endereços antigos: aba 'fontes' virou 'origem'; 'consumidores' e 'responsaveis' caem em Dados gerais.
  const secao = SECOES.find(([k]) => k === (secaoPedida === 'fontes' ? 'origem' : secaoPedida))?.[0] ?? 'geral';
  const abrir = (k: string) => {
    window.location.hash = `#/informacoes?id=${id}&secao=${k}`;
  };

  const carregar = useCallback(async () => {
    try {
      setItem(await apiAutenticada<Indicador>(`/api/v1/indicadores/${encodeURIComponent(id)}`));
    } catch {
      setErro(true);
    }
  }, [id]);
  useEffect(() => {
    carregar();
  }, [carregar]);

  // Quantas origens a informação tem, por tipo (atualiza ao voltar para Dados gerais).
  const [origens, setOrigens] = useState<{ planilha: number; sistema: number; dashboard: number } | null>(null);
  useEffect(() => {
    if (secao !== 'geral') return;
    const base = `/api/v1/indicadores/${encodeURIComponent(id)}`;
    Promise.all(['planilhas', 'sistemas', 'dashboards'].map((r) => apiAutenticada<unknown[]>(`${base}/${r}`)))
      .then(([p, s, d]) => setOrigens({ planilha: p.length, sistema: s.length, dashboard: d.length }))
      .catch(() => setOrigens(null));
  }, [id, secao]);
  const resumoOrigem = origens
    ? [
        origens.planilha && `${origens.planilha} ${origens.planilha === 1 ? 'planilha' : 'planilhas'}`,
        origens.sistema && `${origens.sistema} ${origens.sistema === 1 ? 'sistema' : 'sistemas'}`,
        origens.dashboard && `${origens.dashboard} ${origens.dashboard === 1 ? 'dashboard' : 'dashboards'}`,
      ]
        .filter(Boolean)
        .join(', ') || 'Nenhuma origem informada'
    : 'Origem (planilha, sistema ou dashboard)';

  if (erro) {
    return (
      <p className="aviso erro" role="alert">
        Informação não encontrada. <a href="#/informacoes">Voltar para informações</a>
      </p>
    );
  }
  if (!item) return <p>Carregando…</p>;
  const editavel = podeEscrever(perfis, item.area_id) && EDITAVEL.includes(item.status) && Boolean(item.ativo);
  /** Descrição do item da lista, mostrada ao passar o mouse sobre o valor. */
  const dica = (l: string, codigo: string | null) => (codigo ? opcoes(l).find((o) => o.codigo === codigo)?.descricao ?? undefined : undefined);
  const campos: [string, string, string?][] = [
    ['Nome', item.nome],
    ['Área responsável', item.area_nome ?? '—'],
    ['Classificação da informação', rotulo('classificacao_informacao', item.classificacao), dica('classificacao_informacao', item.classificacao)],
    ['Categoria da informação', rotulo('categoria_informacao', item.categoria), dica('categoria_informacao', item.categoria)],
    ['Descrição', item.descricao ?? '—'],
    ['Fórmula de cálculo', item.formula ?? '—'],
    ['Periodicidade', rotulo('frequencia', item.frequencia), dica('frequencia', item.frequencia)],
    ['Criticidade', rotulo('criticidade', item.criticidade), dica('criticidade', item.criticidade)],
    ['Recertificação', rotulo('freq_recertificacao', item.freq_recertificacao), dica('freq_recertificacao', item.freq_recertificacao)],
    ['Áreas consumidoras', item.consumidores_nomes ?? '—'],
  ];

  return (
    <>
      <a className="voltar" href="#/informacoes">
        ‹ Voltar para informações
      </a>
      <div className="cabecalho-detalhe">
        <h2>
          {item.nome} <SeloStatus status={item.status} inativo={!item.ativo} />
        </h2>
        <div className="acoes-pagina">
          {item.ativo && (
            <a className="botao neutro" href={`#/mapa?id=${item.id}`}>
              Abrir mapa
            </a>
          )}
          {editavel && (
            <button type="button" className="neutro" onClick={() => editar(item)}>
              Editar informação
            </button>
          )}
        </div>
      </div>
      <div className="abas-pagina" role="tablist" aria-label="Seções da informação">
        {SECOES.map(([k, t]) => (
          <a key={k} role="tab" aria-selected={k === secao} href={`#/informacoes?id=${id}&secao=${k}`}>
            {t}
          </a>
        ))}
      </div>

      {secao === 'geral' && (
        <div className="grade-detalhe">
          <section className="bloco">
            <h3 className="bloco-titulo">Detalhes da informação</h3>
            <dl className="ficha">
              {campos.map(([t, v, d]) => (
                <div key={t}>
                  <dt>{t}</dt>
                  <dd title={d} className={d ? 'com-dica' : undefined}>
                    {v}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="bloco">
            <h3 className="bloco-titulo">Relacionamentos</h3>
            <ul className="relacionamentos">
              <li>
                <button type="button" className="link" onClick={() => abrir('dados')}>
                  <Icone nome="banco" /> <strong>{item.n_dados}</strong> {item.n_dados === 1 ? 'dado vinculado' : 'dados vinculados'}
                </button>
              </li>
              <li>
                <button type="button" className="link" onClick={() => abrir('origem')}>
                  <Icone nome="camadas" /> {resumoOrigem}
                </button>
                <OrigemResumo id={item.id} />
              </li>
            </ul>
          </section>
        </div>
      )}
      {secao === 'dados' && (
        <DadosDoIndicador indicador={item} editavel={editavel} rotulo={rotulo} avisar={avisar} />
      )}
      {secao === 'origem' && <OrigemInformacao id={item.id} nome={item.nome} editavel={editavel} />}
      {secao === 'fluxo' && <FluxoAtivo tipo="INDICADOR" id={item.id} nome={item.nome} status={item.status} aoMudar={carregar} />}
    </>
  );
}

type DadoVinculado = { id: string; nome: string; area_nome: string | null; criticidade: string | null; lgpd: string | null; ativo: number };

/** Dados que compõem o indicador (#15, RF-IND-002); ≥1 dado exigido na submissão (RN-IND-005). */
function DadosDoIndicador({
  indicador,
  editavel,
  rotulo,
  avisar,
}: {
  indicador: Indicador;
  editavel: boolean;
  rotulo: (l: string, codigo: string | null) => string;
  avisar: (a: { tipo: 'erro' | 'ok'; texto: string }) => void;
}) {
  const [itens, setItens] = useState<DadoVinculado[]>([]);
  const [disponiveis, setDisponiveis] = useState<DadoVinculado[]>([]);
  const [escolhido, setEscolhido] = useState('');
  const base = `/api/v1/indicadores/${indicador.id}/dados`;

  const carregar = useCallback(async () => setItens(await apiAutenticada<DadoVinculado[]>(base)), [base]);
  useEffect(() => {
    carregar().catch((e) => avisar({ tipo: 'erro', texto: mensagem(e) }));
  }, [carregar, avisar]);
  useEffect(() => {
    if (editavel) apiAutenticada<DadoVinculado[]>('/api/v1/dados').then(setDisponiveis).catch(() => {});
  }, [editavel]);

  const rodar = async (acao: () => Promise<unknown>, texto: string) => {
    try {
      await acao();
      avisar({ tipo: 'ok', texto });
      await carregar();
      return true;
    } catch (e) {
      avisar({ tipo: 'erro', texto: mensagem(e) });
      return false;
    }
  };
  const incluir = async (e: FormEvent) => {
    e.preventDefault();
    if (await rodar(() => apiAutenticada(base, { metodo: 'POST', corpo: { dado_id: escolhido } }), 'Dado relacionado.')) setEscolhido('');
  };
  const livres = disponiveis.filter((d) => !itens.some((i) => i.id === d.id));

  return (
    <section className="painel gerenciar" aria-label={`Dados de ${indicador.nome}`}>
      <div className="titulo-painel">
        <h2>Dados que compõem: {indicador.nome}</h2>
        <a href={`#/dados?indicador_id=${indicador.id}`}>Abrir na tela de Dados</a>
      </div>
      <ul className="vinculos">
        {itens.length === 0 && <li>Nenhum dado relacionado. Ao menos um será exigido na submissão.</li>}
        {itens.map((d) => (
          <li key={d.id}>
            <span>
              <strong>{d.nome}</strong> — {d.area_nome ?? '—'}, criticidade {rotulo('criticidade', d.criticidade)}, LGPD {rotulo('lgpd', d.lgpd)}
              {d.ativo ? '' : ' (inativo)'}
            </span>
            {editavel && (
              <button
                type="button"
                className="neutro"
                aria-label={`Remover ${d.nome}`}
                onClick={() => rodar(() => apiAutenticada(`${base}/${d.id}`, { metodo: 'DELETE' }), 'Dado removido da informação.')}
              >
                Remover
              </button>
            )}
          </li>
        ))}
      </ul>
      {editavel && livres.length > 0 && (
        <form className="formulario" onSubmit={incluir}>
          <label>
            Dado
            <select required value={escolhido} onChange={(e) => setEscolhido(e.target.value)}>
              <option value="">Escolha</option>
              {livres.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nome} ({d.area_nome ?? '—'})
                </option>
              ))}
            </select>
          </label>
          <div className="acoes">
            <button type="submit">Relacionar</button>
          </div>
        </form>
      )}
    </section>
  );
}
