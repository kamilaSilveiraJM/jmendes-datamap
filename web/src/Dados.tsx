import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { type Area, type ItemLista, type Perfil, podeEscrever } from './Indicadores';
import { useParametroRota } from './navegacao';
import { PainelResponsaveis, ResponsaveisAtivo } from './Responsaveis';
import { VinculosDadoSistema } from './VinculosDadoSistema';
import { VinculosSimples } from './VinculosSimples';
import { FluxoAtivo } from './Workflow';
import { BlocoLista, Paginacao, usePaginacao } from './Lista';

/** Campo → lista controlada (mesma tabela de api/src/dados.ts). */
const CLASSIFICACAO = [['lgpd', 'lgpd', 'LGPD']] as const;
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
  fonte_dashboards: string | null;
} & Record<
  Campo,
  string | null
>;

const MENSAGEM: Record<string, string> = {
  nome_obrigatorio: 'Informe o nome.',
  area_id_obrigatorio: 'Escolha a área.',
  area_invalida: 'Escolha uma área ativa.',
  nome_duplicado_na_area: 'Já existe um dado com esse nome nessa área.',
  acesso_negado: 'Você não tem permissão para alterar dados dessa área.',
  pessoa_inelegivel: 'Escolha um responsável ativo da lista.',
  dado_em_fluxo: 'Dado em aprovação ou publicado: abra nova revisão para mudar responsáveis ou origem.',
  vinculo_ja_existe: 'Essa origem já está registrada.',
};
const mensagem = (e: unknown) =>
  e instanceof ErroApi ? (MENSAGEM[e.codigo] ?? (e.codigo.endsWith('_invalido') ? 'Valor fora da lista.' : `Erro ao salvar (${e.codigo}).`)) : 'Não foi possível falar com a API.';

/** Origem do dado: sistemas (papel Origem), planilhas e dashboards ligados a ele. */
const fontesDoDado = (d: Dado) => [
  ...(d.fonte_sistemas?.split('; ') ?? []).map((nome) => ({ tipo: 'Sistema', nome })),
  ...(d.fonte_planilhas?.split('; ') ?? []).map((nome) => ({ tipo: 'Planilha', nome })),
  ...(d.fonte_dashboards?.split('; ') ?? []).map((nome) => ({ tipo: 'Dashboard', nome })),
];

const PENDENCIA: Record<string, string> = { dono: 'Dono', curador: 'Curador', lgpd: 'classificação LGPD', tecnico: 'Responsável técnico', fonte: 'ao menos uma fonte (sistema, planilha ou dashboard)' };

const VAZIO = {
  nome: '',
  area_id: '',
  descricao: '',
  possui_formula: '' as '' | 'sim' | 'nao',
  formula_calculo: '',
  dono_id: '',
  curador_id: '',
  origem: '', // Origem do dado (uma só), no formato SISTEMA:id, PLANILHA:id ou RELATORIO:id
  ...(Object.fromEntries(CLASSIFICACAO.map(([k]) => [k, ''])) as Record<Campo, string>),
  ativo: true,
};
type Form = typeof VAZIO & { id?: string };
type Pessoa = { id: string; nome: string; cargo: string | null };
type Fonte = { id: string; nome: string; ativo: number };
/** Rota do vínculo de cada tipo de origem, a partir do dado. */
const ROTA_ORIGEM: Record<string, string> = { SISTEMA: 'sistemas', PLANILHA: 'planilhas', RELATORIO: 'dashboards' };

/** Responsáveis e origem já gravados, para saber o que trocar ao salvar. */
type Vinculos = { dono_id: string; curador_id: string; origem: string };
const SEM_VINCULOS: Vinculos = { dono_id: '', curador_id: '', origem: '' };

const FILTRO_VAZIO = { q: '', area_id: '', lgpd: '' };

