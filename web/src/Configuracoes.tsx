import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { apiAutenticada } from './auth';

type Item = { lista: string; codigo: string; rotulo: string; descricao: string | null; ordem: number; ativo: number };
type Executar = (acao: () => Promise<unknown>, sucesso: string) => Promise<boolean>;

const API = '/api/v1/admin';

/** Nomes amigáveis das listas (o código técnico aparece se faltar aqui). */
const NOME_LISTA: Record<string, string> = {
  categoria_informacao: 'Categoria da informação',
  classificacao_informacao: 'Classificação da informação',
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
};
export const nomeLista = (l: string) => NOME_LISTA[l] ?? l;

/** Listas suspensas dos cadastros de dado e de informação: cada uma é uma aba em Cadastros auxiliares. */
export const LISTAS_DOS_CADASTROS = [
  'classificacao_informacao',
  'categoria_informacao',
  'criticidade',
  'lgpd',
  'frequencia',
  'freq_recertificacao',
  'confidencialidade',
  'qualidade',
  'confiabilidade',
];


export function Listas({ executar, lista: atual }: { executar: Executar; lista: string }) {
  const [itens, setItens] = useState<Item[]>([]);
  const [editando, setEditando] = useState<Item | null>(null);
  const [novo, setNovo] = useState({ codigo: '', rotulo: '', descricao: '' });

  const carregar = useCallback(async () => setItens(await apiAutenticada<Item[]>(`${API}/listas`)), []);
  useEffect(() => {
    carregar().catch(() => {});
  }, [carregar]);

  const daLista = itens.filter((i) => i.lista === atual);

  const rodar = async (acao: () => Promise<unknown>, sucesso: string) => {
    const ok = await executar(acao, sucesso);
    if (ok) await carregar();
    return ok;
  };
  const incluir = async (e: FormEvent) => {
    e.preventDefault();
    if (await rodar(() => apiAutenticada(`${API}/listas/${atual}`, { metodo: 'POST', corpo: novo }), 'Item incluído.')) setNovo({ codigo: '', rotulo: '', descricao: '' });
  };
  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    if (!editando) return;
    const { lista: l, codigo, rotulo, descricao, ordem, ativo } = editando;
    if (await rodar(() => apiAutenticada(`${API}/listas/${l}/${codigo}`, { metodo: 'PUT', corpo: { rotulo, descricao, ordem, ativo: Boolean(ativo) } }), 'Alteração salva.'))
      setEditando(null);
  };

  return (
    <>
      <p className="ajuda">
        Itens não são apagados nem têm o código alterado, porque podem estar em uso nos ativos. Para tirar um item de uso, inative-o.
      </p>
      <p className="ajuda">
        A descrição de cada item aparece como dica, ao passar o mouse sobre o valor, nos detalhes do dado e da informação.
      </p>

      <div className="tabela">
        <table>
          <thead>
            <tr>
              <th>Ordem</th>
              <th>Código</th>
              <th>Rótulo</th>
              <th>Descrição</th>
              <th>Situação</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {daLista.map((i) =>
              editando?.codigo === i.codigo ? (
                <tr key={i.codigo}>
                  <td colSpan={6}>
                    <form className="formulario" onSubmit={salvar}>
                      <label>
                        Ordem
                        <input type="number" min={0} max={9999} value={editando.ordem} onChange={(e) => setEditando({ ...editando, ordem: Number(e.target.value) })} />
                      </label>
                      <label>
                        Rótulo ({i.codigo})
                        <input required maxLength={80} value={editando.rotulo} onChange={(e) => setEditando({ ...editando, rotulo: e.target.value })} />
                      </label>
                      <label className="largo">
                        Descrição
                        <textarea maxLength={500} rows={3} value={editando.descricao ?? ''} onChange={(e) => setEditando({ ...editando, descricao: e.target.value })} />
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
                  <td>{i.descricao ?? '—'}</td>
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
          <label className="largo">
            Descrição
            <textarea maxLength={500} rows={2} value={novo.descricao} onChange={(e) => setNovo({ ...novo, descricao: e.target.value })} />
          </label>
          <div className="acoes">
            <button type="submit">Incluir</button>
          </div>
        </form>
      )}
    </>
  );
}
