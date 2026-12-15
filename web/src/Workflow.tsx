import { useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { STATUS_FLUXO, SeloStatus } from './Status';
import { CAMPOS } from './Pesquisa';

/**
 * Workflow de aprovação (#26) e revisões/auditoria (#27): a API decide quem pode cada ação;
 * a tela mostra as ações cabíveis pela situação.
 */

type Tipo = 'INDICADOR' | 'DADO' | 'SISTEMA' | 'PLANILHA' | 'RELATORIO';
const ROTA: Record<Tipo, string> = { INDICADOR: 'indicador', DADO: 'dado', SISTEMA: 'sistema', PLANILHA: 'planilha', RELATORIO: 'dashboard' };
const NOME_TIPO: Record<string, string> = { INDICADOR: 'Informação', DADO: 'Dado', SISTEMA: 'Sistema', PLANILHA: 'Planilha', RELATORIO: 'Dashboard' };

type Evento = { revisao: number; de_status: string | null; para_status: string; comentario: string | null; em: string; pessoa_nome: string };
type ItemFila = { tipo_ativo: Tipo; id: string; nome: string; area_nome: string | null; status: string };

const PENDENCIA: Record<string, string> = {
  dono: 'Dono',
  curador: 'Curador',
  responsavel: 'um responsável',
  dados: 'ao menos um dado',
  criticidade: 'criticidade',
  lgpd: 'classificação LGPD',
  tecnico: 'Responsável Técnico',
  localizacao: 'localização',
  fonte: 'ao menos uma fonte (sistema ou planilha)',
  plataforma: 'plataforma',
};
const MENSAGEM: Record<string, string> = {
  acesso_negado: 'Só o Curador do item submete; só o Dono revisa, devolve, aprova ou confirma a revisão periódica; Curador ou Dono abrem nova revisão.',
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
export function FluxoAtivo({ tipo, id, nome, status, aoMudar, fechar }: { tipo: Tipo; id: string; nome: string; status: string; aoMudar: () => void; fechar?: () => void }) {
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
      fechar?.();
    }
  };

  const emAnalise = status === 'SUBMETIDO' || status === 'EM_REVISAO';
  const editavel = status === 'RASCUNHO' || status === 'DEVOLVIDO';
  const publicado = status === 'PUBLICADO';

  return (
    <section className="painel gerenciar" aria-label={`Fluxo de aprovação de ${nome}`}>
      <div className="titulo-painel">
        <h2>
          Fluxo de aprovação: {nome} ({STATUS_FLUXO[status] ?? status})
        </h2>
        {fechar && (
          <button type="button" className="neutro" onClick={fechar}>
            Fechar
          </button>
        )}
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
              Rev. {h.revisao}: <strong>{STATUS_FLUXO[h.para_status] ?? h.para_status}</strong> — {h.pessoa_nome}, {new Date(h.em).toLocaleString('pt-BR')}
              {h.comentario ? `: ${h.comentario}` : ''}
            </span>
          </li>
        ))}
      </ul>
      {(editavel || emAnalise || publicado) && (
        <div className="formulario">
          {(emAnalise || publicado) && (
            <label className="largo">
              Comentário {emAnalise ? '(obrigatório para devolver)' : '(opcional: motivo da nova revisão ou observação da confirmação)'}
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
            {publicado && (
              <>
                <button type="button" onClick={() => agir('confirmar-revisao', 'Revisão periódica confirmada; próxima revisão recalculada.')}>
                  Confirmar revisão sem alterações
                </button>
                <button type="button" className="neutro" onClick={() => agir('nova-revisao', 'Nova revisão aberta: o item voltou a Rascunho para edição.')}>
                  Abrir nova revisão
                </button>
              </>
            )}
          </div>
        </div>
      )}
      <RevisoesPublicadas tipo={tipo} id={id} />
      <AuditoriaAtivo tipo={tipo} id={id} />
    </section>
  );
}

