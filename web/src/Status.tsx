import { useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';

/**
 * Status agrupados para a tela (decisão de 08/12/2026): o fluxo de aprovação continua com 5 situações,
 * mas a tela mostra Rascunho, Em validação (Submetido e Em revisão), Devolvido e Validada (Publicado).
 */
export const GRUPO: Record<string, 'RASCUNHO' | 'EM_VALIDACAO' | 'DEVOLVIDO' | 'VALIDADA'> = {
  RASCUNHO: 'RASCUNHO',
  SUBMETIDO: 'EM_VALIDACAO',
  EM_REVISAO: 'EM_VALIDACAO',
  DEVOLVIDO: 'DEVOLVIDO',
  APROVADO: 'VALIDADA',
  PUBLICADO: 'VALIDADA',
};
export const ROTULO_GRUPO: Record<string, string> = {
  RASCUNHO: 'Rascunho',
  EM_VALIDACAO: 'Em validação',
  DEVOLVIDO: 'Devolvido',
  VALIDADA: 'Ativo',
};
/** Etapas do fluxo, para o painel de aprovação e o histórico (onde a diferença importa). */
export const STATUS_FLUXO: Record<string, string> = {
  RASCUNHO: 'Rascunho',
  SUBMETIDO: 'Submetido',
  EM_REVISAO: 'Em revisão',
  DEVOLVIDO: 'Devolvido',
  APROVADO: 'Aprovado',
  PUBLICADO: 'Publicado',
};
const SIMBOLO: Record<string, string> = { RASCUNHO: '–', EM_VALIDACAO: '!', DEVOLVIDO: '↩', VALIDADA: '✓' };

/**
 * Selo de status: o registro é Ativo ou Inativo (decisão de 18/12/2026; não há mais rascunho nem validação).
 * `status` (etapa antiga do fluxo) é aceito só por compatibilidade e não altera o selo.
 */
export function SeloStatus({ inativo }: { status?: string; inativo?: boolean }) {
  return (
    <span className={`selo ${inativo ? 'selo-inativo' : 'selo-validada'}`}>
      <span aria-hidden="true">{inativo ? '–' : '✓'}</span> {inativo ? 'Inativo' : 'Ativo'}
    </span>
  );
}

type TipoRegistro = 'INDICADOR' | 'DADO' | 'SISTEMA' | 'PLANILHA' | 'RELATORIO';
const ROTA_TIPO: Record<TipoRegistro, string> = { INDICADOR: 'indicador', DADO: 'dado', SISTEMA: 'sistema', PLANILHA: 'planilha', RELATORIO: 'dashboard' };

/** Botão Inativar (registro ativo) ou Reativar (inativo). Só deve ser mostrado a quem pode editar o registro; a API confere. */
export function BotaoStatus({ tipo, id, ativo, aoMudar }: { tipo: TipoRegistro; id: string; ativo: boolean; aoMudar: () => void }) {
  const [erro, setErro] = useState<string | null>(null);
  const acionar = async () => {
    if (ativo && !window.confirm('Inativar este registro? Ele deixa de aparecer nas listas padrão e fica indisponível para edição até ser reativado.')) return;
    try {
      await apiAutenticada(`/api/v1/workflow/${ROTA_TIPO[tipo]}/${encodeURIComponent(id)}/${ativo ? 'inativar' : 'reativar'}`, { metodo: 'POST' });
      setErro(null);
      aoMudar();
    } catch (e) {
      setErro(e instanceof ErroApi && e.codigo === 'acesso_negado' ? 'Você não tem permissão para alterar o status deste registro.' : 'Não foi possível alterar o status.');
    }
  };
  return (
    <>
      <button type="button" className="neutro" onClick={acionar}>
        {ativo ? 'Inativar' : 'Reativar'}
      </button>
      {erro && (
        <span className="aviso erro" role="alert">
          {erro}
        </span>
      )}
    </>
  );
}
