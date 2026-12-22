import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';

/**
 * Lista de Responsáveis (Configurações > Cadastros auxiliares): nome, área e cargo.
 * Quem está aqui pode ser Dono ou Curador do dado. Não tem e-mail nem perfil de acesso; só o Admin cadastra.
 */
type Area = { id: string; nome: string; ativo: number };
type Responsavel = { id: string; nome: string; cargo: string | null; area_id: string | null; ativo: number };

const API = '/api/v1/admin';
const VAZIO = { nome: '', area_id: '', cargo: '', ativo: true };
type Form = typeof VAZIO & { id?: string };

const MENSAGEM: Record<string, string> = {
  nome_obrigatorio: 'Informe o nome.',
  cargo_obrigatorio: 'Informe o cargo.',
  area_id_obrigatorio: 'Escolha a área.',
  area_invalida: 'Escolha uma área ativa.',
};
const mensagem = (e: unknown) => (e instanceof ErroApi ? (MENSAGEM[e.codigo] ?? `Erro ao salvar (${e.codigo}).`) : 'Não foi possível falar com a API.');

export function CadastroResponsaveis() {
  const [lista, setLista] = useState<Responsavel[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);
  const nomeArea = (id: string | null) => areas.find((a) => a.id === id)?.nome ?? '—';

  const carregar = useCallback(async () => {
    try {
      const [p, a] = await Promise.all([apiAutenticada<Responsavel[]>(`${API}/pessoas`), apiAutenticada<Area[]>(`${API}/areas`)]);
      setLista(p);
      setAreas(a);
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagem(e) });
    }
  }, []);
  useEffect(() => {
    carregar();
  }, [carregar]);

  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const { id, ...corpo } = form;
    try {
      await apiAutenticada(id ? `${API}/pessoas/${encodeURIComponent(id)}` : `${API}/responsaveis`, { metodo: id ? 'PUT' : 'POST', corpo });
      setAviso({ tipo: 'ok', texto: id ? 'Alteração salva.' : 'Responsável cadastrado.' });
      setForm(null);
      await carregar();
    } catch (erro) {
      setAviso({ tipo: 'erro', texto: mensagem(erro) });
    }
  };

  return (
    <>
      {aviso && (
        <p className={`aviso ${aviso.tipo}`} role={aviso.tipo === 'erro' ? 'alert' : 'status'}>
          {aviso.texto}
        </p>
      )}
      {form ? (
        <form className="formulario painel" onSubmit={salvar}>
          <h2>{form.id ? 'Editar responsável' : 'Novo responsável'}</h2>
          <p className="ajuda">Quem estiver nesta lista pode ser escolhido como Dono ou Curador do dado.</p>
          <label>
            Nome
            <input required maxLength={120} value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
          </label>
          <label>
            Área
            <select required value={form.area_id} onChange={(e) => setForm({ ...form, area_id: e.target.value })}>
              <option value="">Escolha</option>
              {areas
                .filter((a) => a.ativo || a.id === form.area_id)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nome}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Cargo
            <input required maxLength={120} value={form.cargo} onChange={(e) => setForm({ ...form, cargo: e.target.value })} />
          </label>
          {form.id && (
            <label className="marcar">
              <input type="checkbox" checked={form.ativo} onChange={(e) => setForm({ ...form, ativo: e.target.checked })} />
              Ativo
            </label>
          )}
          <div className="acoes">
            <button type="submit">{form.id ? 'Salvar' : 'Cadastrar'}</button>
            <button type="button" className="neutro" onClick={() => setForm(null)}>
              Cancelar
            </button>
          </div>
        </form>
      ) : (
        <div className="formulario">
          <div className="acoes">
            <button type="button" onClick={() => setForm({ ...VAZIO })}>
              Novo responsável
            </button>
          </div>
        </div>
      )}

      {!form && (
        <div className="tabela">
          <table>
            <thead>
              <tr>
                <th>Nome</th>
                <th>Área</th>
                <th>Cargo</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lista.length === 0 && (
                <tr>
                  <td colSpan={4}>Nenhum responsável cadastrado.</td>
                </tr>
              )}
              {lista.map((p) => (
                <tr key={p.id} className={p.ativo ? undefined : 'inativo'}>
                  <td>{p.nome}</td>
                  <td>{nomeArea(p.area_id)}</td>
                  <td>{p.cargo ?? '—'}</td>
                  <td className="acoes">
                    <button
                      type="button"
                      className="neutro"
                      onClick={() => setForm({ id: p.id, nome: p.nome, area_id: p.area_id ?? '', cargo: p.cargo ?? '', ativo: Boolean(p.ativo) })}
                    >
                      Editar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
