import { useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { type Area, type Perfil, podeEscrever } from './Indicadores';

/**
 * Responsáveis por ativo (#25): Dono (um só), Curadores, Responsáveis técnicos e, nos dados, Atualização do dado.
 * Etapa 9: Técnico e Atualização podem ser uma equipe; Dono e Curador são sempre pessoas.
 */

export const PAPEL: Record<string, string> = {
  DONO: 'Dono',
  CURADOR: 'Curador',
  TECNICO: 'Responsável técnico',
  ATUALIZACAO: 'Atualização do dado',
};
/** Descrição longa dos papéis (filtros e ajuda). */
export const PAPEL_DESCRICAO: Record<string, string> = {
  DONO: 'Dono — responsável pela informação',
  CURADOR: 'Curador — mantém o cadastro',
  TECNICO: 'Responsável técnico',
  ATUALIZACAO: 'Atualização do dado',
};
const PAPEIS_EQUIPE = ['TECNICO', 'ATUALIZACAO'];
type EquipeResumo = { id: string; nome: string; tipo: string; area_nome: string | null };
export const TIPO_ATIVO: Record<string, string> = {
  INDICADOR: 'Informação',
  DADO: 'Dado',
  SISTEMA: 'Sistema',
  RELATORIO: 'Dashboard',
  PLANILHA: 'Planilha',
};

type Responsavel = { pessoa_id: string | null; equipe_id: string | null; nome: string; cargo: string | null; papel: string; responsavel_tipo: string };
type Candidato = { id: string; nome: string; cargo: string | null; area_nome: string | null };
type AtivoResumo = { tipo_ativo: string; ativo_id: string; nome: string; area_id: string | null; area_nome: string | null; papel?: string };
type PessoaResumo = { id: string; nome: string; cargo: string | null; area_nome: string | null; total: number };

const MENSAGEM: Record<string, string> = {
  pessoa_inelegivel: 'Essa pessoa não tem o perfil exigido para o papel nessa área.',
  ativo_ja_tem_dono: 'O ativo já tem Dono.',
  responsavel_ja_atribuido: 'Esse responsável já tem esse papel no item.',
  equipe_nao_permitida: 'Equipe só pode ser Responsável técnico ou Atualização do dado.',
  equipe_invalida: 'Escolha uma equipe ativa.',
  papel_invalido_para_tipo: 'Atualização do dado só se aplica a dados.',
  ativo_inativo: 'Ativo inativo não recebe novos responsáveis.',
  acesso_negado: 'Você não tem permissão para alterar os responsáveis desse ativo.',
};
const mensagem = (e: unknown) =>
  e instanceof ErroApi ? (MENSAGEM[e.codigo] ?? `Erro ao salvar (${e.codigo}).`) : 'Não foi possível falar com a API.';

/** Painel de responsáveis de um ativo. `editavel` = o usuário pode editar o ativo. */
export function ResponsaveisAtivo({ tipo, id, editavel, aoMudar }: { tipo: string; id: string; editavel: boolean; aoMudar?: () => void }) {
  const [lista, setLista] = useState<Responsavel[]>([]);
  const [papel, setPapel] = useState('DONO');
  const [candidatos, setCandidatos] = useState<Candidato[]>([]);
  const [pessoa, setPessoa] = useState('');
  const [quem, setQuem] = useState<'PESSOA' | 'EQUIPE'>('PESSOA');
  const [equipes, setEquipes] = useState<EquipeResumo[]>([]);
  const [aviso, setAviso] = useState<string | null>(null);
  const ativo = `tipo_ativo=${tipo}&ativo_id=${encodeURIComponent(id)}`;
  // O Responsável técnico não é mais usado nas fontes (sistema, planilha, dashboard).
  const fonte = ['SISTEMA', 'PLANILHA', 'RELATORIO'].includes(tipo);
  const papeis = Object.keys(PAPEL).filter((p) => (p !== 'ATUALIZACAO' || tipo === 'DADO') && !(fonte && p === 'TECNICO'));
  const aceitaEquipe = PAPEIS_EQUIPE.includes(papel);
  const porEquipe = aceitaEquipe && quem === 'EQUIPE';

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
  useEffect(() => {
    if (!editavel || !porEquipe || equipes.length) return;
    apiAutenticada<EquipeResumo[]>('/api/v1/equipes')
      .then(setEquipes)
      .catch((e) => setAviso(mensagem(e)));
  }, [editavel, porEquipe, equipes.length]);

  const dono = lista.find((r) => r.papel === 'DONO');
  const enviar = async (metodo: 'POST' | 'DELETE', corpo: Record<string, unknown>) => {
    setAviso(null);
    try {
      setLista(await apiAutenticada<Responsavel[]>('/api/v1/responsaveis', { metodo, corpo: { tipo_ativo: tipo, ativo_id: id, ...corpo } }));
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
    enviar('POST', { [porEquipe ? 'equipe_id' : 'pessoa_id']: pessoa, papel, substituir: Boolean(troca) });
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
          {lista
            .filter((r) => !(fonte && r.papel === 'TECNICO'))
            .map((r) => (
            <li key={`${r.papel}-${r.pessoa_id ?? r.equipe_id}`}>
              <strong>{PAPEL[r.papel] ?? r.papel}:</strong> {r.nome}
              {r.responsavel_tipo === 'EQUIPE' ? ' (equipe)' : r.cargo ? ` (${r.cargo})` : ''}{' '}
              {editavel && (
                <button
                  type="button"
                  className="neutro"
                  onClick={() => enviar('DELETE', r.equipe_id ? { equipe_id: r.equipe_id, papel: r.papel } : { pessoa_id: r.pessoa_id, papel: r.papel })}
                >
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
              {papeis.map((k) => (
                <option key={k} value={k}>
                  {PAPEL[k]}
                </option>
              ))}
            </select>
          </label>
          {aceitaEquipe && (
            <label>
              Responsável é
              <select
                value={quem}
                onChange={(e) => {
                  setQuem(e.target.value as 'PESSOA' | 'EQUIPE');
                  setPessoa('');
                }}
              >
                <option value="PESSOA">Pessoa</option>
                <option value="EQUIPE">Equipe ou grupo</option>
              </select>
            </label>
          )}
          {porEquipe ? (
            <label>
              Equipe
              <select value={pessoa} onChange={(e) => setPessoa(e.target.value)}>
                <option value="">{equipes.length ? 'Escolha' : 'Nenhuma equipe ativa cadastrada'}</option>
                {equipes.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.nome}
                    {q.area_nome ? ` · ${q.area_nome}` : ''}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label>
              Pessoa
              <select value={pessoa} onChange={(e) => setPessoa(e.target.value)}>
                <option value="">{candidatos.length ? 'Escolha' : 'Ninguém com o perfil exigido'}</option>
                {candidatos.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                    {c.area_nome ? ` · ${c.area_nome}` : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="acoes">
            <button type="button" disabled={!pessoa} onClick={atribuir}>
              {papel === 'DONO' && dono ? 'Substituir Dono' : 'Atribuir'}
            </button>
          </div>
          <p className="ajuda">
            Dono e Curador são pessoas com o perfil correspondente na área do item; o item tem um único Dono. Responsável técnico e Atualização do dado podem ser
            uma pessoa ou uma equipe.
          </p>
        </div>
      )}
    </section>
  );
}

/**
 * Painel de responsáveis aberto pela lista (#74): troca em qualquer situação do item (em fluxo ou publicado),
 * sem liberar a edição dos demais campos. A API confere a permissão e audita.
 */
export function PainelResponsaveis({ tipo, id, nome, editavel, fechar }: { tipo: string; id: string; nome: string; editavel: boolean; fechar: () => void }) {
  return (
    <section className="painel gerenciar" aria-label={`Responsáveis de ${nome}`}>
      <div className="titulo-painel">
        <h2>Responsáveis: {nome}</h2>
        <button type="button" className="neutro" onClick={fechar}>
          Fechar
        </button>
      </div>
      <ResponsaveisAtivo tipo={tipo} id={id} editavel={editavel} />
    </section>
  );
}

/** Página Governança: ativos sem Dono e visão por pessoa (#25). */
export function Governanca({ perfis, meuId }: { perfis: Perfil[]; meuId: string }) {
  const [areas, setAreas] = useState<Area[]>([]);
  const [filtro, setFiltro] = useState({ tipo_ativo: '', area_id: '' });
  const [semDono, setSemDono] = useState<AtivoResumo[]>([]);
  const [pessoas, setPessoas] = useState<PessoaResumo[]>([]);
  const [pessoa, setPessoa] = useState(meuId);
  const [daPessoa, setDaPessoa] = useState<AtivoResumo[]>([]);
  const [aberto, setAberto] = useState<AtivoResumo | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    const q = new URLSearchParams(Object.entries(filtro).filter(([, v]) => v));
    try {
      const [s, p, d] = await Promise.all([
        apiAutenticada<AtivoResumo[]>(`/api/v1/responsaveis/sem-dono?${q}`),
        apiAutenticada<PessoaResumo[]>('/api/v1/responsaveis/pessoas'),
        pessoa ? apiAutenticada<AtivoResumo[]>(`/api/v1/responsaveis/pessoa/${encodeURIComponent(pessoa)}`) : Promise.resolve([]),
      ]);
      setSemDono(s);
      setPessoas(p);
      setDaPessoa(d);
    } catch (e) {
      setAviso(mensagem(e));
    }
  }, [filtro, pessoa]);
  useEffect(() => {
    apiAutenticada<Area[]>('/api/v1/areas')
      .then(setAreas)
      .catch((e) => setAviso(mensagem(e)));
  }, []);
  useEffect(() => {
    carregar();
  }, [carregar]);

  const gerenciar = (a: AtivoResumo) => (
    <button type="button" className="neutro" onClick={() => setAberto(a)}>
      {podeEscrever(perfis, a.area_id ?? undefined) ? 'Responsáveis' : 'Ver'}
    </button>
  );
  const tabela = (linhas: AtivoResumo[], vazio: string, comPapel: boolean) => (
    <div className="tabela">
      <table>
        <thead>
          <tr>
            <th>Tipo</th>
            <th>Nome</th>
            <th>Área</th>
            {comPapel && <th>Papel</th>}
            <th />
          </tr>
        </thead>
        <tbody>
          {linhas.length === 0 && (
            <tr>
              <td colSpan={comPapel ? 5 : 4}>{vazio}</td>
            </tr>
          )}
          {linhas.map((a) => (
            <tr key={`${a.tipo_ativo}-${a.ativo_id}-${a.papel ?? ''}`}>
              <td>{TIPO_ATIVO[a.tipo_ativo] ?? a.tipo_ativo}</td>
              <td>{a.nome}</td>
              <td>{a.area_nome ?? '—'}</td>
              {comPapel && <td>{PAPEL[a.papel ?? ''] ?? a.papel}</td>}
              <td className="acoes">{gerenciar(a)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      {aviso && (
        <p className="aviso erro" role="alert">
          {aviso}
        </p>
      )}

      {aberto && (
        <div className="formulario painel">
          <h2>
            {TIPO_ATIVO[aberto.tipo_ativo]}: {aberto.nome}
          </h2>
          <ResponsaveisAtivo
            tipo={aberto.tipo_ativo}
            id={aberto.ativo_id}
            editavel={podeEscrever(perfis, aberto.area_id ?? undefined)}
            aoMudar={carregar}
          />
          <div className="acoes">
            <button type="button" className="neutro" onClick={() => setAberto(null)}>
              Fechar
            </button>
          </div>
        </div>
      )}

      <section className="painel">
        <h2>Ativos sem Dono ({semDono.length})</h2>
        <div className="formulario">
          <label>
            Tipo
            <select value={filtro.tipo_ativo} onChange={(e) => setFiltro({ ...filtro, tipo_ativo: e.target.value })}>
              <option value="">Todos</option>
              {Object.entries(TIPO_ATIVO).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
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
        </div>
        {tabela(semDono, 'Todos os ativos têm Dono.', false)}
      </section>

      <section className="painel">
        <h2>Visão por pessoa</h2>
        <div className="formulario">
          <label>
            Pessoa
            <select value={pessoa} onChange={(e) => setPessoa(e.target.value)}>
              {!pessoas.some((p) => p.id === meuId) && <option value={meuId}>Eu</option>}
              {pessoas.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id === meuId ? `${p.nome} (eu)` : p.nome}
                  {p.area_nome ? ` · ${p.area_nome}` : ''} ({p.total})
                </option>
              ))}
            </select>
          </label>
        </div>
        {tabela(daPessoa, 'Nenhum ativo sob responsabilidade dessa pessoa.', true)}
      </section>
    </>
  );
}
