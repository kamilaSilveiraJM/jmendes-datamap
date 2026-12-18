import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { type Area, EDITAVEL, type ItemLista, type Perfil, STATUS, podeEscrever } from './Indicadores';
import { useParametroRota } from './navegacao';
import { PainelResponsaveis, ResponsaveisAtivo } from './Responsaveis';
import { VinculosDadoSistema } from './VinculosDadoSistema';
import { VinculosSimples } from './VinculosSimples';
import { SeloStatus } from './Status';
import { FluxoAtivo } from './Workflow';

/** Sistemas (#19, RF-SIS-001). Campo → lista controlada (mesma tabela de api/src/sistemas.ts). */
const CLASSIFICACAO = [
  ['categoria', 'categoria_sistema', 'Categoria'],
  ['criticidade', 'criticidade', 'Criticidade'],
  ['ciclo_vida', 'ciclo_vida', 'Ciclo de vida'],
  ['freq_recertificacao', 'freq_recertificacao', 'Recertificação'],
] as const;
type Campo = (typeof CLASSIFICACAO)[number][0];

type Sistema = {
  id: string;
  nome: string;
  fabricante: string | null;
  finalidade: string | null;
  area_id: string;
  area_nome: string | null;
  status: string;
  ativo: number;
} & Record<Campo, string | null>;

const MENSAGEM: Record<string, string> = {
  nome_obrigatorio: 'Informe o nome.',
  area_id_obrigatorio: 'Escolha a área proprietária.',
  area_invalida: 'Escolha uma área ativa.',
  nome_duplicado_na_area: 'Já existe um sistema com esse nome nessa área.',
  sistema_em_fluxo: 'Sistema em aprovação ou publicado não pode ser editado diretamente.',
  acesso_negado: 'Você não tem permissão para alterar sistemas dessa área.',
};
const mensagem = (e: unknown) =>
  e instanceof ErroApi ? (MENSAGEM[e.codigo] ?? (e.codigo.endsWith('_invalido') ? 'Valor fora da lista.' : `Erro ao salvar (${e.codigo}).`)) : 'Não foi possível falar com a API.';

const PENDENCIA: Record<string, string> = { tecnico: 'Responsável Técnico' };

const VAZIO = {
  nome: '',
  area_id: '',
  fabricante: '',
  finalidade: '',
  ...(Object.fromEntries(CLASSIFICACAO.map(([k]) => [k, ''])) as Record<Campo, string>),
  ativo: true,
};
type Form = typeof VAZIO & { id?: string };

