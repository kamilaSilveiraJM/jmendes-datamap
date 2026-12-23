import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { useParametroRota } from './navegacao';
import { type Area, type ItemLista, type Perfil, podeEscrever } from './Indicadores';
import { PainelResponsaveis, ResponsaveisAtivo } from './Responsaveis';
import { type Tipo, VinculosSimples } from './VinculosSimples';
import { FluxoAtivo } from './Workflow';
import { CampoLocalizacao } from './CampoLocalizacao';
import { MaisLista, type OpcaoMais } from './MaisLista';
import { ErroRasc } from './rascunhos';
import { type JanelaNova, JanelasNovasFonte, useRascunhosFonte } from './RascunhosFonte';

/** Planilhas críticas (#23). Rótulo, Criticidade, Frequência de uso, Risco e Origem — tipo saíram do módulo. */
type Planilha = {
  id: string;
  nome: string;
  localizacao: string | null;
  origem_nome: string | null; // Origem dos dados brutos
  origem_descricao: string | null;
  finalidade: string | null;
  area_id: string;
  area_nome: string | null;
  status: string;
  ativo: number;
};

const MENSAGEM: Record<string, string> = {
  nome_obrigatorio: 'Informe o nome.',
  area_id_obrigatorio: 'Escolha a área.',
  localizacao_invalida: 'Informe só a referência, em uma linha: um link (https://…) ou um caminho de rede ou de unidade (ex.: G:\\RH\\Controle.xlsx).',
  area_invalida: 'Escolha uma área ativa.',
  nome_duplicado_na_area: 'Já existe uma planilha com esse nome nessa área.',
  acesso_negado: 'Você não tem permissão para alterar planilhas dessa área.',
  vinculo_ja_existe: 'Esse vínculo já está registrado.',
  planilha_em_fluxo: 'Planilha em aprovação ou publicada: abra nova revisão para mudar os vínculos.',
};
const mensagem = (e: unknown) =>
  e instanceof ErroApi ? (MENSAGEM[e.codigo] ?? (e.codigo.endsWith('_invalido') ? 'Valor fora da lista.' : `Erro ao salvar (${e.codigo}).`)) : 'Não foi possível falar com a API.';

const PENDENCIA: Record<string, string> = { localizacao: 'localização', tecnico: 'Responsável técnico' };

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
  origem_nome: '',
  origem_descricao: '',
  finalidade: '',
  dados_ids: [] as string[], // Dado vinculado (vários)
  indicadores_ids: [] as string[], // Informação vinculada (várias)
  ativo: true,
};
type Form = typeof VAZIO & { id?: string };
type Vinculos = { dados_ids: string[]; indicadores_ids: string[] };
const SEM_VINCULOS: Vinculos = { dados_ids: [], indicadores_ids: [] };

