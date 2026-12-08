import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { useParametroRota } from './navegacao';
import { PainelResponsaveis, ResponsaveisAtivo } from './Responsaveis';
import { VinculosSimples } from './VinculosSimples';
import { GRUPO, ROTULO_GRUPO, SeloStatus } from './Status';
import { FluxoAtivo } from './Workflow';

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
  criticidade: string | null;
  frequencia: string | null;
  freq_recertificacao: string | null;
  relatorio_origem_id: string | null;
  relatorio_origem_nome: string | null;
  status: string;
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
  frequencia_invalido: 'Frequência inválida.',
  freq_recertificacao_invalido: 'Frequência de recertificação inválida.',
  relatorio_invalido: 'Escolha um dashboard ativo.',
  indicador_em_fluxo: 'Informação em aprovação ou publicada não pode ser editada diretamente.',
  area_ja_consumidora: 'Essa área já consta como consumidora.',
  tipo_consumo_invalido: 'Tipo de consumo inválido.',
  dado_invalido: 'Escolha um dado ativo.',
  dado_ja_vinculado: 'Esse dado já está relacionado à informação.',
  acesso_negado: 'Você não tem permissão para alterar informações dessa área.',
};
const mensagem = (e: unknown) =>
  e instanceof ErroApi ? (MENSAGEM[e.codigo] ?? `Erro ao salvar (${e.codigo}).`) : 'Não foi possível falar com a API.';

const PENDENCIA: Record<string, string> = { responsavel: 'ao menos um responsável', dados: 'ao menos um dado' };

const VAZIO = { nome: '', area_id: '', descricao: '', objetivo: '', formula: '', criticidade: '', frequencia: '', freq_recertificacao: '', relatorio_origem_id: '', ativo: true };
type Form = typeof VAZIO & { id?: string };