export function Dados({ perfis }: { perfis: Perfil[] }) {
  const [lista, setLista] = useState<Dado[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [itens, setItens] = useState<ItemLista[]>([]);
  const [filtro, setFiltro] = useState(FILTRO_VAZIO);
  const indicadorFiltro = useParametroRota('indicador_id'); // vindo da tela de Indicadores (RF-DAD-002)
  const detalheId = useParametroRota('id'); // #/dados?id=… abre a tela de detalhes do dado
  const secaoPedida = useParametroRota('secao');
  const secao = SECOES.find(([k]) => k === secaoPedida)?.[0] ?? 'geral';
  const [detalheDe, setDetalheDe] = useState<Dado | null>(null);
  const [detalheErro, setDetalheErro] = useState(false);
  const sistemaFiltro = useParametroRota('sistema_id'); // vindo da tela de Sistemas (RF-SIS-002)
  const [form, setForm] = useState<Form | null>(null);
  const [donos, setDonos] = useState<Pessoa[]>([]);
  const [curadores, setCuradores] = useState<Pessoa[]>([]);
  const [sistemas, setSistemas] = useState<Fonte[]>([]);
  const [planilhas, setPlanilhas] = useState<Fonte[]>([]);
  const [dashboards, setDashboards] = useState<Fonte[]>([]);
  const [vinculosAtuais, setVinculosAtuais] = useState<Vinculos>(SEM_VINCULOS);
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
    for (const k of ['area_id', 'lgpd'] as const) if (filtro[k]) q.set(k, filtro[k]);
    if (indicadorFiltro) q.set('indicador_id', indicadorFiltro);
    if (sistemaFiltro) q.set('sistema_id', sistemaFiltro);
    try {
      setLista(await apiAutenticada<Dado[]>(`/api/v1/dados?${q}`));
      if (detalheId) setDetalheDe(await apiAutenticada<Dado>(`/api/v1/dados/${encodeURIComponent(detalheId)}`));
    } catch (e) {
      if (detalheId) setDetalheErro(true);
      setAviso({ tipo: 'erro', texto: mensagem(e) });
    }
  }, [filtro, indicadorFiltro, sistemaFiltro, detalheId]);

  // Trocar de dado (ou voltar à lista) fecha os painéis abertos do dado anterior.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reinicia ao trocar de dado (detalheId)
  useEffect(() => {
    setDetalheDe(null);
    setDetalheErro(false);
  }, [detalheId]);

  useEffect(() => {
    Promise.all([
      apiAutenticada<Area[]>('/api/v1/areas'),
      apiAutenticada<ItemLista[]>('/api/v1/listas'),
      apiAutenticada<Fonte[]>('/api/v1/sistemas'),
      apiAutenticada<Fonte[]>('/api/v1/planilhas'),
      apiAutenticada<Fonte[]>('/api/v1/dashboards'),
    ])
      .then(([a, l, s, p, db]) => {
        setAreas(a);
        setItens(l);
        setSistemas(s.filter((x) => x.ativo !== 0));
        setPlanilhas(p.filter((x) => x.ativo !== 0));
        setDashboards(db.filter((x) => x.ativo !== 0));
      })
      .catch((e) => setAviso({ tipo: 'erro', texto: mensagem(e) }));
  }, []);
  useEffect(() => {
    const t = setTimeout(carregar, 250); // espera a digitação da busca
    return () => clearTimeout(t);
  }, [carregar]);

  // Dono e Curador: responsáveis ativos da lista de Cadastros auxiliares > Responsáveis (sem exigir perfil).
  useEffect(() => {
    const q = (papel: string) => apiAutenticada<Pessoa[]>(`/api/v1/responsaveis/candidatos?tipo_ativo=DADO&papel=${papel}`);
    Promise.all([q('DONO'), q('CURADOR')])
      .then(([d, c]) => {
        setDonos(d);
        setCuradores(c);
      })
      .catch((e) => setAviso({ tipo: 'erro', texto: mensagem(e) }));
  }, []);

  const lerVinculos = async (id: string): Promise<Vinculos> => {
    const b = `/api/v1/dados/${encodeURIComponent(id)}`;
    const [resp, sis, pla, das] = await Promise.all([
      apiAutenticada<{ pessoa_id: string | null; papel: string }[]>(`/api/v1/responsaveis?tipo_ativo=DADO&ativo_id=${encodeURIComponent(id)}`),
      apiAutenticada<{ sistema_id: string; papel: string }[]>(`${b}/sistemas`),
      apiAutenticada<{ id: string }[]>(`${b}/planilhas`),
      apiAutenticada<{ id: string }[]>(`${b}/dashboards`),
    ]);
    const sistema = sis.find((x) => x.papel === 'ORIGEM');
    return {
      dono_id: resp.find((r) => r.papel === 'DONO' && r.pessoa_id)?.pessoa_id ?? '',
      curador_id: resp.find((r) => r.papel === 'CURADOR' && r.pessoa_id)?.pessoa_id ?? '',
      origem: sistema ? `SISTEMA:${sistema.sistema_id}` : pla[0] ? `PLANILHA:${pla[0].id}` : das[0] ? `RELATORIO:${das[0].id}` : '',
    };
  };

  /** Deixa Dono, Curador e origem gravados como no formulário, trocando só o que mudou. */
  const gravarVinculos = async (id: string, novos: Vinculos, antes: Vinculos) => {
    const b = `/api/v1/dados/${encodeURIComponent(id)}`;
    const resp = { tipo_ativo: 'DADO', ativo_id: id };
    if (novos.dono_id !== antes.dono_id) await apiAutenticada('/api/v1/responsaveis', { metodo: 'POST', corpo: { ...resp, pessoa_id: novos.dono_id, papel: 'DONO', substituir: true } });
    if (novos.curador_id !== antes.curador_id) {
      if (antes.curador_id) await apiAutenticada('/api/v1/responsaveis', { metodo: 'DELETE', corpo: { ...resp, pessoa_id: antes.curador_id, papel: 'CURADOR' } });
      await apiAutenticada('/api/v1/responsaveis', { metodo: 'POST', corpo: { ...resp, pessoa_id: novos.curador_id, papel: 'CURADOR' } });
    }
    if (novos.origem === antes.origem) return;
    if (antes.origem) {
      const [t, oid] = antes.origem.split(':');
      await apiAutenticada(`${b}/${ROTA_ORIGEM[t]}/${encodeURIComponent(oid)}${t === 'SISTEMA' ? '/ORIGEM' : ''}`, { metodo: 'DELETE' });
    }
    const [t, oid] = novos.origem.split(':');
    await apiAutenticada(`${b}/${ROTA_ORIGEM[t]}`, {
      metodo: 'POST',
      corpo: t === 'SISTEMA' ? { sistema_id: oid, papel: 'ORIGEM', fonte_oficial: false } : t === 'RELATORIO' ? { relatorio_id: oid } : { planilha_id: oid },
    });
  };

  const editar = async (d: Dado) => {
    let v = SEM_VINCULOS;
    try {
      v = await lerVinculos(d.id);
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagem(e) });
      return;
    }
    setVinculosAtuais(v);
    setForm({
      id: d.id,
      nome: d.nome,
      area_id: d.area_id,
      descricao: d.descricao ?? '',
      possui_formula: d.possui_formula === null ? '' : d.possui_formula ? 'sim' : 'nao',
      formula_calculo: d.formula_calculo ?? '',
      dono_id: v.dono_id,
      curador_id: v.curador_id,
      origem: v.origem,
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
    const { id, dono_id, curador_id, origem, ...corpo } = form;
    try {
      const salvo = await apiAutenticada<{ id: string }>(id ? `/api/v1/dados/${id}` : '/api/v1/dados', { metodo: id ? 'PUT' : 'POST', corpo });
      try {
        await gravarVinculos(salvo.id, { dono_id, curador_id, origem }, vinculosAtuais);
      } catch (erro) {
        // O dado já foi gravado: o formulário passa a editá-lo, para não duplicar no novo envio.
        setForm({ ...form, id: salvo.id });
        setVinculosAtuais(await lerVinculos(salvo.id).catch(() => vinculosAtuais));
        await carregar();
        return setAviso({ tipo: 'erro', texto: `Dado salvo, mas responsáveis ou origem não: ${mensagem(erro)}` });
      }
      setAviso({ tipo: 'ok', texto: id ? 'Alteração salva.' : 'Dado cadastrado.' });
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
  const filtroLista = (k: 'lgpd', titulo: string) => (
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
          <p className="ajuda">Todos os campos são obrigatórios. Registre só metadados: nunca o conteúdo do dado.</p>
          <label>
            Nome
            <input required maxLength={150} {...campo('nome')} />
          </label>
          <label className="largo">
            Descrição
            <textarea required maxLength={2000} rows={3} {...campo('descricao')} />
          </label>
          <label>
            O dado possui alguma fórmula ou cálculo?
            <select required {...campo('possui_formula')}>
              <option value="">Não informado</option>
              <option value="sim">Sim</option>
              <option value="nao">Não</option>
            </select>
          </label>
          {form.possui_formula === 'sim' && (
            <label className="largo">
              Descreva a fórmula, cálculo ou ajuste realizado
              <textarea required maxLength={2000} rows={3} {...campo('formula_calculo')} />
            </label>
          )}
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
              <select required {...campo(k)}>
                <option value="">Não informado</option>
                {opcoes(l).map((o) => (
                  <option key={o.codigo} value={o.codigo}>
                    {o.rotulo}
                  </option>
                ))}
              </select>
            </label>
          ))}
          {(
            [
              ['dono_id', 'Dono do dado', donos],
              ['curador_id', 'Curador do dado', curadores],
            ] as const
          ).map(([k, titulo, pessoas]) => (
            <div key={k} className="par-responsavel largo">
              <label>
                {titulo}
                <select required {...campo(k)}>
                  <option value="">Escolha</option>
                  {pessoas.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nome}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Cargo
                <input readOnly tabIndex={-1} value={pessoas.find((p) => p.id === form[k])?.cargo ?? ''} placeholder="Preenchido ao escolher a pessoa" />
              </label>
            </div>
          ))}
          <label>
            Origem do dado
            <select required {...campo('origem')}>
              <option value="">Escolha</option>
              <optgroup label="Sistema">
                {sistemas.map((x) => (
                  <option key={x.id} value={`SISTEMA:${x.id}`}>
                    {x.nome}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Planilha">
                {planilhas.map((x) => (
                  <option key={x.id} value={`PLANILHA:${x.id}`}>
                    {x.nome}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Dashboard">
                {dashboards.map((x) => (
                  <option key={x.id} value={`RELATORIO:${x.id}`}>
                    {x.nome}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
          {form.id && <ResponsaveisAtivo tipo="DADO" id={form.id} editavel aoMudar={() => form.id && atualizarPendencias(form.id)} />}
          <div className="acoes">
            <button type="submit">{form.id ? 'Salvar' : 'Cadastrar'}</button>
            <button type="button" className="neutro" onClick={() => setForm(null)}>
              Cancelar
            </button>
          </div>
        </form>
      ) : detalheId ? null : (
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
          {filtroLista('lgpd', 'LGPD')}
          <button type="button" className="neutro" onClick={() => setFiltro(FILTRO_VAZIO)}>
            Limpar filtros
          </button>
          {areasEscrita.length > 0 && (
            <div className="acoes alinhar-fim">
              <button type="button" onClick={() => {
                  setVinculosAtuais(SEM_VINCULOS);
                  setForm({ ...VAZIO, area_id: filtro.area_id && podeEscrever(perfis, filtro.area_id) ? filtro.area_id : '' });
                }}
              >
                Novo dado
              </button>
            </div>
          )}
        </div>
      )}

      {!form && !detalheId && (
      <BlocoLista icone="banco" titulo="Dados cadastrados" total={lista.length} singular="dado encontrado" plural="dados encontrados">
      <div className="tabela">
        <table>
          <thead>
            <tr>
              <th>Nome</th>
              <th>Área</th>
              <th>Fonte</th>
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
              <tr key={d.id} title={d.descricao ?? undefined}>
                <td>{d.nome}</td>
                <td>{d.area_nome ?? '—'}</td>
                <td>
                  {fontesDoDado(d).map((f) => (
                    <div key={`${f.tipo}:${f.nome}`}>
                      {f.tipo}: {f.nome}
                    </div>
                  ))}
                  {fontesDoDado(d).length === 0 && '—'}
                </td>
                <td className="acoes">
                  <a className="botao-detalhes" href={`#/dados?id=${encodeURIComponent(d.id)}`}>
                    Ver mais detalhes ›
                  </a>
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
      )}
      {detalheId && !form && detalheErro && (
        <p className="aviso erro" role="alert">
          Dado não encontrado. <a href="#/dados">Voltar para dados</a>
        </p>
      )}
      {detalheId && !form && !detalheErro && !detalheDe && <p>Carregando…</p>}
      {detalheId && !form && detalheDe && (
        <>
          <a className="voltar" href="#/dados">
            ‹ Voltar para dados
          </a>
          <div className="cabecalho-detalhe">
            <h2>{detalheDe.nome}</h2>
            <div className="acoes-pagina">
              {detalheDe.ativo ? (
                <a className="botao neutro" href={`#/mapa?tipo=DADO&id=${encodeURIComponent(detalheDe.id)}`}>
                  Abrir mapa
                </a>
              ) : null}
              {podeEscrever(perfis, detalheDe.area_id) && (
                <button type="button" className="neutro" onClick={() => editar(detalheDe)}>
                  Editar dado
                </button>
              )}
            </div>
          </div>
          <div className="abas-pagina" role="tablist" aria-label="Seções do dado">
            {SECOES.map(([k, t]) => (
              <a key={k} role="tab" aria-selected={k === secao} href={`#/dados?id=${encodeURIComponent(detalheDe.id)}&secao=${k}`}>
                {t}
              </a>
            ))}
          </div>
          {secao === 'geral' && (
            <FichaDado
              titulo="Detalhes do dado"
              campos={[
                ['Nome do dado', detalheDe.nome],
                ['Descrição do dado', detalheDe.descricao],
                ['Área responsável', detalheDe.area_nome],
                ['LGPD', rotulo('lgpd', detalheDe.lgpd), dica('lgpd', detalheDe.lgpd)],
              ]}
            />
          )}
          {secao === 'responsaveis' && (
            <section className="bloco">
              <h3 className="bloco-titulo">Responsáveis pelo dado</h3>
              <div className="tabela">
                <table>
                  <thead>
                    <tr>
                      <th>Responsável</th>
                      <th>Nome</th>
                      <th>Cargo</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>
                        <strong>Dono do dado</strong>
                      </td>
                      <td>{detalheDe.dono_nome || '—'}</td>
                      <td>{detalheDe.dono_cargo || '—'}</td>
                    </tr>
                    <tr>
                      <td>
                        <strong>Curador do dado</strong>
                      </td>
                      <td>{detalheDe.curador_nome || '—'}</td>
                      <td>{detalheDe.curador_cargo || '—'}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>
          )}
          {secao === 'origem' && (
            <>
              <section className="bloco">
                <h3 className="bloco-titulo">Origem do dado</h3>
                <div className="tabela">
                  <table>
                    <thead>
                      <tr>
                        <th>Origem - Tipo</th>
                        <th>Origem - Nome</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fontesDoDado(detalheDe).length === 0 && (
                        <tr>
                          <td>—</td>
                          <td>—</td>
                        </tr>
                      )}
                      {fontesDoDado(detalheDe).map((f) => (
                        <tr key={`${f.tipo}-${f.nome}`}>
                          <td>{f.tipo}</td>
                          <td>{f.nome}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
              <FichaDado
                titulo="Fórmula ou cálculo"
                campos={[
                  ['O dado possui alguma fórmula ou cálculo?', detalheDe.possui_formula === null ? null : detalheDe.possui_formula ? 'Sim' : 'Não'],
                  ['Descreva a fórmula, cálculo ou ajuste realizado', detalheDe.formula_calculo],
                ]}
              />
            </>
          )}
          {secao === 'fluxo' && <FluxoAtivo key={detalheDe.id} tipo="DADO" id={detalheDe.id} nome={detalheDe.nome} status={detalheDe.status} aoMudar={carregar} />}
        </>
      )}
    </>
  );
}

/** Seções da tela de detalhes do dado. */
const SECOES = [
  ['geral', 'Dados gerais'],
  ['responsaveis', 'Responsáveis'],
  ['origem', 'Origem'],
  ['fluxo', 'Histórico e auditoria'],
] as const;

function FichaDado({ titulo, campos }: { titulo: string; campos: (string | number | null | undefined)[][] }) {
  return (
    <section className="bloco">
      <h3 className="bloco-titulo">{titulo}</h3>
      <dl className="ficha">
        {campos.map(([nome, valor, descricao]) => (
          <div key={nome}>
            <dt>{nome}</dt>
            <dd title={descricao ? String(descricao) : undefined} className={descricao ? 'com-dica' : undefined}>
              {valor || '—'}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
