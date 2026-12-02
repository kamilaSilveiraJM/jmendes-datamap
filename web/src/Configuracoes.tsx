import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { apiAutenticada } from './auth';

type Item = { lista: string; codigo: string; rotulo: string; ordem: number; ativo: number };
type Parametro = { chave: string; descricao: string; valor: string | null };
type Executar = (acao: () => Promise<unknown>, sucesso: string) => Promise<boolean>;

const API = '/api/v1/admin';

/** Nomes amigáveis das listas (o código técnico aparece se faltar aqui). */
const NOME_LISTA: Record<string, string> = {
  categoria_oportunidade: 'Categoria de oportunidade',
  categoria_sistema: 'Categoria de sistema',
  ciclo_vida: 'Ciclo de vida',
  confiabilidade: 'Confiabilidade',
  confidencialidade: 'Confidencialidade',
  criticidade: 'Criticidade',
  freq_recertificacao: 'Frequência de recertificação',
  frequencia: 'Frequência',
  lgpd: 'Classificação LGPD',
  qualidade: 'Qualidade',
  tipo_consumo: 'Tipo de consumo',
  tipo_relatorio: 'Tipo de relatório',
};
const nomeLista = (l: string) => NOME_LISTA[l] ?? l;

const NOME_PARAMETRO: Record<string, string> = {
  produto_nome: 'Nome do produto',
  alertas_dias: 'Alertas de recertificação (dias)',
  exigir_lgpd_na_submissao: 'LGPD na submissão',
};

