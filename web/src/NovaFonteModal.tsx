import { type FormEvent, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ErroApi, apiAutenticada } from './auth';
import { type Area, type Perfil, podeEscrever } from './Indicadores';
import { MaisLista, type OpcaoMais } from './MaisLista';
import { NovoDadoModal } from './NovoDadoModal';
import { TIPOS, type Tipo } from './OrigemInformacao';

const MENSAGEM: Record<string, string> = {
  nome_obrigatorio: 'Informe o nome.',
  area_id_obrigatorio: 'Escolha a área.',
  area_invalida: 'Escolha uma área ativa.',
  nome_duplicado_na_area: 'Já existe uma fonte desse tipo com esse nome nessa área.',
  acesso_negado: 'Você não tem permissão para cadastrar fontes dessa área.',
  localizacao_invalida: 'Localização deve ser um link (https://...) ou caminho de rede.',
};
const mensagem = (e: unknown) =>
  e instanceof ErroApi ? (MENSAGEM[e.codigo] ?? (e.codigo.endsWith('_invalido') ? 'Valor fora da lista.' : `Erro ao salvar (${e.codigo}).`)) : 'Não foi possível falar com a API.';

const VAZIO = { nome: '', finalidade: '', area_id: '', fabricante: '', localizacao: '', origem_nome: '', dados_ids: [] as string[] };
const TIPOS_FONTE: Tipo[] = ['SISTEMA', 'PLANILHA', 'RELATORIO'];

/** Cadastro de Sistema, Planilha ou Dashboard numa janela, a partir do campo Origem da informação. */
export function NovaFonteModal({
  perfis,
  areaInicial,
  dadosOpcoes,
  aoCriarDado,
  aoCriar,
  aoFechar,
}: {
  perfis: Perfil[];
  areaInicial: string;
  dadosOpcoes: OpcaoMais[];
  aoCriarDado: (d: OpcaoMais) => void;
  aoCriar: (f: { tipo: Tipo; id: string; nome: string }) => void;
  aoFechar: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [tipo, setTipo] = useState<Tipo>('SISTEMA');
  const [form, setForm] = useState({ ...VAZIO });
  const [areas, setAreas] = useState<Area[]>([]);
  const [criado, setCriado] = useState<{ tipo: Tipo; id: string } | null>(null); // fonte já gravada, se só os dados falharam
  const [novoDado, setNovoDado] = useState(false);
  const [dadosNovos, setDadosNovos] = useState<OpcaoMais[]>([]); // dados cadastrados nesta janela
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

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

  const trava = Boolean(criado);
  const campo = (k: Exclude<keyof typeof VAZIO, 'dados_ids'>) => ({ value: form[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) });

  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!form.dados_ids.length) return setErro('Vincule ao menos um dado.');
    setErro('');
    setSalvando(true);
    try {
      const rota = TIPOS[tipo].rota;
      let alvo = criado;
      if (!alvo) {
        const corpo = tipo === 'SISTEMA' ? { nome: form.nome, finalidade: form.finalidade, area_id: form.area_id, fabricante: form.fabricante, ativo: true } : { nome: form.nome, finalidade: form.finalidade, area_id: form.area_id, localizacao: form.localizacao, origem_nome: form.origem_nome, ativo: true };
        alvo = { tipo, id: (await apiAutenticada<{ id: string }>(`/api/v1/${rota}`, { metodo: 'POST', corpo })).id };
        setCriado(alvo);
      }
      try {
        for (const d of form.dados_ids) {
          await apiAutenticada(`/api/v1/${rota}/${encodeURIComponent(alvo.id)}/dados`, { metodo: 'POST', corpo: tipo === 'SISTEMA' ? { dado_id: d, papel: 'ORIGEM', fonte_oficial: false } : { dado_id: d } });
        }
      } catch (x) {
        setErro(`Fonte salva, mas o vínculo com os dados não: ${mensagem(x)} Corrija e salve de novo.`);
        return;
      }
      aoCriar({ tipo: alvo.tipo, id: alvo.id, nome: form.nome.trim() });
    } catch (x) {
      setErro(mensagem(x));
    } finally {
      setSalvando(false);
    }
  };

  return createPortal(
    <dialog ref={ref} className="modal-dado" aria-labelledby="titulo-nova-fonte" onCancel={aoFechar} onClose={aoFechar}>
      <form className="formulario" onSubmit={salvar}>
        <h2 id="titulo-nova-fonte">Nova fonte de dados</h2>
        <p className="ajuda">Todos os campos são obrigatórios. Registre só metadados: não informe senhas, endereços de acesso ou dados pessoais. A fonte já fica como Origem da informação.</p>
        {erro && (
          <p className="aviso erro" role="alert">
            {erro}
          </p>
        )}
        <label>
          Tipo de fonte
          <select value={tipo} disabled={trava} onChange={(e) => setTipo(e.target.value as Tipo)}>
            {TIPOS_FONTE.map((t) => (
              <option key={t} value={t}>
                {TIPOS[t].rotulo}
              </option>
            ))}
          </select>
        </label>
        <label>
          Nome
          <input required maxLength={150} disabled={trava} {...campo('nome')} />
        </label>
        <label className="largo">
          Finalidade
          <textarea required maxLength={2000} rows={3} disabled={trava} {...campo('finalidade')} />
        </label>
        <label>
          {tipo === 'SISTEMA' ? 'Área proprietária' : 'Área'}
          <select required disabled={trava} {...campo('area_id')}>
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
            <input required maxLength={150} disabled={trava} {...campo('fabricante')} />
          </label>
        ) : (
          <>
            <label>
              Localização (link ou caminho)
              <input required maxLength={500} disabled={trava} {...campo('localizacao')} />
            </label>
            <label>
              Origem dos dados brutos
              <input required maxLength={300} disabled={trava} {...campo('origem_nome')} />
            </label>
          </>
        )}
        <MaisLista
          titulo="Dado vinculado"
          vazio="Escolha um dado"
          opcoes={[...dadosOpcoes, ...dadosNovos.filter((n) => !dadosOpcoes.some((o) => o.id === n.id))]}
          valor={form.dados_ids}
          onChange={(v) => setForm({ ...form, dados_ids: v })}
          aoCadastrar={areas.length ? () => setNovoDado(true) : undefined}
        />
        {novoDado && (
          <NovoDadoModal
            perfis={perfis}
            areaInicial={form.area_id}
            aoFechar={() => setNovoDado(false)}
            aoCriar={(d) => {
              setDadosNovos((x) => [...x, d]);
              aoCriarDado(d);
              setForm((f) => ({ ...f, dados_ids: [...f.dados_ids, d.id] }));
              setNovoDado(false);
            }}
          />
        )}
        <label className="largo">
          Informação vinculada
          <input readOnly tabIndex={-1} value="Esta informação (vinculada ao salvar a informação)" />
        </label>
        <div className="acoes">
          <button type="submit" disabled={salvando}>
            Salvar fonte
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
