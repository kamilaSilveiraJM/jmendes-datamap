import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { useParametroRota } from './navegacao';
import { PainelResponsaveis, ResponsaveisAtivo } from './Responsaveis';
import { VinculosSimples } from './VinculosSimples';
import { GRUPO, ROTULO_GRUPO, SeloStatus } from './Status';
import { FluxoAtivo } from './Workflow';
import { Icone } from './Icone';
import { BlocoLista, Paginacao, usePaginacao } from './Lista';

export type Perfil = { perfil: string; area_id: string | null };
export type Area = { id: string; nome: string };
export type ItemLista = { lista: string; codigo: string; rotulo: string };
type Indicador = {
  id: string;
  nome: string;
  descricao: string | null;
  objetivo: string | null;
  formula: string | null;
  area_id: string;
  area_nome: string | null;
  categoria: string | null;
  classificacao: string | null;
  criticidade: string | null;
  frequencia: string | null;
  freq_recertificacao: string | null;
  relatorio_origem_id: string | null;
  relatorio_origem_nome: string | null;
  status: string;
  status_grupo: string;
  n_dados: number;
  consumidores_nomes: string | null;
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
  relatorio_invalido: 'Escolha um dashboard ativo.',
  indicador_em_fluxo: 'Informação em aprovação ou publicada não pode ser editada diretamente.',
  area_ja_consumidora: 'Essa área já consta como consumidora.',
  equipe_ja_consumidora: 'Essa equipe já consta como consumidora.',
  equipe_invalida: 'Escolha uma equipe ativa.',
  consumidor_obrigatorio: 'Escolha uma área ou uma equipe.',
  tipo_consumo_invalido: 'Tipo de consumo inválido.',
  dado_invalido: 'Escolha um dado ativo.',
  dado_ja_vinculado: 'Esse dado já está relacionado à informação.',
  acesso_negado: 'Você não tem permissão para alterar informações dessa área.',
};
const mensagem = (e: unknown) =>
  e instanceof ErroApi ? (MENSAGEM[e.codigo] ?? `Erro ao salvar (${e.codigo}).`) : 'Não foi possível falar com a API.';

const PENDENCIA: Record<string, string> = { responsavel: 'ao menos um responsável', dados: 'ao menos um dado', tecnico: 'Responsável técnico' };

const VAZIO = { nome: '', area_id: '', descricao: '', objetivo: '', formula: '', categoria: '', classificacao: '', criticidade: '', frequencia: '', freq_recertificacao: '', relatorio_origem_id: '', ativo: true };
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
  const [dashboards, setDashboards] = useState<{ id: string; nome: string }[]>([]);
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
      apiAutenticada<{ id: string; nome: string }[]>('/api/v1/dashboards'),
      apiAutenticada<{ consumidores: OpcaoFiltro[] }>('/api/v1/indicadores/filtros'),
    ])
      .then(([a, l, db, f]) => {
        setAreas(a);
        setItens(l);
        setDashboards(db);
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
      objetivo: i.objetivo ?? '',
      formula: i.formula ?? '',
      categoria: i.categoria ?? '',
      classificacao: i.classificacao ?? '',
      criticidade: i.criticidade ?? '',
      frequencia: i.frequencia ?? '',
      freq_recertificacao: i.freq_recertificacao ?? '',
      relatorio_origem_id: i.relatorio_origem_id ?? '',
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
          <label>
            Dashboard de origem
            <select {...campo('relatorio_origem_id')}>
              <option value="">Não informado</option>
              {dashboards.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nome}
                </option>
              ))}
            </select>
          </label>
          <label className="largo">
            Descrição
            <textarea maxLength={2000} rows={3} {...campo('descricao')} />
          </label>
          <label className="largo">
            Objetivo
            <textarea maxLength={2000} rows={2} {...campo('objetivo')} />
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
          {form.id && <ResponsaveisAtivo tipo="INDICADOR" id={form.id} editavel aoMudar={() => form.id && atualizarPendencias(form.id)} />}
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
  ['consumidores', 'Consumidores'],
  ['fontes', 'Planilhas e dashboards'],
  ['responsaveis', 'Responsáveis'],
  ['fluxo', 'Fluxo e histórico'],
] as const;

