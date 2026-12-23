import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ErroApi, apiAutenticada } from './auth';
import { Icone } from './Icone';
import { BlocoLista, Paginacao, usePaginacao } from './Lista';
import type { Area, ItemLista, Perfil } from './Indicadores';

type Oportunidade = {
  id: string;
  titulo: string;
  descricao: string;
  indicador_id: string | null;
  informacao_nome: string | null;
  classificacao_informacao: string | null;
  categoria_informacao: string | null;
  area_id: string | null;
  area_nome: string | null;
  classificacao_iniciativa: string;
  responsavel_id: string;
  responsavel_nome: string;
  responsavel_cargo: string | null;
  registrado_em: string;
};
type Informacao = { id: string; nome: string; area_id: string | null; area_nome: string | null; categoria: string | null };
type Responsavel = { id: string; nome: string; cargo: string | null };

// Mesma regra da API (api/src/oportunidades.ts); a API é quem decide de fato.
const podeEscrever = (perfis: Perfil[], areaId?: string | null) =>
  perfis.some((p) => p.perfil === 'ADMIN' || (p.perfil === 'ENTREVISTADOR' && (areaId == null || p.area_id === null || p.area_id === areaId)));

const MENSAGEM: Record<string, string> = {
  titulo_obrigatorio: 'Informe o título da oportunidade.',
  descricao_obrigatorio: 'Descreva a dor ou o problema.',
  indicador_invalido: 'Escolha uma informação ativa.',
  categoria_obrigatoria: 'Escolha a categoria da informação.',
  categoria_invalido: 'Categoria da informação inválida.',
  area_obrigatoria: 'Escolha a área.',
  area_invalida: 'Escolha uma área ativa.',
  classificacao_iniciativa_obrigatorio: 'Escolha a classificação da iniciativa.',
  classificacao_iniciativa_invalido: 'Classificação da iniciativa inválida.',
  responsavel_id_obrigatorio: 'Escolha o responsável pela identificação.',
  responsavel_invalido: 'Escolha um responsável ativo.',
  acesso_negado: 'Você não tem permissão para registrar oportunidades dessa área.',
};
const mensagem = (e: unknown) => (e instanceof ErroApi ? (MENSAGEM[e.codigo] ?? `Erro ao salvar (${e.codigo}).`) : 'Não foi possível falar com a API.');

const data = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');
const VAZIO = { titulo: '', descricao: '', indicador_id: '', categoria: '', area_id: '', classificacao_iniciativa: '', responsavel_id: '' };
type Form = typeof VAZIO & { id?: string; registrado_em?: string };
const FILTRO_VAZIO = { titulo: '', informacao: '', area_id: '', classificacao_iniciativa: '', responsavel: '', de: '', ate: '' };

