import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import type { Area, Perfil } from './Indicadores';
import { BlocoLista, Paginacao, usePaginacao } from './Lista';

/**
 * Equipes e grupos (Etapa 9), em Configurações. Consulta para todos; cadastro, membros e inativação só do Administrador.
 * Membros servem para consulta e avisos futuros; não dão permissão de edição.
 */

type Equipe = {
  id: string;
  nome: string;
  tipo: 'EQUIPE' | 'GRUPO';
  area_id: string | null;
  area_nome: string | null;
  descricao: string | null;
  ativo: number;
  n_membros: number;
  n_responsabilidades: number;
  n_consumos: number;
};
type Membro = { pessoa_id: string; nome: string; cargo: string | null; area_nome: string | null; ativo: number };
type Pessoa = { id: string; nome: string; ativo: number };
type Aviso = { tipo: 'erro' | 'ok'; texto: string };

const TIPO: Record<string, string> = { EQUIPE: 'Equipe', GRUPO: 'Grupo' };
const FORM_VAZIO = { id: '', nome: '', tipo: 'EQUIPE', area_id: '', descricao: '', ativo: true };
const MENSAGEM: Record<string, string> = {
  nome_duplicado: 'Já existe uma equipe ou grupo com esse nome.',
  membro_ja_incluido: 'Essa pessoa já é membro.',
  pessoa_invalida: 'Escolha uma pessoa ativa.',
  area_invalida: 'Escolha uma área ativa.',
  acesso_negado: 'Só o Administrador altera equipes e grupos.',
};
const mensagem = (e: unknown) =>
  e instanceof ErroApi ? (MENSAGEM[e.codigo] ?? `Erro ao salvar (${e.codigo}).`) : 'Não foi possível falar com a API.';

