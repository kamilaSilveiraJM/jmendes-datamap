import { type FormEvent, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { apiAutenticada } from './auth';
import { type Area, type ItemLista, MultiSelecao, type Perfil, podeEscrever } from './Indicadores';
import { MaisLista, type OpcaoMais } from './MaisLista';
import { type InfoRasc, novoIdRasc } from './rascunhos';

const VAZIO = { nome: '', area_id: '', descricao: '', formula: '', categoria: '', classificacao: '', criticidade: '', frequencia: '' };

/** Formulário de Nova informação numa janela, aberta a partir de uma fonte. Não grava: devolve um rascunho; a origem é a fonte. */
export function NovaInformacaoModal({
  perfis,
  areaInicial,
  dadosOpcoes,
  origemFixa,
  aoCriar,
  aoFechar,
}: {
  perfis: Perfil[];
  areaInicial: string;
  dadosOpcoes: OpcaoMais[]; // dados já cadastrados e dados novos desta fonte
  origemFixa: string;
  aoCriar: (i: InfoRasc) => void;
  aoFechar: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [form, setForm] = useState({ ...VAZIO });
  const [consumidores, setConsumidores] = useState<string[]>([]);
  const [dadosIds, setDadosIds] = useState<string[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [itens, setItens] = useState<ItemLista[]>([]);
  const [erro, setErro] = useState('');

  useEffect(() => {
    ref.current?.showModal();
    if (ref.current) ref.current.scrollTop = 0; // o foco inicial não pode esconder o título
    Promise.all([apiAutenticada<Area[]>('/api/v1/areas'), apiAutenticada<ItemLista[]>('/api/v1/listas')])
      .then(([a, l]) => {
        setAreas(a);
        setItens(l);
        setForm((f) => (a.some((x) => x.id === areaInicial && podeEscrever(perfis, x.id)) ? { ...f, area_id: areaInicial } : f));
      })
      .catch(() => setErro('Não foi possível carregar as listas.'));
  }, [perfis, areaInicial]);

  const campo = (k: keyof typeof VAZIO) => ({ value: form[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) });
  const selecao = (lista: string, k: keyof typeof VAZIO, titulo: string) => (
    <label>
      {titulo}
      <select required {...campo(k)}>
        <option value="">Não informado</option>
        {itens
          .filter((i) => i.lista === lista)
          .map((o) => (
            <option key={o.codigo} value={o.codigo}>
              {o.rotulo}
            </option>
          ))}
      </select>
    </label>
  );

  const salvar = (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!consumidores.length) return setErro('Escolha ao menos uma área consumidora.');
    if (!dadosIds.length) return setErro('Vincule ao menos um dado.');
    const nome = form.nome.trim();
    aoCriar({ id: novoIdRasc('i'), nome, corpo: { ...form, nome, consumidores_areas: consumidores }, dados_ids: dadosIds });
  };

  return createPortal(
    <dialog ref={ref} className="modal-dado" aria-labelledby="titulo-nova-info" onCancel={aoFechar} onClose={aoFechar}>
      <form className="formulario" onSubmit={salvar}>
        <h2 id="titulo-nova-info">Nova informação</h2>
        <p className="ajuda">Todos os campos são obrigatórios. A informação só é gravada ao salvar a fonte.</p>
        {erro && (
          <p className="aviso erro" role="alert">
            {erro}
          </p>
        )}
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
            {areas
              .filter((a) => podeEscrever(perfis, a.id))
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nome}
                </option>
              ))}
          </select>
        </label>
        {selecao('criticidade', 'criticidade', 'Criticidade')}
        {selecao('frequencia', 'frequencia', 'Frequência de apuração')}
        <MultiSelecao titulo="Áreas consumidoras (que usam ou recebem a informação)" opcoes={areas} valor={consumidores} onChange={setConsumidores} />
        <MaisLista titulo="Dado vinculado" vazio="Escolha um dado" opcoes={dadosOpcoes} valor={dadosIds} onChange={setDadosIds} />
        <label className="largo">
          Origem da informação
          <input readOnly tabIndex={-1} value={origemFixa} />
        </label>
        <div className="acoes">
          <button type="submit">Adicionar informação</button>
          <button type="button" className="neutro" onClick={aoFechar}>
            Cancelar
          </button>
        </div>
      </form>
    </dialog>,
    document.body,
  );
}