export function Sistemas({ perfis }: { perfis: Perfil[] }) {
  const [lista, setLista] = useState<Sistema[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [itens, setItens] = useState<ItemLista[]>([]);
  const [filtro, setFiltro] = useState({ q: '', area_id: '', categoria: '', criticidade: '', ciclo_vida: '', todos: false });
  const dadoFiltro = useParametroRota('dado_id'); // vindo da tela de Dados (RF-SIS-002)
  const [dadosDe, setDadosDe] = useState<Sistema | null>(null);
  const [fluxoDe, setFluxoDe] = useState<Sistema | null>(null);
  const [responsaveisDe, setResponsaveisDe] = useState<Sistema | null>(null);
  const [planilhasDe, setPlanilhasDe] = useState<Sistema | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [pendencias, setPendencias] = useState<string[]>([]);
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);

  const areasEscrita = areas.filter((a) => podeEscrever(perfis, a.id));
  const opcoes = (l: string) => itens.filter((i) => i.lista === l);
  const rotulo = (l: string, codigo: string | null) => (codigo ? (itens.find((i) => i.lista === l && i.codigo === codigo)?.rotulo ?? codigo) : '—');
  const editavel = (s: Sistema) => podeEscrever(perfis, s.area_id) && EDITAVEL.includes(s.status) && Boolean(s.ativo);

  const carregar = useCallback(async () => {
    const q = new URLSearchParams();
    if (filtro.q.trim()) q.set('q', filtro.q.trim());
    for (const k of ['area_id', 'categoria', 'criticidade', 'ciclo_vida'] as const) if (filtro[k]) q.set(k, filtro[k]);
    if (filtro.todos) q.set('ativo', 'todos');
    if (dadoFiltro) q.set('dado_id', dadoFiltro);
    try {
      setLista(await apiAutenticada<Sistema[]>(`/api/v1/sistemas?${q}`));
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagem(e) });
    }
  }, [filtro, dadoFiltro]);

  useEffect(() => {
    Promise.all([apiAutenticada<Area[]>('/api/v1/areas'), apiAutenticada<ItemLista[]>('/api/v1/listas')])
      .then(([a, l]) => {
        setAreas(a);
        setItens(l);
      })
      .catch((e) => setAviso({ tipo: 'erro', texto: mensagem(e) }));
  }, []);
  useEffect(() => {
    const t = setTimeout(carregar, 250); // espera a digitação da busca
    return () => clearTimeout(t);
  }, [carregar]);

  const atualizarPendencias = async (id: string) => {
    try {
      setPendencias((await apiAutenticada<{ pendencias: string[] }>(`/api/v1/sistemas/${id}/pendencias`)).pendencias);
    } catch {
      // pendências são só informativas
    }
  };

  const editar = async (s: Sistema) => {
    setForm({
      id: s.id,
      nome: s.nome,
      area_id: s.area_id,
      fabricante: s.fabricante ?? '',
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
      apiAutenticada<Sistema>(`/api/v1/sistemas/${encodeURIComponent(editarId)}`)
        .then(editar)
        .catch((e) => setAviso({ tipo: 'erro', texto: mensagem(e) }));
  }, [editarId, novo]);

  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const { id, ...corpo } = form;
    try {
      await apiAutenticada(id ? `/api/v1/sistemas/${id}` : '/api/v1/sistemas', { metodo: id ? 'PUT' : 'POST', corpo });
      sessionStorage.setItem('fontes_aviso', id ? 'Alteração salva.' : 'Sistema cadastrado como rascunho.');
      window.location.hash = '#/fontes?aba=sistemas';
      await carregar();
    } catch (erro) {
      setAviso({ tipo: 'erro', texto: mensagem(erro) });
    }
  };

  const campo = (k: Exclude<keyof typeof VAZIO, 'ativo'>) => ({
    value: form ? form[k] : '',
    onChange: (e: { target: { value: string } }) => form && setForm({ ...form, [k]: e.target.value }),
  });
  const filtroLista = (k: 'categoria' | 'criticidade' | 'ciclo_vida', lista: string, titulo: string) => (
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

      {dadoFiltro && (
        <p className="aviso ok">
          Mostrando só os sistemas ligados ao dado escolhido. <a href="#/sistemas">Mostrar todos</a>
        </p>
      )}

      {form ? (
        <form className="formulario painel" onSubmit={salvar}>
          <h2>{form.id ? 'Editar sistema' : 'Novo sistema'}</h2>
          <p className="ajuda">
            Só o nome e a área proprietária são obrigatórios agora. Na submissão serão exigidos Responsável Técnico e Dono. Registre só metadados: não
            informe senhas, endereços de acesso ou dados pessoais.
          </p>
          {form.id && pendencias.length > 0 && <p className="ajuda">Falta para submeter: {pendencias.map((p) => PENDENCIA[p] ?? p).join(', ')}.</p>}
          <label>
            Nome
            <input required maxLength={150} {...campo('nome')} />
          </label>
          <label>
            Área proprietária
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
            Fabricante
            <input maxLength={150} {...campo('fabricante')} />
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
          {form.id && (
            <label className="marcar">
              <input type="checkbox" checked={form.ativo} onChange={(e) => setForm({ ...form, ativo: e.target.checked })} />
              Ativo
            </label>
          )}
          {form.id && <ResponsaveisAtivo tipo="SISTEMA" id={form.id} editavel aoMudar={() => form.id && atualizarPendencias(form.id)} />}
          <div className="acoes">
            <button type="submit">{form.id ? 'Salvar' : 'Cadastrar'}</button>
            <button type="button" className="neutro" onClick={() => { window.location.hash = '#/fontes?aba=sistemas'; }}>
              Cancelar
            </button>
          </div>
        </form>
      ) : (
        <div className="formulario">
          <label>
            Buscar
            <input type="search" placeholder="Nome, fabricante ou finalidade" value={filtro.q} onChange={(e) => setFiltro({ ...filtro, q: e.target.value })} />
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
          {filtroLista('categoria', 'categoria_sistema', 'Categoria')}
          {filtroLista('criticidade', 'criticidade', 'Criticidade')}
          {filtroLista('ciclo_vida', 'ciclo_vida', 'Ciclo de vida')}
          <label className="marcar">
            <input type="checkbox" checked={filtro.todos} onChange={(e) => setFiltro({ ...filtro, todos: e.target.checked })} />
            Incluir inativos
          </label>
          {areasEscrita.length > 0 && (
            <div className="acoes">
              <button type="button" onClick={() => setForm({ ...VAZIO, area_id: filtro.area_id && podeEscrever(perfis, filtro.area_id) ? filtro.area_id : '' })}>
                Novo sistema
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
                <th>Área proprietária</th>
                <th>Categoria</th>
                <th>Criticidade</th>
                <th>Ciclo de vida</th>
                <th>Situação</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lista.length === 0 && (
                <tr>
                  <td colSpan={7}>Nenhum sistema encontrado.</td>
                </tr>
              )}
              {lista.map((s) => (
                <tr key={s.id} className={s.ativo ? undefined : 'inativo'}>
                  <td title={s.finalidade ?? undefined}>
                    {s.nome}
                    {s.fabricante ? ` (${s.fabricante})` : ''}
                  </td>
                  <td>{s.area_nome ?? '—'}</td>
                  <td>{rotulo('categoria_sistema', s.categoria)}</td>
                  <td>{rotulo('criticidade', s.criticidade)}</td>
                  <td>{rotulo('ciclo_vida', s.ciclo_vida)}</td>
                  <td>
                    <SeloStatus status={s.status} inativo={!s.ativo} />
                  </td>
                  <td className="acoes">
                    <button type="button" className="neutro" onClick={() => setFluxoDe(s)}>
                      Fluxo
                    </button>
                    <button type="button" className="neutro" onClick={() => setPlanilhasDe(s)}>
                      Planilhas
                    </button>
                    <button type="button" className="neutro" onClick={() => setResponsaveisDe(s)}>
                      Responsáveis
                    </button>
                    <button type="button" className="neutro" onClick={() => setDadosDe(s)}>
                      Dados
                    </button>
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
      {planilhasDe && (
        <VinculosSimples
          key={planilhasDe.id}
          de="SISTEMA"
          id={planilhasDe.id}
          nome={planilhasDe.nome}
          para="PLANILHA"
          editavel={podeEscrever(perfis, planilhasDe.area_id) && EDITAVEL.includes(planilhasDe.status) && Boolean(planilhasDe.ativo)}
          fechar={() => setPlanilhasDe(null)}
        />
      )}
      {responsaveisDe && (
        <PainelResponsaveis
          key={responsaveisDe.id}
          tipo="SISTEMA"
          id={responsaveisDe.id}
          nome={responsaveisDe.nome}
          editavel={podeEscrever(perfis, responsaveisDe.area_id) && Boolean(responsaveisDe.ativo)}
          fechar={() => setResponsaveisDe(null)}
        />
      )}
      {fluxoDe && (
        <FluxoAtivo key={fluxoDe.id} tipo="SISTEMA" id={fluxoDe.id} nome={fluxoDe.nome} status={fluxoDe.status} aoMudar={carregar} fechar={() => setFluxoDe(null)} />
      )}
      {dadosDe && <VinculosDadoSistema key={dadosDe.id} lado="SISTEMA" id={dadosDe.id} nome={dadosDe.nome} editavel={editavel(dadosDe)} fechar={() => setDadosDe(null)} />}
    </>
  );
}
