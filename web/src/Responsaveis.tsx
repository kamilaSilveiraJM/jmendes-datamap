import { useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';

/**
 * Responsáveis do dado (#25, simplificado em #191): o único vínculo é Dono (um só) e Curador, sempre pessoas.
 */

export const PAPEL: Record<string, string> = {
  DONO: 'Dono',
  CURADOR: 'Curador',
};

type Responsavel = { pessoa_id: string; nome: string; cargo: string | null; papel: string };
type Candidato = { id: string; nome: string; cargo: string | null; area_nome: string | null };

const MENSAGEM: Record<string, string> = {
  pessoa_inelegivel: 'Escolha uma pessoa ativa.',
  ativo_ja_tem_dono: 'O dado já tem Dono.',
  responsavel_ja_atribuido: 'Essa pessoa já tem esse papel no dado.',
  ativo_inativo: 'Dado inativo não recebe novos responsáveis.',
  acesso_negado: 'Você não tem permissão para alterar os responsáveis desse dado.',
};
const mensagem = (e: unknown) =>
  e instanceof ErroApi ? (MENSAGEM[e.codigo] ?? `Erro ao salvar (${e.codigo}).`) : 'Não foi possível falar com a API.';

/** Dono e Curador de um dado. `editavel` = o usuário pode editar o dado. */
export function ResponsaveisAtivo({ id, editavel, aoMudar }: { id: string; editavel: boolean; aoMudar?: () => void }) {
  const [lista, setLista] = useState<Responsavel[]>([]);
  const [papel, setPapel] = useState('DONO');
  const [candidatos, setCandidatos] = useState<Candidato[]>([]);
  const [pessoa, setPessoa] = useState('');
  const [aviso, setAviso] = useState<string | null>(null);
  const ativo = `tipo_ativo=DADO&ativo_id=${encodeURIComponent(id)}`;

  const carregar = useCallback(async () => {
    try {
      setLista(await apiAutenticada<Responsavel[]>(`/api/v1/responsaveis?${ativo}`));
    } catch (e) {
      setAviso(mensagem(e));
    }
  }, [ativo]);
  useEffect(() => {
    carregar();
  }, [carregar]);
  useEffect(() => {
    if (!editavel) return;
    setPessoa('');
    apiAutenticada<Candidato[]>(`/api/v1/responsaveis/candidatos?${ativo}&papel=${papel}`)
      .then(setCandidatos)
      .catch((e) => setAviso(mensagem(e)));
  }, [ativo, papel, editavel]);

  const dono = lista.find((r) => r.papel === 'DONO');
  const enviar = async (metodo: 'POST' | 'DELETE', corpo: Record<string, unknown>) => {
    setAviso(null);
    try {
      setLista(await apiAutenticada<Responsavel[]>('/api/v1/responsaveis', { metodo, corpo: { tipo_ativo: 'DADO', ativo_id: id, ...corpo } }));
      setPessoa('');
      aoMudar?.();
    } catch (e) {
      setAviso(mensagem(e));
    }
  };
  const atribuir = () => {
    if (!pessoa) return;
    const troca = papel === 'DONO' && dono;
    if (troca && !window.confirm(`Substituir ${dono.nome} como Dono?`)) return;
    enviar('POST', { pessoa_id: pessoa, papel, substituir: Boolean(troca) });
  };

  return (
    <section className="largo" aria-label="Responsáveis">
      <h3>Responsáveis</h3>
      {aviso && (
        <p className="aviso erro" role="alert">
          {aviso}
        </p>
      )}
      {lista.length === 0 ? (
        <p className="ajuda">Nenhum responsável atribuído.</p>
      ) : (
        <ul>
          {lista.map((r) => (
            <li key={`${r.papel}-${r.pessoa_id}`}>
              <strong>{PAPEL[r.papel] ?? r.papel}:</strong> {r.nome}
              {r.cargo ? ` (${r.cargo})` : ''}{' '}
              {editavel && (
                <button type="button" className="neutro" onClick={() => enviar('DELETE', { pessoa_id: r.pessoa_id, papel: r.papel })}>
                  Remover
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {editavel && (
        <div className="formulario">
          <label>
            Papel
            <select value={papel} onChange={(e) => setPapel(e.target.value)}>
              {Object.entries(PAPEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Pessoa
            <select value={pessoa} onChange={(e) => setPessoa(e.target.value)}>
              <option value="">{candidatos.length ? 'Escolha' : 'Nenhuma pessoa ativa cadastrada'}</option>
              {candidatos.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                  {c.area_nome ? ` · ${c.area_nome}` : ''}
                </option>
              ))}
            </select>
          </label>
          <div className="acoes">
            <button type="button" disabled={!pessoa} onClick={atribuir}>
              {papel === 'DONO' && dono ? 'Substituir Dono' : 'Atribuir'}
            </button>
          </div>
          <p className="ajuda">Dono e Curador são pessoas ativas da lista de Responsáveis (Cadastros auxiliares); o dado tem um único Dono.</p>
        </div>
      )}
    </section>
  );
}
