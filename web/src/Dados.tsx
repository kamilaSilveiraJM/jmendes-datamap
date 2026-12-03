import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { type Area, EDITAVEL, type ItemLista, type Perfil, STATUS, podeEscrever } from './Indicadores';
import { ResponsaveisAtivo } from './Responsaveis';

/** Campo → lista controlada (mesma tabela de api/src/dados.ts). */
const CLASSIFICACAO = [
  ['criticidade', 'criticidade', 'Criticidade'],
  ['lgpd', 'lgpd', 'LGPD'],
  ['confidencialidade', 'confidencialidade', 'Confidencialidade'],
  ['qualidade_percebida', 'qualidade', 'Qualidade percebida'],
  ['confiabilidade', 'confiabilidade', 'Confiabilidade'],
  ['frequencia_atualizacao', 'frequencia', 'Frequência de atualização'],
  ['freq_recertificacao', 'freq_recertificacao', 'Recertificação'],
] as const;
type Campo = (typeof CLASSIFICACAO)[number][0];

type Dado = { id: string; nome: string; descricao: string | null; area_id: string; area_nome: string | null; status: string; ativo: number } & Record<
  Campo,
  string | null
>;

const MENSAGEM: Record<string, string> = {
  nome_obrigatorio: 'Informe o nome.',
  area_id_obrigatorio: 'Escolha a área.',
  area_invalida: 'Escolha uma área ativa.',
  nome_duplicado_na_area: 'Já existe um dado com esse nome nessa área.',
  dado_em_fluxo: 'Dado em aprovação ou publicado não pode ser editado diretamente.',
  acesso_negado: 'Você não tem permissão para alterar dados dessa área.',
};
const mensagem = (e: unknown) =>
  e instanceof ErroApi ? (MENSAGEM[e.codigo] ?? (e.codigo.endsWith('_invalido') ? 'Valor fora da lista.' : `Erro ao salvar (${e.codigo}).`)) : 'Não foi possível falar com a API.';

const PENDENCIA: Record<string, string> = { dono: 'Dono', curador: 'Curador', criticidade: 'criticidade', lgpd: 'classificação LGPD' };

const VAZIO = {
  nome: '',
  area_id: '',
  descricao: '',
  ...(Object.fromEntries(CLASSIFICACAO.map(([k]) => [k, ''])) as Record<Campo, string>),
  ativo: true,
};
type Form = typeof VAZIO & { id?: string };

