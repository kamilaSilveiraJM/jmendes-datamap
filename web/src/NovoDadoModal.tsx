import { type FormEvent, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { apiAutenticada } from './auth';
import { type Area, type ItemLista, type Perfil, podeEscrever } from './Indicadores';
import { type DadoRasc, ESTA_FONTE, type FonteRasc, novoIdRasc } from './rascunhos';

type Pessoa = { id: string; nome: string; cargo: string | null };
type Fonte = { id: string; nome: string; ativo: number };

const mensagem = () => 'Não foi possível carregar as listas.';

const VAZIO = { nome: '', area_id: '', descricao: '', possui_formula: '', formula_calculo: '', lgpd: '', dono_id: '', curador_id: '', origem: '' };

/** Formulário de Novo dado numa janela. Não grava: devolve um rascunho, gravado só ao salvar a informação. */
export function NovoDadoModal({
  perfis,
  areaInicial,
  origemFixa,
  fontesRasc = [],
  origemSugerida,
  aoCadastrarFonte,
  aoCriar,
  aoFechar,
}: {
  perfis: Perfil[];
  areaInicial: string;
  origemFixa?: string; // rótulo da fonte à qual o dado pertence (quando aberto dentro da Nova fonte)
  fontesRasc?: FonteRasc[]; // fontes novas ainda não gravadas
  origemSugerida?: string; // TIPO:id escolhido de fora (fonte recém-criada)
  aoCadastrarFonte?: () => void;
  aoCriar: (d: DadoRasc) => void;
  aoFechar: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [form, setForm] = useState({ ...VAZIO });
  const [areas, setAreas] = useState<Area[]>([]);
  const [lgpd, setLgpd] = useState<ItemLista[]>([]);
  const [pessoas, setPessoas] = useState<Pessoa[]>([]);
  const [sistemas, setSistemas] = useState<Fonte[]>([]);
  const [planilhas, setPlanilhas] = useState<Fonte[]>([]);
  const [dashboards, setDashboards] = useState<Fonte[]>([]);
  const [erro, setErro] = useState('');

  useEffect(() => {
    ref.current?.showModal();
    if (ref.current) ref.current.scrollTop = 0; // o foco inicial não pode esconder o título
    Promise.all([
      apiAutenticada<Area[]>('/api/v1/areas'),
      apiAutenticada<ItemLista[]>('/api/v1/listas'),
      apiAutenticada<Pessoa[]>('/api/v1/responsaveis/candidatos?tipo_ativo=DADO&papel=DONO'),
      apiAutenticada<Fonte[]>('/api/v1/sistemas'),
      apiAutenticada<Fonte[]>('/api/v1/planilhas'),
      apiAutenticada<Fonte[]>('/api/v1/dashboards'),
    ])
      .then(([a, l, p, s, pl, da]) => {
        setAreas(a.filter((x) => podeEscrever(perfis, x.id)));
        setLgpd(l.filter((x) => x.lista === 'lgpd'));
        setPessoas(p);
        setSistemas(s.filter((x) => x.ativo !== 0));
        setPlanilhas(pl.filter((x) => x.ativo !== 0));
        setDashboards(da.filter((x) => x.ativo !== 0));
        setForm((f) => (a.some((x) => x.id === areaInicial && podeEscrever(perfis, x.id)) ? { ...f, area_id: areaInicial } : f));
      })
      .catch(() => setErro(mensagem()));
  }, [perfis, areaInicial]);

  useEffect(() => {
    if (origemSugerida) setForm((f) => ({ ...f, origem: origemSugerida }));
  }, [origemSugerida]);

  const campo = (k: keyof typeof VAZIO) => ({ value: form[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) });

  const salvar = (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const { dono_id, curador_id, origem, ...corpo } = form;
    const nome = corpo.nome.trim();
    aoCriar({ id: novoIdRasc('d'), nome, corpo: { ...corpo, nome }, dono_id, curador_id, origem: origemFixa ? ESTA_FONTE : origem });
  };

  const cargo = (id: string) => pessoas.find((p) => p.id === id)?.cargo ?? '';
  return createPortal(
    <dialog ref={ref} className="modal-dado" aria-labelledby="titulo-novo-dado" onCancel={aoFechar} onClose={aoFechar}>
      <form className="formulario" onSubmit={salvar}>
        <h2 id="titulo-novo-dado">Novo dado</h2>
        <p className="ajuda">Todos os campos são obrigatórios. Registre só metadados: nunca o conteúdo do dado. O dado só é gravado ao salvar a informação.</p>
        {erro && (
          <p className="aviso erro" role="alert">
            {erro}
          </p>
        )}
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
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nome}
              </option>
            ))}
          </select>
        </label>
        <label>
          LGPD
          <select required {...campo('lgpd')}>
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
        {origemFixa ? (
          <label className="largo">
            Origem do dado
            <input readOnly tabIndex={-1} value={origemFixa} />
          </label>
        ) : (
          <label className="largo">
            Origem do dado
            <div className="mais-lista">
              <select required {...campo('origem')}>
                <option value="">Escolha</option>
                <optgroup label="Sistema">
                  {sistemas.map((x) => (
                    <option key={x.id} value={`SISTEMA:${x.id}`}>
                      {x.nome}
                    </option>
                  ))}
                  {fontesRasc
                    .filter((x) => x.tipo === 'SISTEMA')
                    .map((x) => (
                      <option key={x.id} value={`SISTEMA:${x.id}`}>
                        {x.nome} (novo)
                      </option>
                    ))}
                </optgroup>
                <optgroup label="Planilha">
                  {planilhas.map((x) => (
                    <option key={x.id} value={`PLANILHA:${x.id}`}>
                      {x.nome}
                    </option>
                  ))}
                  {fontesRasc
                    .filter((x) => x.tipo === 'PLANILHA')
                    .map((x) => (
                      <option key={x.id} value={`PLANILHA:${x.id}`}>
                        {x.nome} (novo)
                      </option>
                    ))}
                </optgroup>
                <optgroup label="Dashboard">
                  {dashboards.map((x) => (
                    <option key={x.id} value={`RELATORIO:${x.id}`}>
                      {x.nome}
                    </option>
                  ))}
                  {fontesRasc
                    .filter((x) => x.tipo === 'RELATORIO')
                    .map((x) => (
                      <option key={x.id} value={`RELATORIO:${x.id}`}>
                        {x.nome} (novo)
                      </option>
                    ))}
                </optgroup>
              </select>
              {aoCadastrarFonte && (
                <button type="button" className="neutro" onClick={aoCadastrarFonte}>
                  Cadastrar nova fonte
                </button>
              )}
            </div>
          </label>
        )}
        <div className="acoes rodape-modal">
          <button type="submit">
            Adicionar dado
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
