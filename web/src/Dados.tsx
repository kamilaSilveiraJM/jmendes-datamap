import { type FormEvent, Fragment, useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { type Area, EDITAVEL, type ItemLista, type Perfil, STATUS, podeEscrever } from './Indicadores';
import { useParametroRota } from './navegacao';
import { PainelResponsaveis, ResponsaveisAtivo } from './Responsaveis';
import { VinculosDadoSistema } from './VinculosDadoSistema';
import { VinculosSimples } from './VinculosSimples';
import { SeloStatus } from './Status';
import { FluxoAtivo } from './Workflow';
import { BlocoLista, Paginacao, usePaginacao } from './Lista';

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

type Dado = {
  id: string;
  nome: string;
  descricao: string | null;
  area_id: string;
  area_nome: string | null;
  status: string;
  ativo: number;
  possui_formula: number | null;
  formula_calculo: string | null;
  dono_nome: string | null;
  dono_cargo: string | null;
  curador_nome: string | null;
  curador_cargo: string | null;
  fonte_sistemas: string | null;
  fonte_planilhas: string | null;
} & Record<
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

/** Origem do dado: sistemas (papel Origem) e planilhas ligados a ele. */
const fontesDoDado = (d: Dado) => [
  ...(d.fonte_sistemas?.split('; ') ?? []).map((nome) => ({ tipo: 'Sistema', nome })),
  ...(d.fonte_planilhas?.split('; ') ?? []).map((nome) => ({ tipo: 'Planilha', nome })),
];

const PENDENCIA: Record<string, string> = { dono: 'Dono', curador: 'Curador', criticidade: 'criticidade', lgpd: 'classificação LGPD', tecnico: 'Responsável técnico', fonte: 'ao menos uma fonte (sistema ou planilha)' };

const VAZIO = {
  nome: '',
  area_id: '',
  descricao: '',
  possui_formula: '' as '' | 'sim' | 'nao',
  formula_calculo: '',
  ...(Object.fromEntries(CLASSIFICACAO.map(([k]) => [k, ''])) as Record<Campo, string>),
  ativo: true,
};
type Form = typeof VAZIO & { id?: string };

export function Dados({ perfis }: { perfis: Perfil[] }) {
  const [lista, setLista] = useState<Dado[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [itens, setItens] = useState<ItemLista[]>([]);
  const [filtro, setFiltro] = useState({ q: '', area_id: '', criticidade: '', lgpd: '', todos: false });
  const indicadorFiltro = useParametroRota('indicador_id'); // vindo da tela de Indicadores (RF-DAD-002)
  const [indicadoresDe, setIndicadoresDe] = useState<Dado | null>(null);
  const [detalheDe, setDetalheDe] = useState<Dado | null>(null);
  const [fluxoDe, setFluxoDe] = useState<Dado | null>(null);
  const [sistemasDe, setSistemasDe] = useState<Dado | null>(null);
  const sistemaFiltro = useParametroRota('sistema_id'); // vindo da tela de Sistemas (RF-SIS-002)
  const [responsaveisDe, setResponsaveisDe] = useState<Dado | null>(null);
  const [simples, setSimples] = useState<{ item: Dado; para: 'PLANILHA' | 'RELATORIO' } | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [pendencias, setPendencias] = useState<string[]>([]);
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);

  const areasEscrita = areas.filter((a) => podeEscrever(perfis, a.id));
  const pag = usePaginacao(lista);
  const opcoes = (l: string) => itens.filter((i) => i.lista === l);
  /** Descrição do item da lista, mostrada ao passar o mouse sobre o valor. */
  const dica = (l: string, codigo: string | null) => (codigo ? (itens.find((i) => i.lista === l && i.codigo === codigo)?.descricao ?? '') : '');
  const rotulo = (l: string, codigo: string | null) => (codigo ? (itens.find((i) => i.lista === l && i.codigo === codigo)?.rotulo ?? codigo) : '—');

  const carregar = useCallback(async () => {
    const q = new URLSearchParams();
    if (filtro.q.trim()) q.set('q', filtro.q.trim());
    for (const k of ['area_id', 'criticidade', 'lgpd'] as const) if (filtro[k]) q.set(k, filtro[k]);
    if (filtro.todos) q.set('ativo', 'todos');
    if (indicadorFiltro) q.set('indicador_id', indicadorFiltro);
    if (sistemaFiltro) q.set('sistema_id', sistemaFiltro);
    try {
      setLista(await apiAutenticada<Dado[]>(`/api/v1/dados?${q}`));
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagem(e) });
    }
  }, [filtro, indicadorFiltro, sistemaFiltro]);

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
    setDetalheDe(null);
    setForm({
      id: d.id,
      nome: d.nome,
      area_id: d.area_id,
      descricao: d.descricao ?? '',
      possui_formula: d.possui_formula === null ? '' : d.possui_formula ? 'sim' : 'nao',
      formula_calculo: d.formula_calculo ?? '',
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

      {indicadorFiltro && (
        <p className="aviso ok">
          Mostrando só os dados que compõem a informação escolhida. <a href="#/dados">Mostrar todos</a>
        </p>
      )}

      {sistemaFiltro && (
        <p className="aviso ok">
          Mostrando só os dados ligados ao sistema escolhido. <a href="#/dados">Mostrar todos</a>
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
          <label>
            O dado possui alguma fórmula ou cálculo?
            <select {...campo('possui_formula')}>
              <option value="">Não informado</option>
              <option value="sim">Sim</option>
              <option value="nao">Não</option>
            </select>
          </label>
          {form.possui_formula === 'sim' && (
            <label className="largo">
              Fórmula, cálculo ou ajuste realizado
              <textarea maxLength={2000} rows={3} {...campo('formula_calculo')} />
            </label>
          )}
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
        <div className="barra-filtros">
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
            <div className="acoes alinhar-fim">
              <button type="button" onClick={() => setForm({ ...VAZIO, area_id: filtro.area_id && podeEscrever(perfis, filtro.area_id) ? filtro.area_id : '' })}>
                Novo dado
              </button>
            </div>
          )}
        </div>
      )}

      <BlocoLista icone="banco" titulo="Dados cadastrados" total={lista.length} singular="dado encontrado" plural="dados encontrados">
      <div className="tabela">
        <table>
          <thead>
            <tr>
              <th>Nome</th>
              <th>Área</th>
              <th>Fonte</th>
              <th>Situação</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {lista.length === 0 && (
              <tr>
                <td colSpan={5}>Nenhum dado encontrado.</td>
              </tr>
            )}
            {pag.itens.map((d) => (
              <tr key={d.id} className={d.ativo ? undefined : 'inativo'}>
                <td title={d.descricao ?? undefined}>{d.nome}</td>
                <td>{d.area_nome ?? '—'}</td>
                <td>
                  {fontesDoDado(d).map((f) => (
                    <div key={`${f.tipo}:${f.nome}`}>
                      {f.tipo}: {f.nome}
                    </div>
                  ))}
                  {fontesDoDado(d).length === 0 && '—'}
                </td>
                <td>
                  <SeloStatus status={d.status} inativo={!d.ativo} />
                </td>
                <td className="acoes">
                  <button type="button" className="botao-detalhes" onClick={() => setDetalheDe(d)}>
                    Ver mais detalhes ›
                  </button>
                  {d.ativo ? (
                    <a className="botao-detalhes" href={`#/mapa?tipo=DADO&id=${encodeURIComponent(d.id)}`}>
                      Abrir mapa
                    </a>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Paginacao p={pag} nome="dados" />
      </BlocoLista>
      {detalheDe && (
        <section className="painel gerenciar" aria-label={`Detalhes de ${detalheDe.nome}`}>
          <div className="titulo-painel">
            <h2>Detalhes: {detalheDe.nome}</h2>
            <button type="button" className="neutro" onClick={() => setDetalheDe(null)}>
              Fechar
            </button>
          </div>
          <dl className="lista-detalhe">
            {[
              ['Nome do dado', detalheDe.nome],
              ['Descrição do dado', detalheDe.descricao],
              ['Área responsável', detalheDe.area_nome],
              ['Dono do dado - Nome', detalheDe.dono_nome],
              ['Dono do dado - Cargo', detalheDe.dono_cargo],
              ['Curador do dado - Nome', detalheDe.curador_nome],
              ['Curador do dado - Cargo', detalheDe.curador_cargo],
              ['Origem - Tipo', [...new Set(fontesDoDado(detalheDe).map((f) => f.tipo))].join(', ')],
              ['Origem - Nome', fontesDoDado(detalheDe).map((f) => f.nome).join('; ')],
              ['O dado possui alguma fórmula ou cálculo?', detalheDe.possui_formula === null ? null : detalheDe.possui_formula ? 'Sim' : 'Não'],
              ...(detalheDe.possui_formula ? [['Fórmula, cálculo ou ajuste realizado', detalheDe.formula_calculo]] : []),
              ['Frequência de atualização', rotulo('frequencia', detalheDe.frequencia_atualizacao), dica('frequencia', detalheDe.frequencia_atualizacao)],
              ['LGPD', rotulo('lgpd', detalheDe.lgpd), dica('lgpd', detalheDe.lgpd)],
              ['Recertificação', rotulo('freq_recertificacao', detalheDe.freq_recertificacao), dica('freq_recertificacao', detalheDe.freq_recertificacao)],
            ].map(([nome, valor, descricao]) => (
              <Fragment key={nome}>
                <dt>{nome}</dt>
                <dd title={descricao || undefined} className={descricao ? 'com-dica' : undefined}>
                  {valor || '—'}
                </dd>
              </Fragment>
            ))}
            <dt>Status</dt>
            <dd>
              <SeloStatus status={detalheDe.status} inativo={!detalheDe.ativo} />
            </dd>
          </dl>
          <div className="acoes">
            {podeEscrever(perfis, detalheDe.area_id) && EDITAVEL.includes(detalheDe.status) && (
              <button type="button" onClick={() => editar(detalheDe)}>
                Editar
              </button>
            )}
            <button type="button" className="neutro" onClick={() => setFluxoDe(detalheDe)}>
              Fluxo
            </button>
            <button type="button" className="neutro" onClick={() => setResponsaveisDe(detalheDe)}>
              Responsáveis
            </button>
            <button type="button" className="neutro" onClick={() => setSistemasDe(detalheDe)}>
              Sistemas
            </button>
            <button type="button" className="neutro" onClick={() => setSimples({ item: detalheDe, para: 'PLANILHA' })}>
              Planilhas
            </button>
            <button type="button" className="neutro" onClick={() => setSimples({ item: detalheDe, para: 'RELATORIO' })}>
              Dashboards
            </button>
            <button type="button" className="neutro" onClick={() => setIndicadoresDe(detalheDe)}>
              Informações
            </button>
          </div>
        </section>
      )}
      {simples && (
        <VinculosSimples
          key={`${simples.item.id}-${simples.para}`}
          de="DADO"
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
          tipo="DADO"
          id={responsaveisDe.id}
          nome={responsaveisDe.nome}
          editavel={podeEscrever(perfis, responsaveisDe.area_id) && Boolean(responsaveisDe.ativo)}
          fechar={() => setResponsaveisDe(null)}
        />
      )}
      {fluxoDe && (
        <FluxoAtivo key={fluxoDe.id} tipo="DADO" id={fluxoDe.id} nome={fluxoDe.nome} status={fluxoDe.status} aoMudar={carregar} fechar={() => setFluxoDe(null)} />
      )}
      {sistemasDe && (
        <VinculosDadoSistema
          key={sistemasDe.id}
          lado="DADO"
          id={sistemasDe.id}
          nome={sistemasDe.nome}
          editavel={podeEscrever(perfis, sistemasDe.area_id) && EDITAVEL.includes(sistemasDe.status) && Boolean(sistemasDe.ativo)}
          fechar={() => setSistemasDe(null)}
        />
      )}
      {indicadoresDe && <IndicadoresDoDado key={indicadoresDe.id} dado={indicadoresDe} avisar={setAviso} fechar={() => setIndicadoresDe(null)} />}
    </>
  );
}

type IndicadorUsuario = { id: string; nome: string; area_nome: string | null; status: string; ativo: number };

/** Navegação dado → indicadores que o usam (#18, RF-DAD-002). O vínculo é mantido no indicador (#15). */
function IndicadoresDoDado({ dado, avisar, fechar }: { dado: Dado; avisar: (a: { tipo: 'erro'; texto: string }) => void; fechar: () => void }) {
  const [itens, setItens] = useState<IndicadorUsuario[] | null>(null);
  useEffect(() => {
    apiAutenticada<IndicadorUsuario[]>(`/api/v1/dados/${dado.id}/indicadores`)
      .then(setItens)
      .catch((e) => avisar({ tipo: 'erro', texto: mensagem(e) }));
  }, [dado.id, avisar]);

  return (
    <section className="painel gerenciar" aria-label={`Informações que usam ${dado.nome}`}>
      <div className="titulo-painel">
        <h2>Informações que usam: {dado.nome}</h2>
        {itens && itens.length > 0 && <a href={`#/informacoes?dado_id=${dado.id}`}>Abrir na tela de Informação</a>}
        <button type="button" className="neutro" onClick={fechar}>
          Fechar
        </button>
      </div>
      <ul className="vinculos">
        {itens?.length === 0 && <li>Nenhuma informação usa este dado.</li>}
        {itens?.map((i) => (
          <li key={i.id}>
            <span>
              <strong>{i.nome}</strong> — {i.area_nome ?? '—'}, <SeloStatus status={i.status} inativo={!i.ativo} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