/** Detalhe da informação: dados gerais, vínculos, responsáveis e fluxo, em abas. Aberto por #/informacoes?id=…&secao=… */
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
  const secao = SECOES.find(([k]) => k === secaoPedida)?.[0] ?? 'geral';
  const abrir = (k: string) => {
    window.location.hash = `#/informacoes?id=${id}&secao=${k}`;
  };
  const voltar = () => abrir('geral');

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

  if (erro) {
    return (
      <p className="aviso erro" role="alert">
        Informação não encontrada. <a href="#/informacoes">Voltar para informações</a>
      </p>
    );
  }
  if (!item) return <p>Carregando…</p>;
  const editavel = podeEscrever(perfis, item.area_id) && EDITAVEL.includes(item.status) && Boolean(item.ativo);
  const campos: [string, string][] = [
    ['Nome', item.nome],
    ['Área responsável', item.area_nome ?? '—'],
    ['Classificação da informação', rotulo('classificacao_informacao', item.classificacao)],
    ['Categoria da informação', rotulo('categoria_informacao', item.categoria)],
    ['Descrição', item.descricao ?? '—'],
    ['Objetivo', item.objetivo ?? '—'],
    ['Fórmula de cálculo', item.formula ?? '—'],
    ['Periodicidade', rotulo('frequencia', item.frequencia)],
    ['Criticidade', rotulo('criticidade', item.criticidade)],
    ['Recertificação', rotulo('freq_recertificacao', item.freq_recertificacao)],
    ['Disponibilização (dashboard de origem)', item.relatorio_origem_nome ?? '—'],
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
              {campos.map(([t, v]) => (
                <div key={t}>
                  <dt>{t}</dt>
                  <dd>{v}</dd>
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
                <button type="button" className="link" onClick={() => abrir('consumidores')}>
                  <Icone nome="camadas" /> Consumidores: {item.consumidores_nomes ?? 'nenhum'}
                </button>
              </li>
            </ul>
          </section>
        </div>
      )}
      {secao === 'dados' && (
        <DadosDoIndicador indicador={item} editavel={editavel} rotulo={rotulo} avisar={avisar} fechar={voltar} />
      )}
      {secao === 'consumidores' && (
        <Consumidores indicador={item} editavel={editavel} areas={areas} opcoes={opcoes} rotulo={rotulo} avisar={avisar} fechar={voltar} />
      )}
      {secao === 'fontes' && (
        <>
          <VinculosSimples de="INDICADOR" id={item.id} nome={item.nome} para="PLANILHA" editavel={editavel} fechar={voltar} />
          <VinculosSimples de="INDICADOR" id={item.id} nome={item.nome} para="RELATORIO" editavel={editavel} fechar={voltar} />
        </>
      )}
      {secao === 'responsaveis' && (
        <PainelResponsaveis tipo="INDICADOR" id={item.id} nome={item.nome} editavel={podeEscrever(perfis, item.area_id) && Boolean(item.ativo)} fechar={voltar} />
      )}
      {secao === 'fluxo' && <FluxoAtivo tipo="INDICADOR" id={item.id} nome={item.nome} status={item.status} aoMudar={carregar} fechar={voltar} />}
    </>
  );
}

type Consumidor = {
  area_id: string | null;
  equipe_id: string | null;
  consumidor_tipo: 'AREA' | 'EQUIPE';
  consumidor_id: string;
  consumidor_nome: string;
  equipe_tipo: string | null;
  tipo_consumo: string | null;
  frequencia: string | null;
  finalidade: string | null;
  forma_consumo: string | null;
};
type EquipeOpcao = { id: string; nome: string; tipo: string };
const CONSUMO_VAZIO = { consumidor: '', finalidade: '', forma_consumo: '', tipo_consumo: '', frequencia: '' };

/**
 * Consumidores da informação (#16, RF-IND-003; Etapa 9): área ou equipe/grupo, cada um uma vez só (RN-IND-007),
 * com finalidade de uso, forma de consumo, tipo e frequência. Consumir não dá permissão nem responsabilidade.
 */