export function Indicadores({ perfis }: { perfis: Perfil[] }) {
  const [lista, setLista] = useState<Indicador[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [itens, setItens] = useState<ItemLista[]>([]);
  const [dashboards, setDashboards] = useState<{ id: string; nome: string }[]>([]);
  const [filtro, setFiltro] = useState({ q: '', area_id: '', consumidor_area_id: '', todos: false });
  const dadoFiltro = useParametroRota('dado_id'); // vindo da tela de Dados (RF-DAD-002)
  const [consumidoresDe, setConsumidoresDe] = useState<Indicador | null>(null);
  const [dadosDe, setDadosDe] = useState<Indicador | null>(null);
  const [fluxoDe, setFluxoDe] = useState<Indicador | null>(null);
  const [responsaveisDe, setResponsaveisDe] = useState<Indicador | null>(null);
  const [simples, setSimples] = useState<{ item: Indicador; para: 'PLANILHA' | 'RELATORIO' } | null>(null);
  const [pendencias, setPendencias] = useState<string[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);

  const areasEscrita = areas.filter((a) => podeEscrever(perfis, a.id));
  const opcoes = (l: string) => itens.filter((i) => i.lista === l);
  const rotulo = (l: string, codigo: string | null) => (codigo ? (itens.find((i) => i.lista === l && i.codigo === codigo)?.rotulo ?? codigo) : '—');

  const carregar = useCallback(async () => {
    const q = new URLSearchParams();
    if (filtro.q.trim()) q.set('q', filtro.q.trim());
    if (filtro.area_id) q.set('area_id', filtro.area_id);
    if (filtro.consumidor_area_id) q.set('consumidor_area_id', filtro.consumidor_area_id);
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
    ])
      .then(([a, l, db]) => {
        setAreas(a);
        setItens(l);
        setDashboards(db);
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
      ) : (
        <div className="formulario">
          <label>
            Buscar
            <input type="search" placeholder="Nome ou descrição" value={filtro.q} onChange={(e) => setFiltro({ ...filtro, q: e.target.value })} />
          </label>
          <label>
            Área
            <select value={filtro.area_id} onChange={(e) => setFiltro({ ...filtro, area_id: e.target.value })}>
              <option value="">Todas</option>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nome}
                </option>
              ))}
            </select>
          </label>
          <label>
            Área consumidora
            <select value={filtro.consumidor_area_id} onChange={(e) => setFiltro({ ...filtro, consumidor_area_id: e.target.value })}>
              <option value="">Todas</option>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nome}
                </option>
              ))}
            </select>
          </label>
          <label className="marcar">
            <input type="checkbox" checked={filtro.todos} onChange={(e) => setFiltro({ ...filtro, todos: e.target.checked })} />
            Incluir inativos
          </label>
          {areasEscrita.length > 0 && (
            <div className="acoes">
              <button type="button" onClick={() => setForm({ ...VAZIO, area_id: filtro.area_id && podeEscrever(perfis, filtro.area_id) ? filtro.area_id : '' })}>
                Nova informação
              </button>
            </div>
          )}
        </div>
      )}

      <div className="tabela">
        <table>
          <thead>
            <tr>
              <th>Nome</th>
              <th>Área</th>
              <th>Criticidade</th>
              <th>Frequência</th>
              <th>Situação</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {lista.length === 0 && (
              <tr>
                <td colSpan={6}>Nenhuma informação encontrada.</td>
              </tr>
            )}
            {lista.map((i) => (
              <tr key={i.id} className={i.ativo ? undefined : 'inativo'}>
                <td title={i.descricao ?? undefined}>{i.nome}</td>
                <td>{i.area_nome ?? '—'}</td>
                <td>{rotulo('criticidade', i.criticidade)}</td>
                <td>{rotulo('frequencia', i.frequencia)}</td>
                <td>
                  <SeloStatus status={i.status} inativo={!i.ativo} />
                </td>
                <td className="acoes">
                  <button type="button" className="neutro" onClick={() => setFluxoDe(i)}>
                    Fluxo
                  </button>
                  <button type="button" className="neutro" onClick={() => setSimples({ item: i, para: 'PLANILHA' })}>
                    Planilhas
                  </button>
                  <button type="button" className="neutro" onClick={() => setSimples({ item: i, para: 'RELATORIO' })}>
                    Dashboards
                  </button>
                  <button type="button" className="neutro" onClick={() => setResponsaveisDe(i)}>
                    Responsáveis
                  </button>
                  <button
                    type="button"
                    className="neutro"
                    onClick={() => {
                      setConsumidoresDe(null);
                      setDadosDe(i);
                    }}
                  >
                    Dados
                  </button>
                  <button
                    type="button"
                    className="neutro"
                    onClick={() => {
                      setDadosDe(null);
                      setConsumidoresDe(i);
                    }}
                  >
                    Consumidores
                  </button>
                  {podeEscrever(perfis, i.area_id) && EDITAVEL.includes(i.status) && (
                    <button type="button" className="neutro" onClick={() => editar(i)}>
                      Editar
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {simples && (
        <VinculosSimples
          key={`${simples.item.id}-${simples.para}`}
          de="INDICADOR"
          id={simples.item.id}
          nome={simples.item.nome}
          para={simples.para}
          editavel={podeEscrever(perfis, simples.item.area_id) && EDITAVEL.includes(simples.item.status) && Boolean(simples.item.ativo)}
          fechar={() => setSimples(null)}
        />
      )}
      {responsaveisDe && (
        <PainelResponsaveis
          key={responsaveisDe.id}
          tipo="INDICADOR"
          id={responsaveisDe.id}
          nome={responsaveisDe.nome}
          editavel={podeEscrever(perfis, responsaveisDe.area_id) && Boolean(responsaveisDe.ativo)}
          fechar={() => setResponsaveisDe(null)}
        />
      )}
      {fluxoDe && (
        <FluxoAtivo key={fluxoDe.id} tipo="INDICADOR" id={fluxoDe.id} nome={fluxoDe.nome} status={fluxoDe.status} aoMudar={carregar} fechar={() => setFluxoDe(null)} />
      )}

      {dadosDe && (
        <DadosDoIndicador
          key={dadosDe.id}
          indicador={dadosDe}
          editavel={podeEscrever(perfis, dadosDe.area_id) && EDITAVEL.includes(dadosDe.status)}
          rotulo={rotulo}
          avisar={setAviso}
          fechar={() => setDadosDe(null)}
        />
      )}

      {consumidoresDe && (
        <Consumidores
          key={consumidoresDe.id}
          indicador={consumidoresDe}
          editavel={podeEscrever(perfis, consumidoresDe.area_id) && EDITAVEL.includes(consumidoresDe.status)}
          areas={areas}
          opcoes={opcoes}
          rotulo={rotulo}
          avisar={setAviso}
          fechar={() => setConsumidoresDe(null)}
        />
      )}
    </>
  );
}

type Consumidor = { area_id: string; area_nome: string; tipo_consumo: string | null; frequencia: string | null };

/** Áreas que consomem o indicador (#16, RF-IND-003); cada área uma vez só (RN-IND-007). */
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
  const [novo, setNovo] = useState({ area_id: '', tipo_consumo: '', frequencia: '' });
  const base = `/api/v1/indicadores/${indicador.id}/consumidores`;

  const carregar = useCallback(async () => setItens(await apiAutenticada<Consumidor[]>(base)), [base]);
  useEffect(() => {
    carregar().catch((e) => avisar({ tipo: 'erro', texto: mensagem(e) }));
  }, [carregar, avisar]);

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
    if (await rodar(() => apiAutenticada(base, { metodo: 'POST', corpo: novo }), 'Área consumidora incluída.'))
      setNovo({ area_id: '', tipo_consumo: '', frequencia: '' });
  };
  const livres = areas.filter((a) => !itens.some((i) => i.area_id === a.id));
  const selecao = (l: string, k: 'tipo_consumo' | 'frequencia', titulo: string) => (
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
    <section className="painel gerenciar" aria-label={`Áreas consumidoras de ${indicador.nome}`}>
      <div className="titulo-painel">
        <h2>Áreas consumidoras: {indicador.nome}</h2>
        <button type="button" className="neutro" onClick={fechar}>
          Fechar
        </button>
      </div>
      <ul className="vinculos">
        {itens.length === 0 && <li>Nenhuma área consumidora registrada.</li>}
        {itens.map((i) => (
          <li key={i.area_id}>
            <span>
              <strong>{i.area_nome}</strong> — {rotulo('tipo_consumo', i.tipo_consumo)}, {rotulo('frequencia', i.frequencia)}
            </span>
            {editavel && (
              <button
                type="button"
                className="neutro"
                aria-label={`Remover ${i.area_nome}`}
                onClick={() => rodar(() => apiAutenticada(`${base}/${i.area_id}`, { metodo: 'DELETE' }), 'Área consumidora removida.')}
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
            Área
            <select required value={novo.area_id} onChange={(e) => setNovo({ ...novo, area_id: e.target.value })}>
              <option value="">Escolha</option>
              {livres.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nome}
                </option>
              ))}
            </select>
          </label>
          {selecao('tipo_consumo', 'tipo_consumo', 'Tipo de consumo')}
          {selecao('frequencia', 'frequencia', 'Frequência de consumo')}
          <div className="acoes">
            <button type="submit">Incluir</button>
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