export function Dados({ perfis }: { perfis: Perfil[] }) {
  const [lista, setLista] = useState<Dado[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [itens, setItens] = useState<ItemLista[]>([]);
  const [filtro, setFiltro] = useState({ q: '', area_id: '', criticidade: '', lgpd: '', todos: false });
  const [form, setForm] = useState<Form | null>(null);
  const [pendencias, setPendencias] = useState<string[]>([]);
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);

  const areasEscrita = areas.filter((a) => podeEscrever(perfis, a.id));
  const opcoes = (l: string) => itens.filter((i) => i.lista === l);
  const rotulo = (l: string, codigo: string | null) => (codigo ? (itens.find((i) => i.lista === l && i.codigo === codigo)?.rotulo ?? codigo) : '—');

  const carregar = useCallback(async () => {
    const q = new URLSearchParams();
    if (filtro.q.trim()) q.set('q', filtro.q.trim());
    for (const k of ['area_id', 'criticidade', 'lgpd'] as const) if (filtro[k]) q.set(k, filtro[k]);
    if (filtro.todos) q.set('ativo', 'todos');
    try {
      setLista(await apiAutenticada<Dado[]>(`/api/v1/dados?${q}`));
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

  const editar = async (d: Dado) => {
    setForm({
      id: d.id,
      nome: d.nome,
      area_id: d.area_id,
      descricao: d.descricao ?? '',
      ...(Object.fromEntries(CLASSIFICACAO.map(([k]) => [k, d[k] ?? ''])) as Record<Campo, string>),
      ativo: Boolean(d.ativo),
    });
    setPendencias([]);
    await atualizarPendencias(d.id);
  };

  const atualizarPendencias = async (id: string) => {
    try {
      setPendencias((await apiAutenticada<{ pendencias: string[] }>(`/api/v1/dados/${id}/pendencias`)).pendencias);
    } catch {
      // pendências são só informativas
    }
  };

  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const { id, ...corpo } = form;
    try {
      await apiAutenticada(id ? `/api/v1/dados/${id}` : '/api/v1/dados', { metodo: id ? 'PUT' : 'POST', corpo });
      setAviso({ tipo: 'ok', texto: id ? 'Alteração salva.' : 'Dado cadastrado como rascunho.' });
      setForm(null);
      await carregar();
    } catch (erro) {
      setAviso({ tipo: 'erro', texto: mensagem(erro) });
    }
  };

  const campo = (k: Exclude<keyof typeof VAZIO, 'ativo'>) => ({
    value: form ? form[k] : '',
    onChange: (e: { target: { value: string } }) => form && setForm({ ...form, [k]: e.target.value }),
  });
  const filtroLista = (k: 'criticidade' | 'lgpd', titulo: string) => (
    <label>
      {titulo}
      <select value={filtro[k]} onChange={(e) => setFiltro({ ...filtro, [k]: e.target.value })}>
        <option value="">Todas</option>
        {opcoes(k).map((o) => (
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
          <h2>{form.id ? 'Editar dado' : 'Novo dado'}</h2>
          <p className="ajuda">
            Só a área e o nome são obrigatórios agora. Na submissão serão exigidos Dono, Curador, criticidade e LGPD. Registre só metadados: nunca o
            conteúdo do dado.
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
            Descrição
            <textarea maxLength={2000} rows={3} {...campo('descricao')} />
          </label>
          {form.id && (
            <label className="marcar">
              <input type="checkbox" checked={form.ativo} onChange={(e) => setForm({ ...form, ativo: e.target.checked })} />
              Ativo
            </label>
          )}
          {form.id && <ResponsaveisAtivo tipo="DADO" id={form.id} editavel aoMudar={() => form.id && atualizarPendencias(form.id)} />}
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
          {filtroLista('criticidade', 'Criticidade')}
          {filtroLista('lgpd', 'LGPD')}
          <label className="marcar">
            <input type="checkbox" checked={filtro.todos} onChange={(e) => setFiltro({ ...filtro, todos: e.target.checked })} />
            Incluir inativos
          </label>
          {areasEscrita.length > 0 && (
            <div className="acoes">
              <button type="button" onClick={() => setForm({ ...VAZIO, area_id: filtro.area_id && podeEscrever(perfis, filtro.area_id) ? filtro.area_id : '' })}>
                Novo dado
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
              <th>LGPD</th>
              <th>Qualidade</th>
              <th>Situação</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {lista.length === 0 && (
              <tr>
                <td colSpan={7}>Nenhum dado encontrado.</td>
              </tr>
            )}
            {lista.map((d) => (
              <tr key={d.id} className={d.ativo ? undefined : 'inativo'}>
                <td title={d.descricao ?? undefined}>{d.nome}</td>
                <td>{d.area_nome ?? '—'}</td>
                <td>{rotulo('criticidade', d.criticidade)}</td>
                <td>{rotulo('lgpd', d.lgpd)}</td>
                <td>{rotulo('qualidade', d.qualidade_percebida)}</td>
                <td>
                  {STATUS[d.status] ?? d.status}
                  {d.ativo ? '' : ' (inativo)'}
                </td>
                <td className="acoes">
                  {podeEscrever(perfis, d.area_id) && EDITAVEL.includes(d.status) && (
                    <button type="button" className="neutro" onClick={() => editar(d)}>
                      Editar
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