export function Listas({ executar }: { executar: Executar }) {
  const [itens, setItens] = useState<Item[]>([]);
  const [lista, setLista] = useState('');
  const [editando, setEditando] = useState<Item | null>(null);
  const [novo, setNovo] = useState({ codigo: '', rotulo: '' });

  const carregar = useCallback(async () => setItens(await apiAutenticada<Item[]>(`${API}/listas`)), []);
  useEffect(() => {
    carregar().catch(() => {});
  }, [carregar]);

  const listas = [...new Set(itens.map((i) => i.lista))].sort((a, b) => nomeLista(a).localeCompare(nomeLista(b), 'pt-BR'));
  const atual = lista || listas[0] || '';
  const daLista = itens.filter((i) => i.lista === atual);

  const rodar = async (acao: () => Promise<unknown>, sucesso: string) => {
    const ok = await executar(acao, sucesso);
    if (ok) await carregar();
    return ok;
  };
  const incluir = async (e: FormEvent) => {
    e.preventDefault();
    if (await rodar(() => apiAutenticada(`${API}/listas/${atual}`, { metodo: 'POST', corpo: novo }), 'Item incluído.')) setNovo({ codigo: '', rotulo: '' });
  };
  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    if (!editando) return;
    const { lista: l, codigo, rotulo, ordem, ativo } = editando;
    if (await rodar(() => apiAutenticada(`${API}/listas/${l}/${codigo}`, { metodo: 'PUT', corpo: { rotulo, ordem, ativo: Boolean(ativo) } }), 'Alteração salva.'))
      setEditando(null);
  };

  return (
    <>
      <p className="ajuda">
        Itens não são apagados nem têm o código alterado, porque podem estar em uso nos ativos. Para tirar um item de uso, inative-o.
      </p>
      <div className="formulario">
        <label>
          Lista
          <select
            value={atual}
            onChange={(e) => {
              setLista(e.target.value);
              setEditando(null);
            }}
          >
            {listas.map((l) => (
              <option key={l} value={l}>
                {nomeLista(l)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="tabela">
        <table>
          <thead>
            <tr>
              <th>Ordem</th>
              <th>Código</th>
              <th>Rótulo</th>
              <th>Situação</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {daLista.map((i) =>
              editando?.codigo === i.codigo ? (
                <tr key={i.codigo}>
                  <td colSpan={5}>
                    <form className="formulario" onSubmit={salvar}>
                      <label>
                        Ordem
                        <input type="number" min={0} max={9999} value={editando.ordem} onChange={(e) => setEditando({ ...editando, ordem: Number(e.target.value) })} />
                      </label>
                      <label>
                        Rótulo ({i.codigo})
                        <input required maxLength={80} value={editando.rotulo} onChange={(e) => setEditando({ ...editando, rotulo: e.target.value })} />
                      </label>
                      <label className="marcar">
                        <input type="checkbox" checked={Boolean(editando.ativo)} onChange={(e) => setEditando({ ...editando, ativo: e.target.checked ? 1 : 0 })} />
                        Ativo
                      </label>
                      <div className="acoes">
                        <button type="submit">Salvar</button>
                        <button type="button" className="neutro" onClick={() => setEditando(null)}>
                          Cancelar
                        </button>
                      </div>
                    </form>
                  </td>
                </tr>
              ) : (
                <tr key={i.codigo} className={i.ativo ? undefined : 'inativo'}>
                  <td>{i.ordem}</td>
                  <td>{i.codigo}</td>
                  <td>{i.rotulo}</td>
                  <td>{i.ativo ? 'Ativo' : 'Inativo'}</td>
                  <td>
                    <button type="button" className="neutro" onClick={() => setEditando(i)}>
                      Editar
                    </button>
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>

      {atual && (
        <form className="formulario" onSubmit={incluir}>
          <h2>Novo item em {nomeLista(atual)}</h2>
          <label>
            Código
            <input
              required
              maxLength={40}
              pattern="[A-Za-z0-9_]+"
              title="Letras sem acento, números e _"
              value={novo.codigo}
              onChange={(e) => setNovo({ ...novo, codigo: e.target.value.toUpperCase() })}
            />
          </label>
          <label>
            Rótulo
            <input required maxLength={80} value={novo.rotulo} onChange={(e) => setNovo({ ...novo, rotulo: e.target.value })} />
          </label>
          <div className="acoes">
            <button type="submit">Incluir</button>
          </div>
        </form>
      )}
    </>
  );
}

export function Parametros({ executar }: { executar: Executar }) {
  const [parametros, setParametros] = useState<Parametro[]>([]);
  const [valores, setValores] = useState<Record<string, string>>({});

  const carregar = useCallback(async () => {
    const p = await apiAutenticada<Parametro[]>(`${API}/parametros`);
    setParametros(p);
    setValores(Object.fromEntries(p.map((x) => [x.chave, x.valor ?? ''])));
  }, []);
  useEffect(() => {
    carregar().catch(() => {});
  }, [carregar]);

  const salvar = async (e: FormEvent, chave: string) => {
    e.preventDefault();
    if (await executar(() => apiAutenticada(`${API}/parametros/${chave}`, { metodo: 'PUT', corpo: { valor: valores[chave] } }), 'Parâmetro salvo.'))
      await carregar();
  };

  return (
    <>
      {parametros.map((p) => (
        <form key={p.chave} className="formulario painel" onSubmit={(e) => salvar(e, p.chave)}>
          <h2>{NOME_PARAMETRO[p.chave] ?? p.chave}</h2>
          <p className="ajuda">{p.descricao}</p>
          {p.chave === 'exigir_lgpd_na_submissao' ? (
            <label className="marcar">
              <input type="checkbox" checked={valores[p.chave] === '1'} onChange={(e) => setValores({ ...valores, [p.chave]: e.target.checked ? '1' : '0' })} />
              Exigir classificação LGPD na submissão
            </label>
          ) : (
            <label>
              Valor
              <input required value={valores[p.chave] ?? ''} onChange={(e) => setValores({ ...valores, [p.chave]: e.target.value })} />
            </label>
          )}
          <div className="acoes">
            <button type="submit" disabled={valores[p.chave] === (p.valor ?? '')}>
              Salvar
            </button>
          </div>
        </form>
      ))}
    </>
  );
}