function Consumidores({
  indicador,
  editavel,
  areas,
  opcoes,
  rotulo,
  avisar,
  fechar,
}: {
  indicador: Indicador;
  editavel: boolean;
  areas: Area[];
  opcoes: (l: string) => ItemLista[];
  rotulo: (l: string, codigo: string | null) => string;
  avisar: (a: { tipo: 'erro' | 'ok'; texto: string }) => void;
  fechar: () => void;
}) {
  const [itens, setItens] = useState<Consumidor[]>([]);
  const [equipes, setEquipes] = useState<EquipeOpcao[]>([]);
  const [novo, setNovo] = useState(CONSUMO_VAZIO);
  const [editando, setEditando] = useState<Consumidor | null>(null);
  const base = `/api/v1/indicadores/${indicador.id}/consumidores`;

  const carregar = useCallback(async () => setItens(await apiAutenticada<Consumidor[]>(base)), [base]);
  useEffect(() => {
    carregar().catch((e) => avisar({ tipo: 'erro', texto: mensagem(e) }));
  }, [carregar, avisar]);
  useEffect(() => {
    if (editavel)
      apiAutenticada<EquipeOpcao[]>('/api/v1/equipes')
        .then(setEquipes)
        .catch(() => setEquipes([]));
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
  const url = (i: Consumidor) => (i.consumidor_tipo === 'EQUIPE' ? `${base}/equipe/${i.consumidor_id}` : `${base}/${i.consumidor_id}`);
  const atributos = () => ({ finalidade: novo.finalidade, forma_consumo: novo.forma_consumo, tipo_consumo: novo.tipo_consumo, frequencia: novo.frequencia });
  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    if (editando) {
      if (await rodar(() => apiAutenticada(url(editando), { metodo: 'PUT', corpo: atributos() }), 'Consumidor atualizado.')) {
        setEditando(null);
        setNovo(CONSUMO_VAZIO);
      }
      return;
    }
    const [tipo, id] = novo.consumidor.split(':');
    const corpo = { [tipo === 'EQUIPE' ? 'equipe_id' : 'area_id']: id, ...atributos() };
    if (await rodar(() => apiAutenticada(base, { metodo: 'POST', corpo }), 'Consumidor incluído.')) setNovo(CONSUMO_VAZIO);
  };
  const editar = (i: Consumidor) => {
    setEditando(i);
    setNovo({
      consumidor: `${i.consumidor_tipo}:${i.consumidor_id}`,
      finalidade: i.finalidade ?? '',
      forma_consumo: i.forma_consumo ?? '',
      tipo_consumo: i.tipo_consumo ?? '',
      frequencia: i.frequencia ?? '',
    });
  };
  const usado = (tipo: string, id: string) => itens.some((i) => i.consumidor_tipo === tipo && i.consumidor_id === id);
  const selecao = (l: string, k: 'tipo_consumo' | 'frequencia' | 'forma_consumo', titulo: string) => (
    <label>
      {titulo}
      <select value={novo[k]} onChange={(e) => setNovo({ ...novo, [k]: e.target.value })}>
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
    <section className="painel gerenciar" aria-label={`Consumidores de ${indicador.nome}`}>
      <div className="titulo-painel">
        <h2>Consumidores: {indicador.nome}</h2>
        <button type="button" className="neutro" onClick={fechar}>
          Fechar
        </button>
      </div>
      <p className="ajuda">Consumir uma informação não dá permissão de edição nem responsabilidade sobre ela.</p>
      <ul className="vinculos">
        {itens.length === 0 && <li>Nenhum consumidor registrado.</li>}
        {itens.map((i) => (
          <li key={`${i.consumidor_tipo}-${i.consumidor_id}`}>
            <span>
              <strong>{i.consumidor_nome}</strong> ({i.consumidor_tipo === 'AREA' ? 'área' : i.equipe_tipo === 'GRUPO' ? 'grupo' : 'equipe'}) —{' '}
              {rotulo('forma_consumo', i.forma_consumo)}
              {i.finalidade ? ` · ${i.finalidade}` : ''} · {rotulo('tipo_consumo', i.tipo_consumo)}, {rotulo('frequencia', i.frequencia)}
            </span>
            {editavel && (
              <span className="acoes">
                <button type="button" className="neutro" onClick={() => editar(i)}>
                  Editar
                </button>
                <button
                  type="button"
                  className="neutro"
                  aria-label={`Remover ${i.consumidor_nome}`}
                  onClick={() => rodar(() => apiAutenticada(url(i), { metodo: 'DELETE' }), 'Consumidor removido.')}
                >
                  Remover
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {editavel && (
        <form className="formulario" onSubmit={salvar}>
          <label>
            Consumidor
            <select required disabled={Boolean(editando)} value={novo.consumidor} onChange={(e) => setNovo({ ...novo, consumidor: e.target.value })}>
              <option value="">Escolha</option>
              {editando && <option value={novo.consumidor}>{editando.consumidor_nome}</option>}
              <optgroup label="Áreas">
                {areas
                  .filter((a) => !usado('AREA', a.id))
                  .map((a) => (
                    <option key={a.id} value={`AREA:${a.id}`}>
                      {a.nome}
                    </option>
                  ))}
              </optgroup>
              <optgroup label="Equipes e grupos">
                {equipes
                  .filter((q) => !usado('EQUIPE', q.id))
                  .map((q) => (
                    <option key={q.id} value={`EQUIPE:${q.id}`}>
                      {q.nome}
                    </option>
                  ))}
              </optgroup>
            </select>
          </label>
          <label>
            Finalidade de uso
            <input maxLength={500} value={novo.finalidade} onChange={(e) => setNovo({ ...novo, finalidade: e.target.value })} />
          </label>
          {selecao('forma_consumo', 'forma_consumo', 'Forma de consumo')}
          {selecao('tipo_consumo', 'tipo_consumo', 'Tipo de consumo')}
          {selecao('frequencia', 'frequencia', 'Frequência de consumo')}
          <div className="acoes">
            <button type="submit">{editando ? 'Salvar' : 'Incluir'}</button>
            {editando && (
              <button
                type="button"
                className="neutro"
                onClick={() => {
                  setEditando(null);
                  setNovo(CONSUMO_VAZIO);
                }}
              >
                Cancelar
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}

type DadoVinculado = { id: string; nome: string; area_nome: string | null; criticidade: string | null; lgpd: string | null; ativo: number };

/** Dados que compõem o indicador (#15, RF-IND-002); ≥1 dado exigido na submissão (RN-IND-005). */
function DadosDoIndicador({
  indicador,
  editavel,
  rotulo,
  avisar,
  fechar,
}: {
  indicador: Indicador;
  editavel: boolean;
  rotulo: (l: string, codigo: string | null) => string;
  avisar: (a: { tipo: 'erro' | 'ok'; texto: string }) => void;
  fechar: () => void;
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
        <button type="button" className="neutro" onClick={fechar}>
          Fechar
        </button>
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
