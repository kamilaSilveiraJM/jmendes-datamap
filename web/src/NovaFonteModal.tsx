import { type FormEvent, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ErroApi, apiAutenticada } from './auth';
import { type Area, type Perfil, podeEscrever } from './Indicadores';
import { CampoLocalizacao } from './CampoLocalizacao';
import { MaisLista, type OpcaoMais } from './MaisLista';
import { NovoDadoModal } from './NovoDadoModal';
import { TIPOS, type Tipo } from './OrigemInformacao';
import { type DadoRasc, type FonteRasc, novoIdRasc } from './rascunhos';

const mensagem = (e: unknown) => (e instanceof ErroApi ? `Erro ao carregar (${e.codigo}).` : 'Não foi possível falar com a API.');

const VAZIO = { nome: '', finalidade: '', area_id: '', fabricante: '', localizacao: '', origem_nome: '', origem_descricao: '', dados_ids: [] as string[] };
const TIPOS_FONTE: Tipo[] = ['SISTEMA', 'PLANILHA', 'RELATORIO'];

/**
 * Cadastro de Sistema, Planilha ou Dashboard numa janela. Não grava: devolve um rascunho (e os dados novos criados aqui),
 * gravado só ao salvar a informação. Aberta a partir do Novo dado (deDado), o dado em cadastro é vinculado depois.
 */
export function NovaFonteModal({
  perfis,
  areaInicial,
  dadosOpcoes,
  deDado = false,
  aoCriar,
  aoFechar,
}: {
  perfis: Perfil[];
  areaInicial: string;
  dadosOpcoes: OpcaoMais[];
  deDado?: boolean;
  aoCriar: (f: FonteRasc, dadosNovos: DadoRasc[]) => void;
  aoFechar: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [tipo, setTipo] = useState<Tipo>('SISTEMA');
  const [form, setForm] = useState({ ...VAZIO });
  const [areas, setAreas] = useState<Area[]>([]);
  const idFonte = useRef(novoIdRasc('f')).current;
  const [novoDado, setNovoDado] = useState(false);
  const [dadosNovos, setDadosNovos] = useState<DadoRasc[]>([]); // dados cadastrados nesta janela (rascunho)
  const [erro, setErro] = useState('');

  useEffect(() => {
    ref.current?.showModal();
    if (ref.current) ref.current.scrollTop = 0; // o foco inicial não pode esconder o título
    apiAutenticada<Area[]>('/api/v1/areas')
      .then((a) => {
        setAreas(a.filter((x) => podeEscrever(perfis, x.id)));
        setForm((f) => (a.some((x) => x.id === areaInicial && podeEscrever(perfis, x.id)) ? { ...f, area_id: areaInicial } : f));
      })
      .catch((e) => setErro(mensagem(e)));
  }, [perfis, areaInicial]);

  const campo = (k: Exclude<keyof typeof VAZIO, 'dados_ids'>) => ({ value: form[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) });

  const salvar = (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!deDado && !form.dados_ids.length) return setErro('Vincule ao menos um dado.');
    const { dados_ids, ...resto } = form;
    const nome = resto.nome.trim();
    const corpo: Record<string, string> =
      tipo === 'SISTEMA'
        ? { nome, finalidade: resto.finalidade, area_id: resto.area_id, fabricante: resto.fabricante }
        : { nome, finalidade: resto.finalidade, area_id: resto.area_id, localizacao: resto.localizacao, origem_nome: resto.origem_nome, origem_descricao: resto.origem_descricao };
    const proprios = dadosNovos.filter((d) => dados_ids.includes(d.id)).map((d) => ({ ...d, origem: `${tipo}:${idFonte}` }));
    aoCriar({ id: idFonte, tipo, nome, corpo, dados_ids }, proprios);
  };

  return createPortal(
    <dialog ref={ref} className="modal-dado" aria-labelledby="titulo-nova-fonte" onCancel={aoFechar} onClose={aoFechar}>
      <form className="formulario" onSubmit={salvar}>
        <h2 id="titulo-nova-fonte">Nova fonte de dados</h2>
        <p className="ajuda">Todos os campos são obrigatórios. Registre só metadados: não informe senhas, endereços de acesso ou dados pessoais. Ela só é gravada ao salvar a informação.</p>
        {erro && (
          <p className="aviso erro" role="alert">
            {erro}
          </p>
        )}
        <label>
          Tipo de fonte
          <select value={tipo} onChange={(e) => setTipo(e.target.value as Tipo)}>
            {TIPOS_FONTE.map((t) => (
              <option key={t} value={t}>
                {TIPOS[t].rotulo}
              </option>
            ))}
          </select>
        </label>
        <label>
          Nome
          <input required maxLength={150} {...campo('nome')} />
        </label>
        <label className="largo">
          Finalidade
          <textarea required maxLength={2000} rows={3} {...campo('finalidade')} />
        </label>
        <label>
          {tipo === 'SISTEMA' ? 'Área proprietária' : 'Área'}
          <select required {...campo('area_id')}>
            <option value="">Escolha</option>
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nome}
              </option>
            ))}
          </select>
        </label>
        {tipo === 'SISTEMA' ? (
          <label>
            Fabricante
            <input required maxLength={150} {...campo('fabricante')} />
          </label>
        ) : (
          <>
            <CampoLocalizacao {...campo('localizacao')} exemplo="G:\RH\Controle.xlsx" />
            <label>
              Origem dos dados brutos
              <input required maxLength={300} {...campo('origem_nome')} />
            </label>
            <label className="largo">
              Descrição da origem (opcional)
              <textarea maxLength={500} rows={2} {...campo('origem_descricao')} />
              <span className="ajuda">Informe mais detalhes sobre a origem. Ex.: módulo do sistema, nome do relatório.</span>
            </label>
          </>
        )}
        <MaisLista
          titulo="Dado vinculado"
          vazio="Escolha um dado"
          opcoes={[...dadosOpcoes, ...dadosNovos.map((d) => ({ id: d.id, nome: `${d.nome} (novo)` }))]}
          valor={form.dados_ids}
          onChange={(v) => setForm({ ...form, dados_ids: v })}
          aoCadastrar={areas.length ? () => setNovoDado(true) : undefined}
        />
        {novoDado && (
          <NovoDadoModal
            perfis={perfis}
            areaInicial={form.area_id}
            origemFixa="Esta fonte (vinculada ao salvar a informação)"
            aoFechar={() => setNovoDado(false)}
            aoCriar={(d) => {
              setDadosNovos((x) => [...x, d]);
              setForm((f) => ({ ...f, dados_ids: [...f.dados_ids, d.id] }));
              setNovoDado(false);
            }}
          />
        )}
        {deDado ? (
          <p className="ajuda">O dado que você está cadastrando será vinculado a esta fonte ao salvar a informação. Você pode vincular outros dados aqui, se quiser.</p>
        ) : (
          <label className="largo">
            Informação vinculada
            <input readOnly tabIndex={-1} value="Esta informação (vinculada ao salvar a informação)" />
          </label>
        )}
        <div className="acoes">
          <button type="submit">
            Adicionar fonte
          </button>
          <button type="button" className="neutro" onClick={aoFechar}>
            Cancelar
          </button>
        </div>
      </form>
    </dialog>,
    document.body,
  );
}