export function Planilhas({ perfis }: { perfis: Perfil[] }) {
  const [lista, setLista] = useState<Planilha[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [itens, setItens] = useState<ItemLista[]>([]);
  const [filtro, setFiltro] = useState({ q: '', area_id: '' });
  const [vinculo, setVinculo] = useState<{ item: Planilha; para: Tipo } | null>(null);
  const [fluxoDe, setFluxoDe] = useState<Planilha | null>(null);
  const [responsaveisDe, setResponsaveisDe] = useState<Planilha | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [dadosOpcoes, setDadosOpcoes] = useState<OpcaoMais[]>([]);
  const [infosOpcoes, setInfosOpcoes] = useState<OpcaoMais[]>([]);
  const rasc = useRascunhosFonte(); // dados e informações novos, gravados só ao salvar
  const [janela, setJanela] = useState<JanelaNova>(null);
  const semForm = form === null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: descarta os itens novos ao fechar o formulário
  useEffect(() => {
    if (semForm) rasc.limpar();
  }, [semForm]);
  const [vinculosAtuais, setVinculosAtuais] = useState<Vinculos>(SEM_VINCULOS);
  const [pendencias, setPendencias] = useState<string[]>([]);
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);

  const areasEscrita = areas.filter((a) => podeEscrever(perfis, a.id));
  const opcoes = (l: string) => itens.filter((i) => i.lista === l);
  const rotulo = (l: string, codigo: string | null) => (codigo ? (itens.find((i) => i.lista === l && i.codigo === codigo)?.rotulo ?? codigo) : '—');
  const editavel = (s: Planilha) => podeEscrever(perfis, s.area_id) && Boolean(s.ativo);

  const carregar = useCallback(async () => {
    const q = new URLSearchParams();
    if (filtro.q.trim()) q.set('q', filtro.q.trim());
    if (filtro.area_id) q.set('area_id', filtro.area_id);
    try {
      setLista(await apiAutenticada<Planilha[]>(`/api/v1/planilhas?${q}`));
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagem(e) });
    }
  }, [filtro]);

  useEffect(() => {
    apiAutenticada<(OpcaoMais & { ativo: number })[]>('/api/v1/dados')
      .then((l) => setDadosOpcoes(l.filter((x) => x.ativo !== 0)))
      .catch(() => {});
    apiAutenticada<(OpcaoMais & { ativo: number })[]>('/api/v1/indicadores')
      .then((l) => setInfosOpcoes(l.filter((x) => x.ativo !== 0)))
      .catch(() => {});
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

  const lerVinculos = async (id: string): Promise<Vinculos> => {
    const b = `/api/v1/planilhas/${encodeURIComponent(id)}`;
    const [dados, infos] = await Promise.all([apiAutenticada<{ id: string }[]>(`${b}/dados`), apiAutenticada<{ id: string }[]>(`${b}/indicadores`)]);
    return { dados_ids: dados.map((d) => d.id), indicadores_ids: infos.map((i) => i.id) };
  };

  /** Deixa os vínculos gravados iguais aos do formulário: inclui o que entrou e remove o que saiu. */
  const gravarVinculos = async (id: string, novos: Vinculos, antes: Vinculos) => {
    const b = `/api/v1/planilhas/${encodeURIComponent(id)}`;
    for (const d of antes.dados_ids.filter((x) => !novos.dados_ids.includes(x))) await apiAutenticada(`${b}/dados/${encodeURIComponent(d)}`, { metodo: 'DELETE' });
    for (const d of novos.dados_ids.filter((x) => !antes.dados_ids.includes(x))) await apiAutenticada(`${b}/dados`, { metodo: 'POST', corpo: { dado_id: d } });
    for (const i of antes.indicadores_ids.filter((x) => !novos.indicadores_ids.includes(x))) await apiAutenticada(`${b}/indicadores/${encodeURIComponent(i)}`, { metodo: 'DELETE' });
    for (const i of novos.indicadores_ids.filter((x) => !antes.indicadores_ids.includes(x))) await apiAutenticada(`${b}/indicadores`, { metodo: 'POST', corpo: { indicador_id: i } });
  };

  const editar = async (s: Planilha) => {
    let v = SEM_VINCULOS;
    try {
      v = await lerVinculos(s.id);
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagem(e) });
      return;
    }
    setVinculosAtuais(v);
    setForm({
      id: s.id,
      nome: s.nome,
      area_id: s.area_id,
      localizacao: s.localizacao ?? '',
      origem_nome: s.origem_nome ?? '',
      origem_descricao: s.origem_descricao ?? '',
      finalidade: s.finalidade ?? '',
      dados_ids: v.dados_ids,
      indicadores_ids: v.indicadores_ids,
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
    if (novo) {
      setVinculosAtuais(SEM_VINCULOS);
      setForm({ ...VAZIO });
    }
    else if (editarId)
      apiAutenticada<Planilha>(`/api/v1/planilhas/${encodeURIComponent(editarId)}`)
        .then(editar)
        .catch((e) => setAviso({ tipo: 'erro', texto: mensagem(e) }));
  }, [editarId, novo]);

  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const { id, dados_ids, indicadores_ids, ...corpo } = form;
    if (!dados_ids.length) return setAviso({ tipo: 'erro', texto: 'Vincule ao menos um dado.' });
    if (!indicadores_ids.length) return setAviso({ tipo: 'erro', texto: 'Vincule ao menos uma informação.' });
    try {
      const vinc = rasc.possui ? await rasc.gravar(dados_ids, indicadores_ids) : { dados_ids, indicadores_ids };
      const salvo = await apiAutenticada<{ id: string }>(id ? `/api/v1/planilhas/${id}` : '/api/v1/planilhas', { metodo: id ? 'PUT' : 'POST', corpo });
      try {
        await gravarVinculos(salvo.id, vinc, vinculosAtuais);
      } catch (erro) {
        // A planilha já foi gravada: o formulário passa a editá-la, para não duplicar no novo envio.
        setForm({ ...form, id: salvo.id });
        setVinculosAtuais(await lerVinculos(salvo.id).catch(() => vinculosAtuais));
        await carregar();
        return setAviso({ tipo: 'erro', texto: `Planilha salva, mas dados ou informações não: ${mensagem(erro)}` });
      }
      sessionStorage.setItem('fontes_aviso', id ? 'Alteração salva.' : 'Planilha cadastrada.');
      window.location.hash = '#/fontes?aba=planilhas';
      await carregar();
    } catch (erro) {
      setAviso({ tipo: 'erro', texto: erro instanceof ErroRasc ? `${erro.message} Corrija e salve de novo.` : mensagem(erro) });
    }
  };

  const campo = (k: Exclude<keyof typeof VAZIO, 'ativo'>) => ({
    value: form ? form[k] : '',
    onChange: (e: { target: { value: string } }) => form && setForm({ ...form, [k]: e.target.value }),
  });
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
            Todos os campos são obrigatórios. Registre só onde a planilha está (link ou caminho): nunca copie o conteúdo nem dados pessoais para cá.
          </p>
          <label>
            Nome
            <input required maxLength={150} {...campo('nome')} />
          </label>
          <label className="largo">
            Finalidade
            <textarea required maxLength={2000} rows={3} {...campo('finalidade')} />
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
          <CampoLocalizacao value={String(campo('localizacao').value)} onChange={(e) => campo('localizacao').onChange(e)} exemplo="G:\RH\Controle.xlsx" />
          <label className="largo">
            Origem dos dados brutos
            <input required maxLength={150} {...campo('origem_nome')} />
          </label>
          <label className="largo">
            Descrição da origem (opcional)
            <textarea maxLength={500} rows={2} {...campo('origem_descricao')} />
            <span className="ajuda">Informe mais detalhes sobre a origem. Ex.: módulo do sistema, nome do relatório.</span>
          </label>
          <MaisLista titulo="Dado vinculado" vazio="Escolha um dado" opcoes={rasc.opcoesDados(dadosOpcoes)} valor={form.dados_ids} onChange={(v) => setForm({ ...form, dados_ids: v })} aoCadastrar={areasEscrita.length ? () => setJanela('dado') : undefined} />
          <MaisLista titulo="Informação vinculada" vazio="Escolha uma informação" opcoes={rasc.opcoesInfos(infosOpcoes)} valor={form.indicadores_ids} onChange={(v) => setForm({ ...form, indicadores_ids: v })} aoCadastrar={areasEscrita.length ? () => setJanela('info') : undefined} rotuloCadastrar="Cadastrar nova informação" />
          <JanelasNovasFonte
            aberta={janela}
            aoFechar={() => setJanela(null)}
            rasc={rasc}
            perfis={perfis}
            areaInicial={form.area_id}
            dadosOpcoes={dadosOpcoes}
            dadosIds={form.dados_ids}
            aoAdicionarDado={(id) => setForm({ ...form, dados_ids: [...form.dados_ids, id] })}
            aoAdicionarInfo={(id) => setForm({ ...form, indicadores_ids: [...form.indicadores_ids, id] })}
          />
          {form.id && <ResponsaveisAtivo tipo="PLANILHA" id={form.id} editavel aoMudar={() => form.id && atualizarPendencias(form.id)} />}
          <div className="acoes">
            <button type="submit">{form.id ? 'Salvar' : 'Cadastrar'}</button>
            <button type="button" className="neutro" onClick={() => {
                if (rasc.confirmarDescarte()) window.location.hash = '#/fontes?aba=planilhas';
              }}>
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
                <th />
              </tr>
            </thead>
            <tbody>
              {lista.length === 0 && (
                <tr>
                  <td colSpan={4}>Nenhuma planilha encontrada.</td>
                </tr>
              )}
              {lista.map((s) => (
                <tr key={s.id}>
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
                  <td className="acoes">
                    <button type="button" className="neutro" onClick={() => setFluxoDe(s)}>
                      Histórico
                    </button>
                    <button type="button" className="neutro" onClick={() => setResponsaveisDe(s)}>
                      Responsáveis
                    </button>
                    {VIZINHOS.map(([para, rotuloBotao]) => (
                      <button key={para} type="button" className="neutro" onClick={() => setVinculo({ item: s, para })}>
                        {rotuloBotao}
                      </button>
                    ))}
                    {podeEscrever(perfis, s.area_id) && (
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
