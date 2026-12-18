import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { useParametroRota } from './navegacao';
import { type Area, EDITAVEL, type ItemLista, type Perfil, STATUS, podeEscrever } from './Indicadores';
import { PainelResponsaveis, ResponsaveisAtivo } from './Responsaveis';
import { type Tipo, VinculosSimples } from './VinculosSimples';
import { SeloStatus } from './Status';
import { FluxoAtivo } from './Workflow';

/** Catálogo de Dashboards (#22). Sem campo "tipo" (AV-04): a ferramenta é a Plataforma (sistema). */
const CLASSIFICACAO = [
  ['criticidade', 'criticidade', 'Criticidade'],
  ['frequencia', 'frequencia', 'Frequência de uso'],
  ['freq_recertificacao', 'freq_recertificacao', 'Recertificação'],
] as const;
type Campo = (typeof CLASSIFICACAO)[number][0];

type Dashboard = {
  id: string;
  nome: string;
  audiencia: string | null;
  workspace: string | null;
  visoes: string | null;
  item_tipo: string | null;
  item_nome: string | null;
  origem_tipo: string | null;
  origem_nome: string | null;
  sistema_id: string | null;
  sistema_nome: string | null;
  finalidade: string | null;
  area_id: string;
  area_nome: string | null;
  status: string;
  ativo: number;
} & Record<Campo, string | null>;

const MENSAGEM: Record<string, string> = {
  nome_obrigatorio: 'Informe o nome.',
  area_id_obrigatorio: 'Escolha a área.',
  sistema_invalido: 'Escolha uma plataforma ativa.',
  area_invalida: 'Escolha uma área ativa.',
  nome_duplicado_na_area: 'Já existe um dashboard com esse nome nessa área.',
  dashboard_em_fluxo: 'Dashboard em aprovação ou publicada não pode ser editada diretamente.',
  acesso_negado: 'Você não tem permissão para alterar dashboards dessa área.',
};
const mensagem = (e: unknown) =>
  e instanceof ErroApi ? (MENSAGEM[e.codigo] ?? (e.codigo.endsWith('_invalido') ? 'Valor fora da lista.' : `Erro ao salvar (${e.codigo}).`)) : 'Não foi possível falar com a API.';

const PENDENCIA: Record<string, string> = { plataforma: 'plataforma', criticidade: 'criticidade', tecnico: 'Responsável técnico' };

type Sistema = { id: string; nome: string };

/** Vizinhos do dashboard (botões da linha). */
const VIZINHOS: [Tipo, string][] = [
  ['INDICADOR', 'Informações'],
  ['DADO', 'Dados'],
];

const VAZIO = {
  nome: '',
  area_id: '',
  sistema_id: '',
  audiencia: '',
  workspace: '',
  visoes: '',
  item_tipo: '',
  item_nome: '',
  origem_tipo: '',
  origem_nome: '',
  finalidade: '',
  ...(Object.fromEntries(CLASSIFICACAO.map(([k]) => [k, ''])) as Record<Campo, string>),
  ativo: true,
};
type Form = typeof VAZIO & { id?: string };