function MaisInformacoes({ o, categoria, aoFechar }: { o: Oportunidade; categoria: string; aoFechar: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return createPortal(
    <dialog ref={ref} className="modal-dado" onClose={aoFechar}>
      <h2>{o.titulo}</h2>
      <p>
        <strong>Informação:</strong> {o.informacao_nome ?? '—'}
        <br />
        <strong>Categoria da informação:</strong> {categoria}
      </p>
      <h3>Descrição da dor ou problema</h3>
      <p style={{ whiteSpace: 'pre-wrap' }}>{o.descricao}</p>
      <div className="acoes">
        <button type="button" onClick={() => ref.current?.close()}>
          Fechar
        </button>
      </div>
    </dialog>,
    document.body,
  );
}

export function Oportunidades({ perfis }: { perfis: Perfil[] }) {
  const [lista, setLista] = useState<Oportunidade[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [itens, setItens] = useState<ItemLista[]>([]);
  const [informacoes, setInformacoes] = useState<Informacao[]>([]);
  const [responsaveis, setResponsaveis] = useState<Responsavel[]>([]);
  const [filtro, setFiltro] = useState(FILTRO_VAZIO);
  const [form, setForm] = useState<Form | null>(null);
  const [detalhe, setDetalhe] = useState<Oportunidade | null>(null);
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);

  const opcoes = (l: string) => itens.filter((i) => i.lista === l);
  const rotulo = (l: string, codigo: string | null) => (codigo ? (itens.find((i) => i.lista === l && i.codigo === codigo)?.rotulo ?? codigo) : '—');

  const carregar = useCallback(async () => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(filtro)) if (v.trim()) q.set(k, v.trim());
    try {
      setLista(await apiAutenticada<Oportunidade[]>(`/api/v1/oportunidades?${q}`));
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagem(e) });
    }
  }, [filtro]);

  useEffect(() => {
    Promise.all([
      apiAutenticada<Area[]>('/api/v1/areas'),
      apiAutenticada<ItemLista[]>('/api/v1/listas'),
      apiAutenticada<Informacao[]>('/api/v1/indicadores'),
      apiAutenticada<Responsavel[]>('/api/v1/oportunidades/responsaveis'),
    ])
      .then(([a, l, i, r]) => {
        setAreas(a);
        setItens(l);
        setInformacoes(i);
        setResponsaveis(r);
      })
      .catch((e) => setAviso({ tipo: 'erro', texto: mensagem(e) }));
  }, []);
  useEffect(() => {
    const t = setTimeout(carregar, 250); // espera a digitação dos filtros
    return () => clearTimeout(t);
  }, [carregar]);

  const pag = usePaginacao(lista);
  const podeNova = podeEscrever(perfis);
  // Informação, Área, Classificação e Cargo vêm dos cadastros: aparecem só para leitura.
  const info = informacoes.find((i) => i.id === form?.indicador_id);
  const responsavel = responsaveis.find((r) => r.id === form?.responsavel_id);
  const informacoesEscrita = informacoes.filter((i) => podeEscrever(perfis, i.area_id));

  const abrir = (f: Form) => {
    setAviso(null);
    setForm(f);
  };
  const nova = () => abrir({ ...VAZIO });
  const editar = (o: Oportunidade) =>
    abrir({ id: o.id, titulo: o.titulo, descricao: o.descricao, indicador_id: o.indicador_id ?? '', categoria: o.categoria_informacao ?? '', area_id: o.area_id ?? '', classificacao_iniciativa: o.classificacao_iniciativa, responsavel_id: o.responsavel_id, registrado_em: o.registrado_em });

  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const { id, registrado_em: _, ...corpo } = form;
    try {
      await apiAutenticada(id ? `/api/v1/oportunidades/${id}` : '/api/v1/oportunidades', { metodo: id ? 'PUT' : 'POST', corpo });
      setAviso({ tipo: 'ok', texto: id ? 'Alteração salva.' : 'Oportunidade registrada.' });
      setForm(null);
      await carregar();
    } catch (erro) {
      setAviso({ tipo: 'erro', texto: mensagem(erro) });
    }
  };

  const campo = (k: keyof typeof VAZIO) => ({
    value: form ? form[k] : '',
    onChange: (e: { target: { value: string } }) => form && setForm({ ...form, [k]: e.target.value }),
  });
  const somenteLeitura = (titulo: string, valor: string, ajuda: string) => (
    <label>
      {titulo}
      <input readOnly value={valor} placeholder="—" />
      <span className="ajuda">{ajuda}</span>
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
        <form className="formulario painel" style={{ alignItems: "start" }} onSubmit={salvar}>
          <h2>{form.id ? 'Editar oportunidade' : 'Nova oportunidade'}</h2>
          <p className="ajuda">Todos os campos são obrigatórios.</p>
          <label className="largo">
            Título da oportunidade
            <input required maxLength={150} {...campo('titulo')} />
          </label>
          <label className="largo">
            Descrição da dor ou problema
            <textarea required maxLength={2000} rows={4} {...campo('descricao')} />
          </label>
          <label>
            Nome da informação
            <select {...campo('indicador_id')}>
              <option value="">Sem informação (informar categoria e área)</option>
              {informacoesEscrita.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.nome}
                </option>
              ))}
            </select>
          </label>
          {info?.categoria ? (
            somenteLeitura('Categoria da informação', rotulo('categoria_informacao', info.categoria), 'Vem da informação escolhida.')
          ) : (
            <label>
              Categoria da informação
              <select required {...campo('categoria')}>
                <option value="">Escolha</option>
                {opcoes('categoria_informacao').map((o) => (
                  <option key={o.codigo} value={o.codigo}>
                    {o.rotulo}
                  </option>
                ))}
              </select>
              <span className="ajuda">{info ? 'A informação escolhida não tem categoria: escolha uma.' : 'Sem informação: escolha a categoria.'}</span>
            </label>
          )}
          {info?.area_id ? (
            somenteLeitura('Área', info.area_nome ?? '', 'Herdada da informação escolhida.')
          ) : (
            <label>
              Área
              <select required {...campo('area_id')}>
                <option value="">Escolha</option>
                {areas
                  .filter((a) => podeEscrever(perfis, a.id))
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.nome}
                    </option>
                  ))}
              </select>
              <span className="ajuda">{info ? 'A informação escolhida não tem área: escolha uma.' : 'Sem informação: escolha a área.'}</span>
            </label>
          )}
          <label>
            Classificação da iniciativa
            <select required {...campo('classificacao_iniciativa')}>
              <option value="">Escolha</option>
              {opcoes('classificacao_iniciativa').map((o) => (
                <option key={o.codigo} value={o.codigo}>
                  {o.rotulo}
                </option>
              ))}
            </select>
          </label>
          <label>
            Responsável pela identificação
            <select required {...campo('responsavel_id')}>
              <option value="">Escolha</option>
              {responsaveis.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nome}
                </option>
              ))}
            </select>
          </label>
          {somenteLeitura('Cargo', responsavel?.cargo ?? '', 'Vem do responsável escolhido.')}
          {somenteLeitura('Data de registro', form.registrado_em ? data(form.registrado_em) : data(new Date().toISOString()), 'Automática, na gravação.')}
          <div className="acoes">
            <button type="submit">{form.id ? 'Salvar' : 'Salvar oportunidade'}</button>
            <button type="button" className="neutro" onClick={() => setForm(null)}>
              Cancelar
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="barra-filtros">
            <label>
              Título
              <input type="search" placeholder="Título da oportunidade" value={filtro.titulo} onChange={(e) => setFiltro({ ...filtro, titulo: e.target.value })} />
            </label>
            <label>
              Informação
              <input type="search" placeholder="Nome da informação" value={filtro.informacao} onChange={(e) => setFiltro({ ...filtro, informacao: e.target.value })} />
            </label>
            <label>
              Área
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
              Classificação da iniciativa
              <select value={filtro.classificacao_iniciativa} onChange={(e) => setFiltro({ ...filtro, classificacao_iniciativa: e.target.value })}>
                <option value="">Todas</option>
                {opcoes('classificacao_iniciativa').map((o) => (
                  <option key={o.codigo} value={o.codigo}>
                    {o.rotulo}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Responsável pela identificação
              <input type="search" placeholder="Nome" value={filtro.responsavel} onChange={(e) => setFiltro({ ...filtro, responsavel: e.target.value })} />
            </label>
            <label>
              Registrada a partir de
              <input type="date" value={filtro.de} onChange={(e) => setFiltro({ ...filtro, de: e.target.value })} />
            </label>
            <label>
              Registrada até
              <input type="date" value={filtro.ate} onChange={(e) => setFiltro({ ...filtro, ate: e.target.value })} />
            </label>
            <button type="button" className="neutro" onClick={() => setFiltro(FILTRO_VAZIO)}>
              Limpar filtros
            </button>
          </div>
          {podeNova && (
            <div className="acoes-pagina abaixo-filtros">
              <button type="button" onClick={nova}>
                <Icone nome="mais" tamanho={18} /> Nova oportunidade
              </button>
            </div>
          )}

          <BlocoLista icone="lampada" titulo="Oportunidades registradas" total={lista.length} singular="oportunidade encontrada" plural="oportunidades encontradas">
            <div className="tabela">
              <table>
                <thead>
                  <tr>
                    <th>Título</th>
                    <th>Informação</th>
                    <th>Categoria da informação</th>
                    <th>Área</th>
                    <th>Iniciativa</th>
                    <th>Identificada por</th>
                    <th>Registro</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {lista.length === 0 && (
                    <tr>
                      <td colSpan={8}>Nenhuma oportunidade encontrada.</td>
                    </tr>
                  )}
                  {pag.itens.map((o) => (
                    <tr key={o.id}>
                      <td>
                        <strong>{o.titulo}</strong>
                      </td>
                      <td>{o.informacao_nome ?? '—'}</td>
                      <td>{rotulo('categoria_informacao', o.categoria_informacao)}</td>
                      <td>{o.area_nome ?? '—'}</td>
                      <td>{rotulo('classificacao_iniciativa', o.classificacao_iniciativa)}</td>
                      <td>
                        {o.responsavel_nome}
                        {o.responsavel_cargo && (
                          <>
                            <br />
                            <small>{o.responsavel_cargo}</small>
                          </>
                        )}
                      </td>
                      <td>{data(o.registrado_em)}</td>
                      <td>
                        <button type="button" className="neutro" onClick={() => setDetalhe(o)}>
                          Mais informações
                        </button>{' '}
                        {podeEscrever(perfis, o.area_id) && (
                          <button type="button" className="neutro" onClick={() => editar(o)}>
                            Editar
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Paginacao p={pag} nome="oportunidades" />
          </BlocoLista>
        </>
      )}
      {detalhe && <MaisInformacoes o={detalhe} categoria={rotulo('categoria_informacao', detalhe.categoria_informacao)} aoFechar={() => setDetalhe(null)} />}
    </>
  );
}
