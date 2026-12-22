import { type FormEvent, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ErroApi, apiAutenticada } from './auth';
import { type Area, type ItemLista, type Perfil, podeEscrever } from './Indicadores';

type Pessoa = { id: string; nome: string; cargo: string | null };
type Fonte = { id: string; nome: string; ativo: number };

const MENSAGEM: Record<string, string> = {
  nome_obrigatorio: 'Informe o nome.',
  area_id_obrigatorio: 'Escolha a área.',
  area_invalida: 'Escolha uma área ativa.',
  nome_duplicado_na_area: 'Já existe um dado com esse nome nessa área.',
  acesso_negado: 'Você não tem permissão para cadastrar dados dessa área.',
  pessoa_inelegivel: 'Escolha um responsável ativo da lista.',
};
const mensagem = (e: unknown) =>
  e instanceof ErroApi ? (MENSAGEM[e.codigo] ?? (e.codigo.endsWith('_invalido') ? 'Valor fora da lista.' : `Erro ao salvar (${e.codigo}).`)) : 'Não foi possível falar com a API.';

const VAZIO = { nome: '', area_id: '', descricao: '', possui_formula: '', formula_calculo: '', lgpd: '', dono_id: '', curador_id: '', origem: '' };

/** Formulário de Novo dado numa janela, para cadastrar um dado sem sair do cadastro da informação. */
export function NovoDadoModal({
  perfis,
  areaInicial,
  aoCriar,
  aoFechar,
}: {
  perfis: Perfil[];
  areaInicial: string;
  aoCriar: (d: { id: string; nome: string }) => void;
  aoFechar: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [form, setForm] = useState({ ...VAZIO });
  const [areas, setAreas] = useState<Area[]>([]);
  const [lgpd, setLgpd] = useState<ItemLista[]>([]);
  const [pessoas, setPessoas] = useState<Pessoa[]>([]);
  const [sistemas, setSistemas] = useState<Fonte[]>([]);
  const [planilhas, setPlanilhas] = useState<Fonte[]>([]);
  const [criado, setCriado] = useState<string | null>(null); // dado já gravado, se só os responsáveis/origem falharam
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    ref.current?.showModal();
    if (ref.current) ref.current.scrollTop = 0; // o foco inicial não pode esconder o título
    Promise.all([
      apiAutenticada<Area[]>('/api/v1/areas'),
      apiAutenticada<ItemLista[]>('/api/v1/listas'),
      apiAutenticada<Pessoa[]>('/api/v1/responsaveis/candidatos?tipo_ativo=DADO&papel=DONO'),
      apiAutenticada<Fonte[]>('/api/v1/sistemas'),
      apiAutenticada<Fonte[]>('/api/v1/planilhas'),
    ])
      .then(([a, l, p, s, pl]) => {
        setAreas(a.filter((x) => podeEscrever(perfis, x.id)));
        setLgpd(l.filter((x) => x.lista === 'lgpd'));
        setPessoas(p);
        setSistemas(s.filter((x) => x.ativo !== 0));
        setPlanilhas(pl.filter((x) => x.ativo !== 0));
        setForm((f) => (a.some((x) => x.id === areaInicial && podeEscrever(perfis, x.id)) ? { ...f, area_id: areaInicial } : f));
      })
      .catch((e) => setErro(mensagem(e)));
  }, [perfis, areaInicial]);

  const campo = (k: keyof typeof VAZIO) => ({ value: form[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) });

  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setErro('');
    setSalvando(true);
    try {
      let id = criado;
      if (!id) {
        const { dono_id: _d, curador_id: _c, origem: _o, ...corpo } = form;
        id = (await apiAutenticada<{ id: string }>('/api/v1/dados', { metodo: 'POST', corpo: { ...corpo, ativo: true } })).id;
        setCriado(id);
      }
      const resp = { tipo_ativo: 'DADO', ativo_id: id };
      try {
        await apiAutenticada('/api/v1/responsaveis', { metodo: 'POST', corpo: { ...resp, pessoa_id: form.dono_id, papel: 'DONO', substituir: true } });
        await apiAutenticada('/api/v1/responsaveis', { metodo: 'POST', corpo: { ...resp, pessoa_id: form.curador_id, papel: 'CURADOR' } });
        const [t, oid] = form.origem.split(':');
        const b = `/api/v1/dados/${encodeURIComponent(id)}`;
        await apiAutenticada(t === 'SISTEMA' ? `${b}/sistemas` : `${b}/planilhas`, {
          metodo: 'POST',
          corpo: t === 'SISTEMA' ? { sistema_id: oid, papel: 'ORIGEM', fonte_oficial: false } : { planilha_id: oid },
        });
      } catch (x) {
        setErro(`Dado salvo, mas responsáveis ou origem não: ${mensagem(x)} Corrija e salve de novo.`);
        return;
      }
      aoCriar({ id, nome: form.nome.trim() });
    } catch (x) {
      setErro(mensagem(x));
    } finally {
      setSalvando(false);
    }
  };

  const cargo = (id: string) => pessoas.find((p) => p.id === id)?.cargo ?? '';
  return createPortal(
    <dialog ref={ref} className="modal-dado" aria-labelledby="titulo-novo-dado" onCancel={aoFechar} onClose={aoFechar}>
      <form className="formulario" onSubmit={salvar}>
        <h2 id="titulo-novo-dado">Novo dado</h2>
        <p className="ajuda">Todos os campos são obrigatórios. Registre só metadados: nunca o conteúdo do dado. Ao salvar, o dado é vinculado à informação.</p>
        {erro && (
          <p className="aviso erro" role="alert">
            {erro}
          </p>
        )}
        <label>
          Nome
          <input required maxLength={150} disabled={Boolean(criado)} {...campo('nome')} />
        </label>
        <label className="largo">
          Descrição
          <textarea required maxLength={2000} rows={3} disabled={Boolean(criado)} {...campo('descricao')} />
        </label>
        <label>
          O dado possui alguma fórmula ou cálculo?
          <select required disabled={Boolean(criado)} {...campo('possui_formula')}>
            <option value="">Não informado</option>
            <option value="sim">Sim</option>
            <option value="nao">Não</option>
          </select>
        </label>
        {form.possui_formula === 'sim' && (
          <label className="largo">
            Descreva a fórmula, cálculo ou ajuste realizado
            <textarea required maxLength={2000} rows={3} disabled={Boolean(criado)} {...campo('formula_calculo')} />
          </label>
        )}
        <label>
          Área
          <select required disabled={Boolean(criado)} {...campo('area_id')}>
            <option value="">Escolha</option>
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nome}
              </option>
            ))}
          </select>
        </label>
        <label>
          LGPD
          <select required disabled={Boolean(criado)} {...campo('lgpd')}>
            <option value="">Não informado</option>
            {lgpd.map((o) => (
              <option key={o.codigo} value={o.codigo}>
                {o.rotulo}
              </option>
            ))}
          </select>
        </label>
        {(
          [
            ['dono_id', 'Dono do dado'],
            ['curador_id', 'Curador do dado'],
          ] as const
        ).map(([k, titulo]) => (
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
              <input readOnly tabIndex={-1} value={cargo(form[k])} placeholder="Preenchido ao escolher a pessoa" />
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
          </select>
        </label>
        <div className="acoes">
          <button type="submit" disabled={salvando}>
            Salvar dado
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
