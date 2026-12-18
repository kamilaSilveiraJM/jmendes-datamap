import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { useParametroRota } from './navegacao';
import { type Area, EDITAVEL, type ItemLista, type Perfil, STATUS, podeEscrever } from './Indicadores';
import { PainelResponsaveis, ResponsaveisAtivo } from './Responsaveis';
import { type Tipo, VinculosSimples } from './VinculosSimples';
import { SeloStatus } from './Status';
import { FluxoAtivo } from './Workflow';

/** Planilhas críticas (#23). Campo → lista controlada (mesma tabela de api/src/planilhas.ts). */
const CLASSIFICACAO = [
  ['criticidade', 'criticidade', 'Criticidade'],
  ['frequencia', 'frequencia', 'Frequência de uso'],
  ['freq_recertificacao', 'freq_recertificacao', 'Recertificação'],
] as const;
type Campo = (typeof CLASSIFICACAO)[number][0];

type Planilha = {
  id: string;
  nome: string;
  localizacao: string | null;
  rotulo: string | null;
  origem_tipo: string | null;
  origem_nome: string | null;
  risco: string | null;
  finalidade: string | null;
  area_id: string;
  area_nome: string | null;
  status: string;
  ativo: number;
} & Record<Campo, string | null>;

const MENSAGEM: Record<string, string> = {
  nome_obrigatorio: 'Informe o nome.',
  area_id_obrigatorio: 'Escolha a área.',
  localizacao_invalida: 'Informe só a referência, em uma linha: um link (https://…) ou um caminho de rede ou de unidade (ex.: G:\\RH\\Controle.xlsx).',
  area_invalida: 'Escolha uma área ativa.',
  nome_duplicado_na_area: 'Já existe uma planilha com esse nome nessa área.',
  planilha_em_fluxo: 'Planilha em aprovação ou publicada não pode ser editada diretamente.',
  acesso_negado: 'Você não tem permissão para alterar planilhas dessa área.',
};
const mensagem = (e: unknown) =>
  e instanceof ErroApi ? (MENSAGEM[e.codigo] ?? (e.codigo.endsWith('_invalido') ? 'Valor fora da lista.' : `Erro ao salvar (${e.codigo}).`)) : 'Não foi possível falar com a API.';

const PENDENCIA: Record<string, string> = { localizacao: 'localização', criticidade: 'criticidade', tecnico: 'Responsável técnico' };

/** Vizinhos da planilha (botões da linha). */
const VIZINHOS: [Tipo, string][] = [
  ['DADO', 'Dados'],
  ['INDICADOR', 'Informações'],
  ['SISTEMA', 'Sistemas'],
];

const VAZIO = {
  nome: '',
  area_id: '',
  localizacao: '',
  rotulo: '',
  origem_tipo: '',
  origem_nome: '',
  risco: '',
  finalidade: '',
  ...(Object.fromEntries(CLASSIFICACAO.map(([k]) => [k, ''])) as Record<Campo, string>),
  ativo: true,
};
type Form = typeof VAZIO & { id?: string };