type Revisao = { numero: number; criado_em: string; pessoa_nome: string | null };
const ROTULO_CAMPO: Record<string, string> = {
  nome: 'Nome',
  area_id: 'Área',
  status: 'Situação',
  revisao: 'Revisão',
  ativo: 'Ativo',
  comentario: 'Comentário',
  responsaveis: 'Responsáveis',
  removido: 'Removido',
  dado_id: 'Dado',
  indicador_id: 'Informação',
  tipo_consumo: 'Tipo de consumo',
  ...Object.fromEntries(CAMPOS.map(([k, t]) => [k, t])),
};
const valor = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** Versões publicadas (snapshots imutáveis); qualquer usuário consulta. */
function RevisoesPublicadas({ tipo, id }: { tipo: Tipo; id: string }) {
  const base = `/api/v1/workflow/${ROTA[tipo]}/${encodeURIComponent(id)}/revisoes`;
  const [revisoes, setRevisoes] = useState<Revisao[]>([]);
  const [aberta, setAberta] = useState<{ numero: number; item: Record<string, unknown> } | null>(null);
  useEffect(() => {
    apiAutenticada<Revisao[]>(base)
      .then(setRevisoes)
      .catch(() => setRevisoes([]));
  }, [base]);
  const abrir = async (numero: number) => {
    if (aberta?.numero === numero) return setAberta(null);
    const r = await apiAutenticada<{ snapshot: { item: Record<string, unknown> } }>(`${base}/${numero}`).catch(() => null);
    if (r) setAberta({ numero, item: r.snapshot.item });
  };
  if (!revisoes.length) return null;
  return (
    <>
      <h3>Versões publicadas</h3>
      <ul className="vinculos">
        {revisoes.map((r) => (
          <li key={r.numero}>
            <span>
              Rev. {r.numero} — aprovada por {r.pessoa_nome ?? '—'}, {new Date(r.criado_em).toLocaleString('pt-BR')}
            </span>
            <button type="button" className="link" onClick={() => abrir(r.numero)} aria-expanded={aberta?.numero === r.numero}>
              {aberta?.numero === r.numero ? 'Ocultar' : 'Ver versão'}
            </button>
          </li>
        ))}
      </ul>
      {aberta && (
        <dl aria-label={`Versão publicada ${aberta.numero}`}>
          {['nome', ...CAMPOS.map(([k]) => k)]
            .filter((k) => aberta.item[k] !== undefined && aberta.item[k] !== null && aberta.item[k] !== '')
            .map((k) => (
              <div key={k}>
                <dt>{ROTULO_CAMPO[k] ?? k}</dt>
                <dd>{valor(aberta.item[k])}</dd>
              </div>
            ))}
        </dl>
      )}
    </>
  );
}

type RegistroAuditoria = { em: string; acao: string; objeto: string; pessoa_nome: string | null; mudancas: { campo: string; antes: unknown; depois: unknown }[] };
const ACAO: Record<string, string> = {
  INCLUSAO: 'Inclusão',
  ALTERACAO: 'Alteração',
  EXCLUSAO: 'Exclusão',
  SUBMISSAO: 'Submissão',
  DEVOLUCAO: 'Devolução',
  APROVACAO: 'Aprovação',
  PUBLICACAO: 'Publicação',
  IMPORTACAO: 'Importação',
};
const OBJETO: Record<string, string> = {
  INDICADOR_DADO: 'vínculo informação ↔ dado',
  INDICADOR_CONSUMIDOR: 'área consumidora',
  DADO_SISTEMA: 'vínculo dado ↔ sistema',
  SISTEMA_MODULO: 'módulo do sistema',
  DADO_PLANILHA: 'vínculo dado ↔ planilha',
  INDICADOR_PLANILHA: 'vínculo informação ↔ planilha',
  PLANILHA_SISTEMA: 'vínculo planilha ↔ sistema',
  INDICADOR_RELATORIO: 'vínculo informação ↔ dashboard',
  RELATORIO_DADO: 'vínculo dashboard ↔ dado',
};

/** Auditoria detalhada: só aparece para quem a API autoriza (responsáveis, Admin, Segurança/Privacidade). */
function AuditoriaAtivo({ tipo, id }: { tipo: Tipo; id: string }) {
  const [registros, setRegistros] = useState<RegistroAuditoria[] | null>(null);
  useEffect(() => {
    apiAutenticada<RegistroAuditoria[]>(`/api/v1/workflow/${ROTA[tipo]}/${encodeURIComponent(id)}/auditoria`)
      .then(setRegistros)
      .catch(() => setRegistros(null));
  }, [tipo, id]);
  if (!registros) return null;
  return (
    <details>
      <summary>Auditoria de alterações ({registros.length})</summary>
      <ul className="vinculos">
        {registros.map((a, i) => (
          <li key={`${a.em}-${i}`}>
            <span>
              <strong>{ACAO[a.acao] ?? a.acao}</strong>
              {OBJETO[a.objeto] ? ` (${OBJETO[a.objeto]})` : ''} — {a.pessoa_nome ?? '—'}, {new Date(a.em).toLocaleString('pt-BR')}
              {a.mudancas.length > 0 && (
                <>
                  <br />
                  {a.mudancas.map((m) => `${ROTULO_CAMPO[m.campo] ?? m.campo}: ${valor(m.antes)} → ${valor(m.depois)}`).join('; ')}
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
    </details>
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
                <td>
                  <SeloStatus status={f.status} />
                </td>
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
