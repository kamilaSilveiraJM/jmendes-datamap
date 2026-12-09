import { useCallback, useEffect, useRef, useState } from 'react';
import { apiAutenticada } from './auth';
import { Icone } from './Icone';

/** Avisos do sino (Etapa 11): só dentro do DataMap; e-mail fica para depois (AV-14). */
type Aviso = { motivo: string; tipo_ativo: string; id: string; nome: string; proxima_revisao?: string };
type Notificacoes = { total: number; lembrete_dias: number; itens: Aviso[] };

const MOTIVO: Record<string, string> = {
  REVISAO_VENCIDA: 'Revisão vencida',
  REVISAO_A_VENCER: 'Revisão a vencer',
  APROVACAO: 'Aguardando aprovação',
  DEVOLVIDO: 'Devolvido para ajuste',
};
const TIPO: Record<string, string> = { INDICADOR: 'Informação', DADO: 'Dado', SISTEMA: 'Sistema', PLANILHA: 'Planilha', RELATORIO: 'Dashboard' };

/** Informação abre no detalhe; os demais tipos abrem pela Pesquisa (ficha do ativo). */
const link = (a: Aviso) =>
  a.tipo_ativo === 'INDICADOR' ? `#/informacoes?id=${encodeURIComponent(a.id)}&secao=fluxo` : `#/pesquisa?q=${encodeURIComponent(a.nome)}`;

const data = (d?: string) => (d ? new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR') : '');

export function Sino() {
  const [dados, setDados] = useState<Notificacoes | null>(null);
  const [aberto, setAberto] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);

  const carregar = useCallback(() => {
    apiAutenticada<Notificacoes>('/api/v1/workflow/notificacoes')
      .then(setDados)
      .catch(() => setDados(null));
  }, []);

  // Recarrega ao trocar de tela (ações do fluxo mudam a fila) e fecha ao clicar fora.
  useEffect(() => {
    carregar();
    const aoNavegar = () => {
      setAberto(false);
      carregar();
    };
    const aoClicar = (e: MouseEvent) => {
      if (caixa.current && !caixa.current.contains(e.target as Node)) setAberto(false);
    };
    window.addEventListener('hashchange', aoNavegar);
    document.addEventListener('mousedown', aoClicar);
    return () => {
      window.removeEventListener('hashchange', aoNavegar);
      document.removeEventListener('mousedown', aoClicar);
    };
  }, [carregar]);

  const total = dados?.total ?? 0;
  return (
    <div className="sino" ref={caixa}>
      <button
        type="button"
        className="neutro botao-sino"
        aria-expanded={aberto}
        aria-label={total ? `Avisos: ${total}` : 'Avisos: nenhum'}
        onClick={() => {
          if (!aberto) carregar();
          setAberto(!aberto);
        }}
      >
        <Icone nome="sino" tamanho={18} />
        {total > 0 && <span className="contador">{total > 99 ? '99+' : total}</span>}
      </button>
      {aberto && (
        <section className="painel-sino" aria-label="Avisos">
          {!dados || dados.itens.length === 0 ? (
            <p>Nenhum aviso no momento.</p>
          ) : (
            <ul>
              {dados.itens.map((a) => (
                <li key={`${a.motivo}-${a.tipo_ativo}-${a.id}`}>
                  <a href={link(a)}>
                    <strong>{MOTIVO[a.motivo] ?? a.motivo}</strong>
                    <span>
                      {TIPO[a.tipo_ativo] ?? a.tipo_ativo}: {a.nome}
                      {a.proxima_revisao ? ` — ${data(a.proxima_revisao)}` : ''}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
          {dados && <p className="ajuda">Revisões aparecem a partir de {dados.lembrete_dias} dias antes do vencimento.</p>}
        </section>
      )}
    </div>
  );
}