export function Dashboards({ perfis }: { perfis: Perfil[] }) {
  const [lista, setLista] = useState<Dashboard[]>([]);
  const [sistemas, setSistemas] = useState<Sistema[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [itens, setItens] = useState<ItemLista[]>([]);
  const [filtro, setFiltro] = useState({ q: '', area_id: '', sistema_id: '', criticidade: '', frequencia: '', todos: false });
  const [vinculo, setVinculo] = useState<{ item: Dashboard; para: Tipo } | null>(null);
  const [fluxoDe, setFluxoDe] = useState<Dashboard | null>(null);
  const [responsaveisDe, setResponsaveisDe] = useState<Dashboard | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [pendencias, setPendencias] = useState<string[]>([]);
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);

  const areasEscrita = areas.filter((a) => podeEscrever(perfis, a.id));
  const opcoes = (l: string) => itens.filter((i) => i.lista === l);
  const rotulo = (l: string, codigo: string | null) => (codigo ? (itens.find((i) => i.lista === l && i.codigo === codigo)?.rotulo ?? codigo) : '—');
  const editavel = (s: Dashboard) => podeEscrever(perfis, s.area_id) && EDITAVEL.includes(s.status) && Boolean(s.ativo);

  const carregar = useCallback(async () => {
    const q = new URLSearchParams();
    if (filtro.q.trim()) q.set('q', filtro.q.trim());
    for (const k of ['area_id', 'sistema_id', 'criticidade', 'frequencia'] as const) if (filtro[k]) q.set(k, filtro[k]);
    if (filtro.todos) q.set('ativo', 'todos');
    try {
      setLista(await apiAutenticada<Dashboard[]>(`/api/v1/dashboards?${q}`));
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagem(e) });
    }
  }, [filtro]);

  useEffect(() => {
    Promise.all([apiAutenticada<Area[]>('/api/v1/areas'), apiAutenticada<ItemLista[]>('/api/v1/listas'), apiAutenticada<Sistema[]>('/api/v1/sistemas')])
      .then(([a, l, s]) => {
        setAreas(a);
        setItens(l);
        setSistemas(s);
      })
      .catch((e) => setAviso({ tipo: 'erro', texto: mensagem(e) }));
  }, []);
  useEffect(() => {
    const t = setTimeout(carregar, 250); // espera a digitação da busca
    return () => clearTimeout(t);
  }, [carregar]);

  const atualizarPendencias = async (id: string) => {
    try {
      setPendencias((await apiAutenticada<{ pendencias: string[] }>(`/api/v1/dashboards/${id}/pendencias`)).pendencias);
    } catch {
      // pendências são só informativas
    }
  };

  const editar = async (s: Dashboard) => {
    setForm({
      id: s.id,
      nome: s.nome,
      area_id: s.area_id,
      sistema_id: s.sistema_id ?? '',
      audiencia: s.audiencia ?? '',
      workspace: s.workspace ?? '',
      visoes: s.visoes ?? '',
      item_tipo: s.item_tipo ?? '',
      item_nome: s.item_nome ?? '',
      origem_tipo: s.origem_tipo ?? '',
      origem_nome: s.origem_nome ?? '',
      finalidade: s.finalidade ?? '',
      ...(Object.fromEntries(CLASSIFICACAO.map(([k]) => [k, s[k] ?? ''])) as Record<Campo, string>),
      ativo: Boolean(s.ativo),
    });
    setPendencias([]);
    await atualizarPendencias(s.id);
  };

  // Vindo de Fontes de dados (Etapa 8): ?editar=<id> abre o formulário do item; ?novo=1 abre um cadastro vazio.
  const editarId = useParametroRota('editar');
  const novo = useParametroRota('novo');
  // biome-ignore lint/correctness/useExhaustiveDependencies: abre o formulário uma vez por endereço
  useEffect(() => {
    if (novo) setForm({ ...VAZIO });
    else if (editarId)
      apiAutenticada<Dashboard>(`/api/v1/dashboards/${encodeURIComponent(editarId)}`)
        .then(editar)
        .catch((e) => setAviso({ tipo: 'erro', texto: mensagem(e) }));
  }, [editarId, novo]);

  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const { id, ...corpo } = form;
    try {
      await apiAutenticada(id ? `/api/v1/dashboards/${id}` : '/api/v1/dashboards', { metodo: id ? 'PUT' : 'POST', corpo });
      sessionStorage.setItem('fontes_aviso', id ? 'Alteração salva.' : 'Dashboard cadastrado como rascunho.');
      window.location.hash = '#/fontes?aba=dashboards';
      await carregar();
    } catch (erro) {
      setAviso({ tipo: 'erro', texto: mensagem(erro) });
    }
  };

  const campo = (k: Exclude<keyof typeof VAZIO, 'ativo'>) => ({
    value: form ? form[k] : '',
    onChange: (e: { target: { value: string } }) => form && setForm({ ...form, [k]: e.target.value }),
  });
  const filtroLista = (k: 'criticidade' | 'frequencia', lista: string, titulo: string) => (
    <label>
      {titulo}
      <select value={filtro[k]} onChange={(e) => setFiltro({ ...filtro, [k]: e.target.value })}>
        <option value="">Todas</option>
        {opcoes(lista).map((o) => (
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

      {form ? (
        <form className="formulario painel" onSubmit={salvar}>
          <h2>{form.id ? 'Editar dashboard' : 'Novo dashboard'}</h2>
          <p className="ajuda">
            Só o nome e a área são obrigatórios agora. Na submissão serão exigidos plataforma, criticidade e Dono. Registre só a descrição do
            dashboard: nunca copie dados nem informações pessoais para cá.
          </p>
          {form.id && pendencias.length > 0 && <p className="ajuda">Falta para submeter: {pendencias.map((p) => PENDENCIA[p] ?? p).join(', ')}.</p>}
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
          <label>
            Plataforma
            <select {...campo('sistema_id')}>
              <option value="">Não informada</option>
              {sistemas.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nome}
                </option>
              ))}
            </select>
          </label>
          {CLASSIFICACAO.map(([k, l, titulo]) => (
            <label key={k}>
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
          ))}
          <label className="largo">
            Finalidade
            <textarea maxLength={2000} rows={3} {...campo('finalidade')} />
          </label>
          <label>
            Workspace
            <input maxLength={150} {...campo('workspace')} />
          </label>
          <label>
            Tipo do item
            <input maxLength={100} placeholder="Ex.: aba, visual, relatório" {...campo('item_tipo')} />
          </label>
          <label>
            Nome do item
            <input maxLength={150} {...campo('item_nome')} />
          </label>
          <label>
            Origem — tipo
            <select {...campo('origem_tipo')}>
              <option value="">Não informado</option>
              <option value="SISTEMA">Sistema</option>
              <option value="PLANILHA">Planilha</option>
              <option value="RELATORIO">Dashboard</option>
            </select>
          </label>
          <label>
            Origem — nome
            <input maxLength={150} {...campo('origem_nome')} />
          </label>
          <label className="largo">
            Visões disponíveis no dashboard
            <textarea maxLength={1000} rows={2} {...campo('visoes')} />
          </label>
          <label className="largo">
            Audiência (quem usa, ex.: Diretoria, gestores de RH)
            <input maxLength={500} {...campo('audiencia')} />
          </label>
          {form.id && (
            <label className="marcar">
              <input type="checkbox" checked={form.ativo} onChange={(e) => setForm({ ...form, ativo: e.target.checked })} />
              Ativo
            </label>
          )}
          {form.id && <ResponsaveisAtivo tipo="RELATORIO" id={form.id} editavel aoMudar={() => form.id && atualizarPendencias(form.id)} />}
          <div className="acoes">
            <button type="submit">{form.id ? 'Salvar' : 'Cadastrar'}</button>
            <button type="button" className="neutro" onClick={() => { window.location.hash = '#/fontes?aba=dashboards'; }}>
              Cancelar
            </button>
          </div>
        </form>
      ) : (
        <div className="formulario">
          <label>
            Buscar
            <input type="search" placeholder="Nome ou finalidade" value={filtro.q} onChange={(e) => setFiltro({ ...filtro, q: e.target.value })} />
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
            Plataforma
            <select value={filtro.sistema_id} onChange={(e) => setFiltro({ ...filtro, sistema_id: e.target.value })}>
              <option value="">Todas</option>
              {sistemas.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nome}
                </option>
              ))}
            </select>
          </label>
          {filtroLista('criticidade', 'criticidade', 'Criticidade')}
          {filtroLista('frequencia', 'frequencia', 'Frequência de uso')}
          <label className="marcar">
            <input type="checkbox" checked={filtro.todos} onChange={(e) => setFiltro({ ...filtro, todos: e.target.checked })} />
            Incluir inativos
          </label>
          {areasEscrita.length > 0 && (
            <div className="acoes">
              <button type="button" onClick={() => setForm({ ...VAZIO, area_id: filtro.area_id && podeEscrever(perfis, filtro.area_id) ? filtro.area_id : '' })}>
                Novo dashboard
              </button>
            </div>
          )}
        </div>
      )}

      {!form && (
        <div className="tabela">
          <table>
            <thead>
              <tr>
                <th>Nome</th>
                <th>Área</th>
                <th>Plataforma</th>
                <th>Criticidade</th>
                <th>Frequência</th>
                <th>Situação</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lista.length === 0 && (
                <tr>
                  <td colSpan={7}>Nenhum dashboard encontrado.</td>
                </tr>
              )}
              {lista.map((s) => (
                <tr key={s.id} className={s.ativo ? undefined : 'inativo'}>
                  <td title={s.finalidade ?? undefined}>
                    {s.nome}
                  </td>
                  <td>{s.area_nome ?? '—'}</td>
                  <td>{s.sistema_nome ?? '—'}</td>
                  <td>{rotulo('criticidade', s.criticidade)}</td>
                  <td>{rotulo('frequencia', s.frequencia)}</td>
                  <td>
                    <SeloStatus status={s.status} inativo={!s.ativo} />
                  </td>
                  <td className="acoes">
                    <button type="button" className="neutro" onClick={() => setFluxoDe(s)}>
                      Fluxo
                    </button>
                    <button type="button" className="neutro" onClick={() => setResponsaveisDe(s)}>
                      Responsáveis
                    </button>
                    {VIZINHOS.map(([para, rotuloBotao]) => (
                      <button key={para} type="button" className="neutro" onClick={() => setVinculo({ item: s, para })}>
                        {rotuloBotao}
                      </button>
                    ))}
                    {podeEscrever(perfis, s.area_id) && EDITAVEL.includes(s.status) && (
                      <button type="button" className="neutro" onClick={() => editar(s)}>
                        Editar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {responsaveisDe && (
        <PainelResponsaveis
          key={responsaveisDe.id}
          tipo="RELATORIO"
          id={responsaveisDe.id}
          nome={responsaveisDe.nome}
          editavel={podeEscrever(perfis, responsaveisDe.area_id) && Boolean(responsaveisDe.ativo)}
          fechar={() => setResponsaveisDe(null)}
        />
      )}
      {fluxoDe && (
        <FluxoAtivo key={fluxoDe.id} tipo="RELATORIO" id={fluxoDe.id} nome={fluxoDe.nome} status={fluxoDe.status} aoMudar={carregar} fechar={() => setFluxoDe(null)} />
      )}
      {vinculo && (
        <VinculosSimples
          key={`${vinculo.item.id}-${vinculo.para}`}
          de="RELATORIO"
          id={vinculo.item.id}
          nome={vinculo.item.nome}
          para={vinculo.para}
          editavel={editavel(vinculo.item)}
          fechar={() => setVinculo(null)}
        />
      )}
    </>
  );
}
