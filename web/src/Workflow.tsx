import { useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { STATUS } from './Indicadores';

/** Workflow de aprovação (#26): a API decide quem pode cada ação; a tela mostra as ações cabíveis pela situação. */

type Tipo = 'INDICADOR' | 'DADO';
const ROTA: Record<Tipo, string> = { INDICADOR: 'indicador', DADO: 'dado' };
const NOME_TIPO: Record<string, string> = { INDICADOR: 'Indicador', DADO: 'Dado' };

type Evento = { revisao: number; de_status: string | null; para_status: string; comentario: string | null; em: string; pessoa_nome: string };
type ItemFila = { tipo_ativo: Tipo; id: string; nome: string; area_nome: string | null; status: string };

const PENDENCIA: Record<string, string> = {
  dono: 'Dono',
  curador: 'Curador',
  responsavel: 'um responsável',
  dados: 'ao menos um dado',
  criticidade: 'criticidade',
  lgpd: 'classificação LGPD',
};
const MENSAGEM: Record<string, string> = {
  acesso_negado: 'Só o Curador do item submete, e só o Dono do item revisa, devolve ou aprova.',
  quem_submeteu_nao_aprova: 'Quem submeteu não pode aprovar o mesmo item.',
  transicao_invalida: 'Essa ação não vale para a situação atual do item.',
  comentario_obrigatorio: 'Escreva o motivo da devolução.',
  ativo_inativo: 'Item inativo não entra no fluxo.',
};

async function chamar(tipo: Tipo, id: string, acao: string, comentario: string): Promise<string | null> {
  try {
    await apiAutenticada(`/api/v1/workflow/${ROTA[tipo]}/${encodeURIComponent(id)}/${acao}`, { metodo: 'POST', corpo: { comentario } });
    return null;
  } catch (e) {
    if (!(e instanceof ErroApi)) return 'Não foi possível falar com a API.';
    if (e.codigo === 'pendencias_na_submissao') return 'Ainda falta preencher antes de submeter. Veja as pendências no formulário de edição.';
    return MENSAGEM[e.codigo] ?? `Não foi possível concluir (${e.codigo}).`;
  }
}

/** Painel de fluxo de um item: histórico e ações. */
export function FluxoAtivo({ tipo, id, nome, status, aoMudar, fechar }: { tipo: Tipo; id: string; nome: string; status: string; aoMudar: () => void; fechar: () => void }) {
  const [historico, setHistorico] = useState<Evento[]>([]);
  const [comentario, setComentario] = useState('');
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);

  const carregar = useCallback(async () => {
    try {
      setHistorico(await apiAutenticada<Evento[]>(`/api/v1/workflow/${ROTA[tipo]}/${encodeURIComponent(id)}/historico`));
    } catch {
      setAviso({ tipo: 'erro', texto: 'Não foi possível carregar o histórico.' });
    }
  }, [tipo, id]);
  useEffect(() => {
    carregar();
  }, [carregar]);

  const agir = async (acao: string, ok: string) => {
    const erro = await chamar(tipo, id, acao, comentario);
    setAviso(erro ? { tipo: 'erro', texto: erro } : { tipo: 'ok', texto: ok });
    if (!erro) {
      setComentario('');
      aoMudar();
      fechar();
    }
  };

  const emAnalise = status === 'SUBMETIDO' || status === 'EM_REVISAO';
  const editavel = status === 'RASCUNHO' || status === 'DEVOLVIDO';

  return (
    <section className="painel gerenciar" aria-label={`Fluxo de aprovação de ${nome}`}>
      <div className="titulo-painel">
        <h2>
          Fluxo de aprovação: {nome} ({STATUS[status] ?? status})
        </h2>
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
        {historico.length === 0 && <li>Ainda não entrou no fluxo.</li>}
        {historico.map((h) => (
          <li key={`${h.em}-${h.para_status}`}>
            <span>
              <strong>{STATUS[h.para_status] ?? h.para_status}</strong> — {h.pessoa_nome}, {new Date(h.em).toLocaleString('pt-BR')}
              {h.comentario ? `: ${h.comentario}` : ''}
            </span>
          </li>
        ))}
      </ul>
      {(editavel || emAnalise) && (
        <div className="formulario">
          {emAnalise && (
            <label className="largo">
              Comentário {status === 'SUBMETIDO' || status === 'EM_REVISAO' ? '(obrigatório para devolver)' : ''}
              <textarea maxLength={2000} rows={2} value={comentario} onChange={(e) => setComentario(e.target.value)} />
            </label>
          )}
          <div className="acoes">
            {editavel && (
              <button type="button" onClick={() => agir('submeter', 'Submetido para aprovação do Dono.')}>
                Submeter
              </button>
            )}
            {status === 'SUBMETIDO' && (
              <button type="button" className="neutro" onClick={() => agir('iniciar-revisao', 'Revisão iniciada.')}>
                Iniciar revisão
              </button>
            )}
            {emAnalise && (
              <>
                <button type="button" onClick={() => agir('aprovar', 'Aprovado e publicado.')}>
                  Aprovar e publicar
                </button>
                <button type="button" className="neutro" onClick={() => agir('devolver', 'Devolvido ao Curador.')}>
                  Devolver
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

/** Fila do usuário: itens aguardando sua aprovação (Dono) ou devolvidos para ajuste (Curador). */
export function FilaAprovacao() {
  const [fila, setFila] = useState<ItemFila[]>([]);
  const [aberto, setAberto] = useState<ItemFila | null>(null);
  const [erro, setErro] = useState(false);

  const carregar = useCallback(async () => {
    try {
      setFila(await apiAutenticada<ItemFila[]>('/api/v1/workflow/fila'));
      setErro(false);
    } catch {
      setErro(true);
    }
  }, []);
  useEffect(() => {
    carregar();
  }, [carregar]);

  return (
    <section className="painel">
      <h2>Minha fila de aprovação ({fila.length})</h2>
      {erro && (
        <p className="aviso erro" role="alert">
          Não foi possível carregar a fila.
        </p>
      )}
      {aberto && <FluxoAtivo key={aberto.id} tipo={aberto.tipo_ativo} id={aberto.id} nome={aberto.nome} status={aberto.status} aoMudar={carregar} fechar={() => setAberto(null)} />}
      <div className="tabela">
        <table>
          <thead>
            <tr>
              <th>Tipo</th>
              <th>Nome</th>
              <th>Área</th>
              <th>Situação</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {fila.length === 0 && (
              <tr>
                <td colSpan={5}>Nada aguardando você.</td>
              </tr>
            )}
            {fila.map((f) => (
              <tr key={`${f.tipo_ativo}-${f.id}`}>
                <td>{NOME_TIPO[f.tipo_ativo] ?? f.tipo_ativo}</td>
                <td>{f.nome}</td>
                <td>{f.area_nome ?? '—'}</td>
                <td>{STATUS[f.status] ?? f.status}</td>
                <td className="acoes">
                  <button type="button" className="neutro" onClick={() => setAberto(f)}>
                    Abrir
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
