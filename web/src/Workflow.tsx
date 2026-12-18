import { useCallback, useEffect, useState } from 'react';
import { apiAutenticada } from './auth';
import { STATUS_FLUXO } from './Status';
import { CAMPOS } from './Pesquisa';

/**
 * Histórico, revisão periódica e auditoria (#27). A aprovação por etapas foi retirada em 18/12/2026:
 * todo registro nasce Ativo. A API decide quem pode cada ação.
 */

type Tipo = 'INDICADOR' | 'DADO' | 'SISTEMA' | 'PLANILHA' | 'RELATORIO';
const ROTA: Record<Tipo, string> = { INDICADOR: 'indicador', DADO: 'dado', SISTEMA: 'sistema', PLANILHA: 'planilha', RELATORIO: 'dashboard' };

type Evento = { revisao: number; de_status: string | null; para_status: string; comentario: string | null; em: string; pessoa_nome: string };

/** Painel de fluxo de um item: histórico e ações. */
export function FluxoAtivo({ tipo, id, nome, fechar }: { tipo: Tipo; id: string; nome: string; status?: string; aoMudar?: () => void; fechar?: () => void }) {
  const [historico, setHistorico] = useState<Evento[]>([]);
  const [aviso, setAviso] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try {
      setHistorico(await apiAutenticada<Evento[]>(`/api/v1/workflow/${ROTA[tipo]}/${encodeURIComponent(id)}/historico`));
    } catch {
      setAviso('Não foi possível carregar o histórico.');
    }
  }, [tipo, id]);
  useEffect(() => {
    carregar();
  }, [carregar]);

  return (
    <section className="painel gerenciar" aria-label={`Histórico de ${nome}`}>
      <div className="titulo-painel">
        <h2>Histórico e auditoria: {nome}</h2>
        {fechar && (
          <button type="button" className="neutro" onClick={fechar}>
            Fechar
          </button>
        )}
      </div>
      {aviso && (
        <p className="aviso erro" role="alert">
          {aviso}
        </p>
      )}
      {historico.length > 0 && (
        <ul className="vinculos">
          {historico.map((h) => (
            <li key={`${h.em}-${h.para_status}`}>
              <span>
                Rev. {h.revisao}: <strong>{STATUS_FLUXO[h.para_status] ?? h.para_status}</strong> — {h.pessoa_nome}, {new Date(h.em).toLocaleString('pt-BR')}
                {h.comentario ? `: ${h.comentario}` : ''}
              </span>
            </li>
          ))}
        </ul>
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