export function Planilhas({ perfis }: { perfis: Perfil[] }) {
  const [lista, setLista] = useState<Planilha[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [itens, setItens] = useState<ItemLista[]>([]);
  const [filtro, setFiltro] = useState({ q: '', area_id: '', criticidade: '', frequencia: '', todos: false });
  const [vinculo, setVinculo] = useState<{ item: Planilha; para: Tipo } | null>(null);
  const [fluxoDe, setFluxoDe] = useState<Planilha | null>(null);
  const [responsaveisDe, setResponsaveisDe] = useState<Planilha | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [pendencias, setPendencias] = useState<string[]>([]);
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);

  const areasEscrita = areas.filter((a) => podeEscrever(perfis, a.id));
  const opcoes = (l: string) => itens.filter((i) => i.lista === l);
  const rotulo = (l: string, codigo: string | null) => (codigo ? (itens.find((i) => i.lista === l && i.codigo === codigo)?.rotulo ?? codigo) : '—');
  const editavel = (s: Planilha) => podeEscrever(perfis, s.area_id) && EDITAVEL.includes(s.status) && Boolean(s.ativo);

  const carregar = useCallback(async () => {
    const q = new URLSearchParams();
    if (filtro.q.trim()) q.set('q', filtro.q.trim());
    for (const k of ['area_id', 'criticidade', 'frequencia'] as const) if (filtro[k]) q.set(k, filtro[k]);
    if (filtro.todos) q.set('ativo', 'todos');
    try {
      setLista(await apiAutenticada<Planilha[]>(`/api/v1/planilhas?${q}`));
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagem(e) });
    }
  }, [filtro]);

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
      setPendencias((await apiAutenticada<{ pendencias: string[] }>(`/api/v1/planilhas/${id}/pendencias`)).pendencias);
    } catch {
      // pendências são só informativas
    }
  };

  const editar = async (s: Planilha) => {
    setForm({
      id: s.id,
      nome: s.nome,
      area_id: s.area_id,
      localizacao: s.localizacao ?? '',
      rotulo: s.rotulo ?? '',
      origem_tipo: s.origem_tipo ?? '',
      origem_nome: s.origem_nome ?? '',
      risco: s.risco ?? '',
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
      apiAutenticada<Planilha>(`/api/v1/planilhas/${encodeURIComponent(editarId)}`)
        .then(editar)
        .catch((e) => setAviso({ tipo: 'erro', texto: mensagem(e) }));
  }, [editarId, novo]);

  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const { id, ...corpo } = form;
    try {
      await apiAutenticada(id ? `/api/v1/planilhas/${id}` : '/api/v1/planilhas', { metodo: id ? 'PUT' : 'POST', corpo });
      sessionStorage.setItem('fontes_aviso', id ? 'Alteração salva.' : 'Planilha cadastrada como rascunho.');
      window.location.hash = '#/fontes?aba=planilhas';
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
          <h2>{form.id ? 'Editar planilha' : 'Nova planilha'}</h2>
          <p className="ajuda">
            Só o nome e a área são obrigatórios agora. Na submissão serão exigidos localização, criticidade e Dono. Registre só onde a planilha
            está (link ou caminho): nunca copie o conteúdo nem dados pessoais para cá.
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
            Rótulo da planilha
            <input maxLength={150} {...campo('rotulo')} />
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
            Localização (link ou caminho)
            <input maxLength={500} placeholder="https://… ou G:\RH\Controle.xlsx" {...campo('localizacao')} />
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
          <label className="largo">
            Risco (ex.: cálculo manual, sem cópia de segurança)
            <input maxLength={500} {...campo('risco')} />
          </label>
          {form.id && (
            <label className="marcar">
              <input type="checkbox" checked={form.ativo} onChange={(e) => setForm({ ...form, ativo: e.target.checked })} />
              Ativo
            </label>
          )}
          {form.id && <ResponsaveisAtivo tipo="PLANILHA" id={form.id} editavel aoMudar={() => form.id && atualizarPendencias(form.id)} />}
          <div className="acoes">
            <button type="submit">{form.id ? 'Salvar' : 'Cadastrar'}</button>
            <button type="button" className="neutro" onClick={() => { window.location.hash = '#/fontes?aba=planilhas'; }}>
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
          {filtroLista('criticidade', 'criticidade', 'Criticidade')}
          {filtroLista('frequencia', 'frequencia', 'Frequência de uso')}
          <label className="marcar">
            <input type="checkbox" checked={filtro.todos} onChange={(e) => setFiltro({ ...filtro, todos: e.target.checked })} />
            Incluir inativos
          </label>
          {areasEscrita.length > 0 && (
            <div className="acoes">
              <button type="button" onClick={() => setForm({ ...VAZIO, area_id: filtro.area_id && podeEscrever(perfis, filtro.area_id) ? filtro.area_id : '' })}>
                Nova planilha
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
                <th>Localização</th>
                <th>Criticidade</th>
                <th>Frequência</th>
                <th>Situação</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lista.length === 0 && (
                <tr>
                  <td colSpan={7}>Nenhuma planilha encontrada.</td>
                </tr>
              )}
              {lista.map((s) => (
                <tr key={s.id} className={s.ativo ? undefined : 'inativo'}>
                  <td title={s.finalidade ?? undefined}>
                    {s.nome}
                  </td>
                  <td>{s.area_nome ?? '—'}</td>
                  <td className="quebra">
                    {s.localizacao?.startsWith('http') ? (
                      <a href={s.localizacao} target="_blank" rel="noopener noreferrer">
                        Abrir link
                      </a>
                    ) : (
                      (s.localizacao ?? '—')
                    )}
                  </td>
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
          tipo="PLANILHA"
          id={responsaveisDe.id}
          nome={responsaveisDe.nome}
          editavel={podeEscrever(perfis, responsaveisDe.area_id) && Boolean(responsaveisDe.ativo)}
          fechar={() => setResponsaveisDe(null)}
        />
      )}
      {fluxoDe && (
        <FluxoAtivo key={fluxoDe.id} tipo="PLANILHA" id={fluxoDe.id} nome={fluxoDe.nome} status={fluxoDe.status} aoMudar={carregar} fechar={() => setFluxoDe(null)} />
      )}
      {vinculo && (
        <VinculosSimples
          key={`${vinculo.item.id}-${vinculo.para}`}
          de="PLANILHA"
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
