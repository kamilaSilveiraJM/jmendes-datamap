import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { STATUS } from './Indicadores';

/**
 * Aba Origem da informação: de onde ela vem — planilha, sistema ou dashboard.
 * Tipo escolhe a lista; Nome traz os registros salvos daquele tipo. Usa os vínculos simples da API
 * (indicador_planilha, indicador_sistema, indicador_relatorio).
 */
const TIPOS = {
  PLANILHA: { rotulo: 'Planilha', rota: 'planilhas', campo: 'planilha_id' },
  SISTEMA: { rotulo: 'Sistema', rota: 'sistemas', campo: 'sistema_id' },
  RELATORIO: { rotulo: 'Dashboard', rota: 'dashboards', campo: 'relatorio_id' },
} as const;
type Tipo = keyof typeof TIPOS;
const ORDEM = Object.keys(TIPOS) as Tipo[];

type Registro = { id: string; nome: string; area_nome: string | null; status: string; ativo: number };
type Origem = Registro & { tipo: Tipo };

const mensagem = (e: unknown) => {
  if (!(e instanceof ErroApi)) return 'Não foi possível falar com a API.';
  if (e.codigo === 'vinculo_ja_existe') return 'Essa origem já está registrada.';
  if (e.codigo === 'acesso_negado') return 'Você não tem permissão para alterar esta informação.';
  if (e.codigo === 'indicador_em_fluxo') return 'Informação em aprovação ou publicada: abra nova revisão para mudar a origem.';
  if (e.codigo.endsWith('_invalido')) return 'Escolha um registro ativo.';
  return `Erro ao salvar (${e.codigo}).`;
};

/** Origem da informação em lista curta (Planilha/Sistema/Dashboard: nome), para o card Relacionamentos. */
export function OrigemResumo({ id }: { id: string }) {
  const [lista, setLista] = useState<Origem[] | null>(null);
  useEffect(() => {
    const base = `/api/v1/indicadores/${encodeURIComponent(id)}`;
    Promise.all(ORDEM.map((t) => apiAutenticada<Registro[]>(`${base}/${TIPOS[t].rota}`)))
      .then((ls) => setLista(ls.flatMap((l, i) => l.map((r) => ({ ...r, tipo: ORDEM[i] })))))
      .catch(() => setLista([]));
  }, [id]);
  if (lista === null) return null;
  if (lista.length === 0) return <p className="ajuda">Nenhuma origem registrada.</p>;
  return (
    <ul className="origem-resumo">
      {lista.map((o) => (
        <li key={`${o.tipo}-${o.id}`}>
          {TIPOS[o.tipo].rotulo}: <strong>{o.nome}</strong>
        </li>
      ))}
    </ul>
  );
}

export function OrigemInformacao({ id, nome, editavel }: { id: string; nome: string; editavel: boolean }) {
  const base = `/api/v1/indicadores/${encodeURIComponent(id)}`;
  const [origens, setOrigens] = useState<Origem[] | null>(null);
  const [tipo, setTipo] = useState<Tipo | ''>('');
  const [registros, setRegistros] = useState<Registro[]>([]);
  const [escolhido, setEscolhido] = useState('');
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);

  const carregar = useCallback(async () => {
    try {
      const listas = await Promise.all(ORDEM.map((t) => apiAutenticada<Registro[]>(`${base}/${TIPOS[t].rota}`)));
      setOrigens(listas.flatMap((l, i) => l.map((r) => ({ ...r, tipo: ORDEM[i] }))));
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagem(e) });
    }
  }, [base]);
  useEffect(() => {
    carregar();
  }, [carregar]);

  // Nome: registros salvos do tipo escolhido.
  useEffect(() => {
    setEscolhido('');
    setRegistros([]);
    if (!tipo) return;
    apiAutenticada<Registro[]>(`/api/v1/${TIPOS[tipo].rota}`)
      .then(setRegistros)
      .catch(() => setRegistros([]));
  }, [tipo]);

  const agir = async (f: () => Promise<unknown>, ok: string) => {
    try {
      await f();
      setAviso({ tipo: 'ok', texto: ok });
      await carregar();
      return true;
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagem(e) });
      return false;
    }
  };
  const incluir = async (e: FormEvent) => {
    e.preventDefault();
    if (!tipo || !escolhido) return;
    const t = TIPOS[tipo];
    if (await agir(() => apiAutenticada(`${base}/${t.rota}`, { metodo: 'POST', corpo: { [t.campo]: escolhido } }), 'Origem incluída.')) setEscolhido('');
  };
  const ja = new Set(origens?.filter((o) => o.tipo === tipo).map((o) => o.id));

  return (
    <section className="painel gerenciar" aria-label={`Origem de ${nome}`}>
      <div className="titulo-painel">
        <h2>Origem da informação: {nome}</h2>
      </div>
      {aviso && (
        <p className={`aviso ${aviso.tipo}`} role={aviso.tipo === 'erro' ? 'alert' : 'status'}>
          {aviso.texto}
        </p>
      )}
      <ul className="vinculos">
        {origens?.length === 0 && <li>Nenhuma origem registrada.</li>}
        {origens?.map((o) => (
          <li key={`${o.tipo}-${o.id}`}>
            <span>
              {TIPOS[o.tipo].rotulo}: <strong>{o.nome}</strong> — {o.area_nome ?? '—'}, {STATUS[o.status] ?? o.status}
              {o.ativo ? '' : ' (inativo)'}
            </span>
            {editavel && (
              <button
                type="button"
                className="neutro"
                aria-label={`Remover ${o.nome}`}
                onClick={() => agir(() => apiAutenticada(`${base}/${TIPOS[o.tipo].rota}/${encodeURIComponent(o.id)}`, { metodo: 'DELETE' }), 'Origem removida.')}
              >
                Remover
              </button>
            )}
          </li>
        ))}
      </ul>
      {editavel ? (
        <form className="formulario" onSubmit={incluir}>
          <label>
            Tipo
            <select required value={tipo} onChange={(e) => setTipo(e.target.value as Tipo | '')}>
              <option value="">Escolha</option>
              {ORDEM.map((t) => (
                <option key={t} value={t}>
                  {TIPOS[t].rotulo}
                </option>
              ))}
            </select>
          </label>
          <label>
            Nome
            <select required disabled={!tipo} value={escolhido} onChange={(e) => setEscolhido(e.target.value)}>
              <option value="">{tipo ? 'Escolha' : 'Escolha o tipo primeiro'}</option>
              {registros
                .filter((r) => r.ativo !== 0 && !ja.has(r.id))
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nome} ({r.area_nome ?? '—'})
                  </option>
                ))}
            </select>
          </label>
          <div className="acoes">
            <button type="submit">Incluir</button>
          </div>
        </form>
      ) : (
        <p className="ajuda">A origem só muda com a informação em rascunho ou devolvida, por quem pode editá-la.</p>
      )}
    </section>
  );
}