export function Equipes({ perfis }: { perfis: Perfil[] }) {
  const admin = perfis.some((p) => p.perfil === 'ADMIN');
  const [lista, setLista] = useState<Equipe[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [todas, setTodas] = useState(false);
  const [form, setForm] = useState<typeof FORM_VAZIO | null>(null);
  const [membrosDe, setMembrosDe] = useState<Equipe | null>(null);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const pag = usePaginacao(lista);

  const carregar = useCallback(async () => {
    try {
      setLista(await apiAutenticada<Equipe[]>(`/api/v1/equipes${todas ? '?ativo=todos' : ''}`));
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagem(e) });
    }
  }, [todas]);
  useEffect(() => {
    carregar();
  }, [carregar]);
  useEffect(() => {
    apiAutenticada<Area[]>('/api/v1/areas')
      .then(setAreas)
      .catch(() => setAreas([]));
  }, []);

  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const { id, ...corpo } = form;
    try {
      await apiAutenticada(id ? `/api/v1/equipes/${id}` : '/api/v1/equipes', { metodo: id ? 'PUT' : 'POST', corpo: { ...corpo, area_id: corpo.area_id || null } });
      setAviso({ tipo: 'ok', texto: id ? 'Alteração salva.' : 'Equipe cadastrada.' });
      setForm(null);
      await carregar();
    } catch (erro) {
      setAviso({ tipo: 'erro', texto: mensagem(erro) });
    }
  };

  return (
    <>
      {admin && !form && (
        <div className="acoes-pagina">
          <button type="button" onClick={() => setForm(FORM_VAZIO)}>
            Nova equipe ou grupo
          </button>
        </div>
      )}
      <p className="aviso info">
        Equipes e grupos podem ser Responsável técnico, Atualização do dado e consumidores de informações. Os membros não ganham permissão de edição.
      </p>
      {aviso && (
        <p className={`aviso ${aviso.tipo}`} role={aviso.tipo === 'erro' ? 'alert' : 'status'}>
          {aviso.texto}
        </p>
      )}
      {form && (
        <form className="formulario painel" onSubmit={salvar}>
          <h2>{form.id ? 'Editar equipe ou grupo' : 'Nova equipe ou grupo'}</h2>
          <label>
            Nome
            <input required maxLength={150} value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
          </label>
          <label>
            Tipo
            <select value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value })}>
              <option value="EQUIPE">Equipe</option>
              <option value="GRUPO">Grupo</option>
            </select>
          </label>
          <label>
            Área
            <select value={form.area_id} onChange={(e) => setForm({ ...form, area_id: e.target.value })}>
              <option value="">Não informada</option>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nome}
                </option>
              ))}
            </select>
          </label>
          <label className="largo">
            Descrição
            <textarea maxLength={1000} value={form.descricao} onChange={(e) => setForm({ ...form, descricao: e.target.value })} />
          </label>
          {form.id && (
            <label className="marcacao">
              <input type="checkbox" checked={form.ativo} onChange={(e) => setForm({ ...form, ativo: e.target.checked })} /> Ativa
            </label>
          )}
          <div className="acoes">
            <button type="submit">{form.id ? 'Salvar' : 'Cadastrar'}</button>
            <button type="button" className="neutro" onClick={() => setForm(null)}>
              Cancelar
            </button>
          </div>
        </form>
      )}
      {membrosDe && <Membros key={membrosDe.id} equipe={membrosDe} admin={admin} aoMudar={carregar} fechar={() => setMembrosDe(null)} />}

      <div className="barra-filtros">
        <label className="marcacao">
          <input type="checkbox" checked={todas} onChange={(e) => setTodas(e.target.checked)} /> Incluir inativas
        </label>
      </div>
      <BlocoLista icone="pessoa" titulo="Equipes e grupos" total={lista.length} singular="equipe ou grupo" plural="equipes e grupos">
        <div className="tabela">
          <table>
            <thead>
              <tr>
                <th>Nome</th>
                <th>Tipo</th>
                <th>Área</th>
                <th>Membros</th>
                <th>Responsabilidades</th>
                <th>Consumos</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {lista.length === 0 && (
                <tr>
                  <td colSpan={7}>Nenhuma equipe ou grupo cadastrado.</td>
                </tr>
              )}
              {pag.itens.map((q) => (
                <tr key={q.id}>
                  <td>
                    <strong>{q.nome}</strong>
                    {q.ativo ? '' : ' (inativa)'}
                    {q.descricao && <span className="subtitulo">{q.descricao}</span>}
                  </td>
                  <td>{TIPO[q.tipo] ?? q.tipo}</td>
                  <td>{q.area_nome ?? '—'}</td>
                  <td>{q.n_membros}</td>
                  <td>
                    <a href={`#/responsaveis?q=${encodeURIComponent(q.nome)}`}>{q.n_responsabilidades}</a>
                  </td>
                  <td>{q.n_consumos}</td>
                  <td className="acoes">
                    <button type="button" className="neutro" onClick={() => setMembrosDe(q)}>
                      Membros
                    </button>
                    {admin && (
                      <button
                        type="button"
                        className="neutro"
                        onClick={() =>
                          setForm({ id: q.id, nome: q.nome, tipo: q.tipo, area_id: q.area_id ?? '', descricao: q.descricao ?? '', ativo: Boolean(q.ativo) })
                        }
                      >
                        Editar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Paginacao p={pag} nome="equipes" />
      </BlocoLista>
    </>
  );
}

function Membros({ equipe, admin, aoMudar, fechar }: { equipe: Equipe; admin: boolean; aoMudar: () => void; fechar: () => void }) {
  const url = `/api/v1/equipes/${encodeURIComponent(equipe.id)}`;
  const [membros, setMembros] = useState<Membro[]>([]);
  const [pessoas, setPessoas] = useState<Pessoa[]>([]);
  const [escolhida, setEscolhida] = useState('');
  const [aviso, setAviso] = useState<Aviso | null>(null);

  useEffect(() => {
    apiAutenticada<{ membros: Membro[] }>(url)
      .then((e) => setMembros(e.membros))
      .catch((e) => setAviso({ tipo: 'erro', texto: mensagem(e) }));
    if (admin)
      apiAutenticada<Pessoa[]>('/api/v1/admin/pessoas')
        .then((l) => setPessoas(l.filter((p) => p.ativo)))
        .catch(() => setPessoas([]));
  }, [url, admin]);

  const agir = async (f: () => Promise<Membro[]>, ok: string) => {
    try {
      setMembros(await f());
      setAviso({ tipo: 'ok', texto: ok });
      setEscolhida('');
      aoMudar();
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagem(e) });
    }
  };

  return (
    <section className="painel gerenciar" aria-label={`Membros de ${equipe.nome}`}>
      <div className="titulo-painel">
        <h2>Membros: {equipe.nome}</h2>
        <button type="button" className="neutro" onClick={fechar}>
          Fechar
        </button>
      </div>
      {aviso && (
        <p className={`aviso ${aviso.tipo}`} role={aviso.tipo === 'erro' ? 'alert' : 'status'}>
          {aviso.texto}
        </p>
      )}
      <ul className="vinculos">
        {membros.length === 0 && <li>Nenhum membro.</li>}
        {membros.map((m) => (
          <li key={m.pessoa_id}>
            <span>
              <strong>{m.nome}</strong>
              {m.cargo ? ` · ${m.cargo}` : ''}
              {m.area_nome ? ` · ${m.area_nome}` : ''}
              {m.ativo ? '' : ' (inativa)'}
            </span>
            {admin && (
              <button
                type="button"
                className="neutro"
                onClick={() => agir(() => apiAutenticada<Membro[]>(`${url}/membros/${encodeURIComponent(m.pessoa_id)}`, { metodo: 'DELETE' }), 'Membro removido.')}
              >
                Remover
              </button>
            )}
          </li>
        ))}
      </ul>
      {admin && (
        <div className="formulario">
          <label>
            Pessoa
            <select value={escolhida} onChange={(e) => setEscolhida(e.target.value)}>
              <option value="">Escolha</option>
              {pessoas
                .filter((p) => !membros.some((m) => m.pessoa_id === p.id))
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome}
                  </option>
                ))}
            </select>
          </label>
          <div className="acoes">
            <button
              type="button"
              disabled={!escolhida}
              onClick={() => agir(() => apiAutenticada<Membro[]>(`${url}/membros`, { metodo: 'POST', corpo: { pessoa_id: escolhida } }), 'Membro incluído.')}
            >
              Incluir membro
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
