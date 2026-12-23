import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { useParametroRota } from './navegacao';
import { ORDEM, OrigemInformacao, OrigemResumo, type Registro, TIPOS, type Tipo } from './OrigemInformacao';
import { FluxoAtivo } from './Workflow';
import { Icone } from './Icone';
import { BlocoLista, Paginacao, usePaginacao } from './Lista';
import { NovaFonteModal } from './NovaFonteModal';
import { NovoDadoModal } from './NovoDadoModal';
import { type DadoRasc, ErroRasc, type FonteRasc, type Progresso, gravarRascunhos, novoProgresso, usados } from './rascunhos';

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

const MENSAGEM: Record<string, string> = {
  nome_obrigatorio: 'Informe o nome.',
  area_id_obrigatorio: 'Escolha a área.',
  area_invalida: 'Escolha uma área ativa.',
  nome_duplicado_na_area: 'Já existe uma informação com esse nome nessa área.',
  criticidade_invalido: 'Criticidade inválida.',
  categoria_invalido: 'Categoria da informação inválida.',
  classificacao_invalido: 'Classificação da informação inválida.',
  frequencia_invalido: 'Frequência inválida.',
  area_consumidora_invalida: 'Escolha só áreas ativas como consumidoras.',
  consumidores_areas_invalido: 'Lista de áreas consumidoras inválida.',
  dado_invalido: 'Escolha um dado ativo.',
  dado_ja_vinculado: 'Esse dado já está relacionado à informação.',
  acesso_negado: 'Você não tem permissão para alterar informações dessa área.',
  vinculo_ja_existe: 'Essa origem já está registrada.',
  indicador_em_fluxo: 'Informação em aprovação ou publicada: abra nova revisão para mudar dados ou origem.',
};
const mensagem = (e: unknown) =>
  e instanceof ErroApi ? (MENSAGEM[e.codigo] ?? `Erro ao salvar (${e.codigo}).`) : 'Não foi possível falar com a API.';

const PENDENCIA: Record<string, string> = { dados: 'ao menos um dado', dono_area: 'um Dono (perfil) na área responsável, para aprovar' };

const VAZIO = {
  nome: '',
  area_id: '',
  descricao: '',
  formula: '',
  categoria: '',
  classificacao: '',
  criticidade: '',
  frequencia: '',
  consumidores_areas: [] as string[],
  dados_ids: [] as string[], // Dado vinculado (várias); gravado em /indicadores/:id/dados
  origem: '', // Origem da informação (uma só), no formato TIPO:id; gravada nos vínculos de planilha, sistema ou dashboard
  ativo: true,
};
type Form = typeof VAZIO & { id?: string };
type Opcao = { id: string; nome: string };
type OpcaoOrigem = Opcao & { tipo: Tipo };
/** Vínculos já gravados da informação, para saber o que incluir e o que remover ao salvar. */
type Vinculos = { dados_ids: string[]; origem: string };
const SEM_VINCULOS: Vinculos = { dados_ids: [], origem: '' };

/** Lista suspensa com várias escolhas (caixas de seleção dentro de um painel que abre e fecha). */
export function MultiSelecao({ titulo, opcoes, valor, onChange }: { titulo: string; opcoes: Opcao[]; valor: string[]; onChange: (v: string[]) => void }) {
  const nomes = opcoes.filter((o) => valor.includes(o.id)).map((o) => o.nome);
  const todas = opcoes.length > 0 && opcoes.every((o) => valor.includes(o.id));
  const alternarTodas = (e: { preventDefault: () => void }) => {
    e.preventDefault(); // o botão fica no sumário: não deve abrir nem fechar o painel
    onChange(todas ? [] : [...valor, ...opcoes.filter((o) => !valor.includes(o.id)).map((o) => o.id)]);
  };
  return (
    <div className="largo multi">
      <span className="rotulo">{titulo}</span>
      <details>
        <summary>
          {nomes.length ? `${nomes.length} selecionada(s): ${nomes.join(', ')}` : 'Escolha uma ou mais'}
          {opcoes.length > 0 && (
            <button type="button" className="neutro" style={{ float: 'right' }} onClick={alternarTodas}>
              {todas ? 'Limpar seleção' : 'Selecionar todas'}
            </button>
          )}
        </summary>
        <div className="multi-opcoes">
          {opcoes.map((o) => (
            <label key={o.id} className="marcar">
              <input type="checkbox" checked={valor.includes(o.id)} onChange={(e) => onChange(e.target.checked ? [...valor, o.id] : valor.filter((x) => x !== o.id))} />
              {o.nome}
            </label>
          ))}
        </div>
      </details>
    </div>
  );
}

/** Escolhe um item da lista e o inclui com o botão +; os incluídos aparecem como etiquetas removíveis. */
function MaisLista({
  titulo,
  opcoes,
  valor,
  onChange,
  aoCadastrar,
}: {
  titulo: string;
  opcoes: Opcao[];
  valor: string[];
  onChange: (v: string[]) => void;
  aoCadastrar?: () => void;
}) {
  const [escolhido, setEscolhido] = useState('');
  const nome = (id: string) => opcoes.find((o) => o.id === id)?.nome ?? id;
  return (
    <div className="largo multi">
      <span className="rotulo">{titulo}</span>
      <div className="mais-lista">
        <select value={escolhido} onChange={(e) => setEscolhido(e.target.value)} aria-label={titulo}>
          <option value="">Escolha um dado</option>
          {opcoes
            .filter((o) => !valor.includes(o.id))
            .map((o) => (
              <option key={o.id} value={o.id}>
                {o.nome}
              </option>
            ))}
        </select>
        <button
          type="button"
          aria-label="Adicionar dado"
          onClick={() => {
            if (!escolhido) return;
            onChange([...valor, escolhido]);
            setEscolhido('');
          }}
        >
          <Icone nome="mais" tamanho={18} />
        </button>
        {aoCadastrar && (
          <button type="button" className="neutro" onClick={aoCadastrar}>
            Cadastrar novo dado
          </button>
        )}
      </div>
      <ul className="etiquetas">
        {valor.map((id) => (
          <li key={id}>
            {nome(id)}
            <button type="button" className="neutro" aria-label={`Remover ${nome(id)}`} onClick={() => onChange(valor.filter((x) => x !== id))}>
              ×
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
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
const FILTRO_VAZIO = { q: '', area_id: '', consumidor: '', categoria: '', classificacao: '' };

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
  const [novoDado, setNovoDado] = useState(false);
  const [novaFonte, setNovaFonte] = useState<'informacao' | 'dado' | null>(null);
  const [rascDados, setRascDados] = useState<DadoRasc[]>([]); // dados novos, gravados só ao salvar a informação
  const [rascFontes, setRascFontes] = useState<FonteRasc[]>([]);
  const [origemSugerida, setOrigemSugerida] = useState('');
  const progresso = useRef<Progresso>(novoProgresso());
  const limparRasc = () => {
    setRascDados([]);
    setRascFontes([]);
    setOrigemSugerida('');
    progresso.current = novoProgresso();
  };
  const [dadosOpcoes, setDadosOpcoes] = useState<Opcao[]>([]);
  const [origemOpcoes, setOrigemOpcoes] = useState<OpcaoOrigem[]>([]);
  const [vinculosAtuais, setVinculosAtuais] = useState<Vinculos>(SEM_VINCULOS);
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);

  const areasEscrita = areas.filter((a) => podeEscrever(perfis, a.id));
  const pag = usePaginacao(lista);
  const limpar = () => setFiltro(FILTRO_VAZIO);
  const novo = () => {
    limparRasc();
    setVinculosAtuais(SEM_VINCULOS);
    setForm({ ...VAZIO, area_id: filtro.area_id && podeEscrever(perfis, filtro.area_id) ? filtro.area_id : '' });
  };
  const opcoes = (l: string) => itens.filter((i) => i.lista === l);
  const rotulo = (l: string, codigo: string | null) => (codigo ? (itens.find((i) => i.lista === l && i.codigo === codigo)?.rotulo ?? codigo) : '—');

  const carregar = useCallback(async () => {
    const q = new URLSearchParams();
    if (filtro.q.trim()) q.set('q', filtro.q.trim());
    if (filtro.area_id) q.set('area_id', filtro.area_id);
    const [tipoCons, idCons] = filtro.consumidor.split(':');
    if (idCons) q.set(tipoCons === 'EQUIPE' ? 'consumidor_equipe_id' : 'consumidor_area_id', idCons);
    if (filtro.categoria) q.set('categoria', filtro.categoria);
    if (filtro.classificacao) q.set('classificacao', filtro.classificacao);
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
      apiAutenticada<(Opcao & { ativo: number })[]>('/api/v1/dados'),
      ...ORDEM.map((t) => apiAutenticada<(Opcao & { ativo: number })[]>(`/api/v1/${TIPOS[t].rota}`)),
    ])
      .then(([a, l, f, d, ...fontes]) => {
        setAreas(a);
        setItens(l);
        setConsumidores(f.consumidores);
        setDadosOpcoes(d.filter((x) => x.ativo !== 0));
        setOrigemOpcoes(fontes.flatMap((lista, i) => lista.filter((x) => x.ativo !== 0).map((x) => ({ id: x.id, nome: x.nome, tipo: ORDEM[i] }))));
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

  const lerVinculos = async (id: string): Promise<Vinculos> => {
    const base = `/api/v1/indicadores/${encodeURIComponent(id)}`;
    const [dados, ...fontes] = await Promise.all([
      apiAutenticada<Opcao[]>(`${base}/dados`),
      ...ORDEM.map((t) => apiAutenticada<Registro[]>(`${base}/${TIPOS[t].rota}`)),
    ]);
    const primeira = fontes.flatMap((l, i) => l.map((r) => `${ORDEM[i]}:${r.id}`))[0] ?? '';
    return { dados_ids: dados.map((d) => d.id), origem: primeira };
  };

  /** Deixa os vínculos gravados iguais aos do formulário: inclui o que entrou e remove o que saiu. */
  const gravarVinculos = async (id: string, novos: Vinculos, antes: Vinculos) => {
    const base = `/api/v1/indicadores/${encodeURIComponent(id)}`;
    for (const d of antes.dados_ids.filter((x) => !novos.dados_ids.includes(x))) await apiAutenticada(`${base}/dados/${encodeURIComponent(d)}`, { metodo: 'DELETE' });
    for (const d of novos.dados_ids.filter((x) => !antes.dados_ids.includes(x))) await apiAutenticada(`${base}/dados`, { metodo: 'POST', corpo: { dado_id: d } });
    if (novos.origem === antes.origem) return;
    if (antes.origem) {
      const [t, oid] = antes.origem.split(':') as [Tipo, string];
      await apiAutenticada(`${base}/${TIPOS[t].rota}/${encodeURIComponent(oid)}`, { metodo: 'DELETE' });
    }
    const [t, oid] = novos.origem.split(':') as [Tipo, string];
    await apiAutenticada(`${base}/${TIPOS[t].rota}`, { metodo: 'POST', corpo: { [TIPOS[t].campo]: oid } });
  };

  const editar = async (i: Indicador) => {
    limparRasc();
    setPendencias([]);
    atualizarPendencias(i.id);
    let v = SEM_VINCULOS;
    try {
      v = await lerVinculos(i.id);
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagem(e) });
      return;
    }
    setVinculosAtuais(v);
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
      consumidores_areas: i.consumidores_areas ?? [],
      dados_ids: v.dados_ids,
      origem: v.origem,
      ativo: Boolean(i.ativo),
    });
  };

  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const { id, dados_ids, origem, ...corpo } = form;
    if (!corpo.consumidores_areas.length) return setAviso({ tipo: 'erro', texto: 'Escolha ao menos uma área consumidora.' });
    if (!dados_ids.length) return setAviso({ tipo: 'erro', texto: 'Vincule ao menos um dado.' });
    if (!origem) return setAviso({ tipo: 'erro', texto: 'Escolha a origem da informação.' });
    try {
      let dadosFinais = dados_ids;
      let origemFinal = origem;
      if (rascDados.length || rascFontes.length) {
        const u = usados(rascFontes, rascDados, dados_ids, origem);
        await gravarRascunhos(u.fontes, u.dados, progresso.current);
        const mapa = progresso.current.mapa;
        dadosFinais = dados_ids.map((d) => mapa[d] ?? d);
        origemFinal = origem.replace(/:(.+)$/, (_, i: string) => `:${mapa[i] ?? i}`);
      }
      const salvo = await apiAutenticada<{ id: string }>(id ? `/api/v1/indicadores/${id}` : '/api/v1/indicadores', { metodo: id ? 'PUT' : 'POST', corpo });
      try {
        await gravarVinculos(salvo.id, { dados_ids: dadosFinais, origem: origemFinal }, vinculosAtuais);
      } catch (erro) {
        // A informação já foi gravada: o formulário passa a editá-la, para não duplicar no novo envio.
        setForm({ ...form, id: salvo.id });
        setVinculosAtuais(await lerVinculos(salvo.id).catch(() => vinculosAtuais));
        await carregar();
        return setAviso({ tipo: 'erro', texto: `Informação salva, mas dados ou origem não: ${mensagem(erro)}` });
      }
      setAviso({ tipo: 'ok', texto: id ? 'Alteração salva.' : 'Informação cadastrada.' });
      limparRasc();
      setForm(null);
      await carregar();
    } catch (erro) {
      setAviso({ tipo: 'erro', texto: erro instanceof ErroRasc ? `${erro.message} Corrija e salve de novo.` : mensagem(erro) });
    }
  };

  const cancelar = () => {
    if ((rascDados.length || rascFontes.length) && !window.confirm('Descartar os itens novos não salvos?')) return;
    limparRasc();
    setForm(null);
  };
  const dadosTodos = [...dadosOpcoes, ...rascDados.map((d) => ({ id: d.id, nome: `${d.nome} (novo)` }))];
  const origensTodas: OpcaoOrigem[] = [...origemOpcoes, ...rascFontes.map((f) => ({ id: f.id, nome: `${f.nome} (nova)`, tipo: f.tipo }))];
  const addFonte = (f: FonteRasc, dados: DadoRasc[]) => {
    setRascFontes((x) => [...x, f]);
    setRascDados((x) => [...x, ...dados]);
  };

  const campo = (k: keyof typeof VAZIO) => ({
    value: form ? String(form[k]) : '',
    onChange: (e: { target: { value: string } }) => form && setForm({ ...form, [k]: e.target.value }),
  });
  const selecao = (l: string, k: keyof typeof VAZIO, titulo: string) => (
    <label>
      {titulo}
      <select required {...campo(k)}>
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
          <p className="ajuda">Todos os campos são obrigatórios.</p>
          <label>
            Nome
            <input required maxLength={150} {...campo('nome')} />
          </label>
          {selecao('classificacao_informacao', 'classificacao', 'Classificação da informação')}
          {selecao('categoria_informacao', 'categoria', 'Categoria da informação')}
          <label className="largo">
            Descrição
            <textarea required maxLength={2000} rows={3} {...campo('descricao')} />
          </label>
          <label className="largo">
            Fórmula de cálculo
            <textarea required maxLength={2000} rows={2} {...campo('formula')} />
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
          {selecao('criticidade', 'criticidade', 'Criticidade')}
          {selecao('frequencia', 'frequencia', 'Frequência de apuração')}
          <MultiSelecao
            titulo="Áreas consumidoras (que usam ou recebem a informação)"
            opcoes={areas}
            valor={form.consumidores_areas}
            onChange={(v) => setForm({ ...form, consumidores_areas: v })}
          />
          <MaisLista
            titulo="Dado vinculado"
            opcoes={dadosTodos}
            valor={form.dados_ids}
            onChange={(v) => setForm({ ...form, dados_ids: v })}
            aoCadastrar={areasEscrita.length ? () => setNovoDado(true) : undefined}
          />
          {novoDado && (
            <NovoDadoModal
              perfis={perfis}
              areaInicial={form.area_id}
              fontesRasc={rascFontes}
              origemSugerida={origemSugerida}
              aoCadastrarFonte={() => setNovaFonte('dado')}
              aoFechar={() => setNovoDado(false)}
              aoCriar={(d) => {
                setRascDados((x) => [...x, d]);
                setForm({ ...form, dados_ids: [...form.dados_ids, d.id] });
                setNovoDado(false);
                setOrigemSugerida('');
                setAviso({ tipo: 'ok', texto: `Dado "${d.nome}" adicionado. Ele será gravado e vinculado ao salvar a informação.` });
              }}
            />
          )}
          <label>
            Origem da informação
            <div className="mais-lista">
              <select required {...campo('origem')}>
                <option value="">Escolha</option>
                {ORDEM.map((t) => (
                  <optgroup key={t} label={TIPOS[t].rotulo}>
                    {origensTodas
                      .filter((o) => o.tipo === t)
                      .map((o) => (
                        <option key={o.id} value={`${t}:${o.id}`}>
                          {o.nome}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
              {areasEscrita.length > 0 && (
                <button type="button" className="neutro" onClick={() => setNovaFonte('informacao')}>
                  Cadastrar nova fonte
                </button>
              )}
            </div>
          </label>
          {novaFonte && (
            <NovaFonteModal
              perfis={perfis}
              areaInicial={form.area_id}
              dadosOpcoes={dadosTodos}
              deDado={novaFonte === 'dado'}
              aoFechar={() => setNovaFonte(null)}
              aoCriar={(f, dados) => {
                addFonte(f, dados);
                if (novaFonte === 'dado') setOrigemSugerida(`${f.tipo}:${f.id}`);
                else setForm({ ...form, origem: `${f.tipo}:${f.id}` });
                setNovaFonte(null);
                setAviso({ tipo: 'ok', texto: `Fonte "${f.nome}" adicionada. Ela será gravada ao salvar a informação.` });
              }}
            />
          )}
          <div className="acoes rodape-modal">
            <button type="submit">{form.id ? 'Salvar' : 'Cadastrar'}</button>
            <button type="button" className="neutro" onClick={cancelar}>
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
              Categoria da informação
              <select value={filtro.categoria} onChange={(e) => setFiltro({ ...filtro, categoria: e.target.value })}>
                <option value="">Todas</option>
                {opcoes('categoria_informacao').map((o) => (
                  <option key={o.codigo} value={o.codigo}>
                    {o.rotulo}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Classificação da informação
              <select value={filtro.classificacao} onChange={(e) => setFiltro({ ...filtro, classificacao: e.target.value })}>
                <option value="">Todas</option>
                {opcoes('classificacao_informacao').map((o) => (
                  <option key={o.codigo} value={o.codigo}>
                    {o.rotulo}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="neutro" onClick={limpar}>
              Limpar filtros
            </button>
          </div>
          {areasEscrita.length > 0 && (
            <div className="acoes-pagina abaixo-filtros">
              <button type="button" onClick={novo}>
                <Icone nome="mais" tamanho={18} /> Nova informação
              </button>
            </div>
          )}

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
                      className="com-balao"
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
  ['fluxo', 'Histórico e auditoria'],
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
  const editavel = podeEscrever(perfis, item.area_id) && Boolean(item.ativo);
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
    ['Áreas consumidoras', item.consumidores_nomes ?? '—'],
  ];

  return (
    <>
      <a className="voltar" href="#/informacoes">
        ‹ Voltar para informações
      </a>
      <div className="cabecalho-detalhe">
        <h2>{item.nome}</h2>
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

/** Dados que compõem o indicador (#15, RF-IND-002). */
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
        {itens.length === 0 && <li>Nenhum dado relacionado.</li>}
        {itens.map((d) => (
          <li key={d.id}>
            <span>
              <strong>{d.nome}</strong> — {d.area_nome ?? '—'}, criticidade {rotulo('criticidade', d.criticidade)}, LGPD {rotulo('lgpd', d.lgpd)}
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
