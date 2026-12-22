import { useRef, useState } from 'react';
import type { OpcaoMais } from './MaisLista';
import { NovaInformacaoModal } from './NovaInformacaoModal';
import { NovoDadoModal } from './NovoDadoModal';
import type { Perfil } from './Indicadores';
import { type DadoRasc, ESTA_FONTE, type InfoRasc, type Progresso, gravarRascunhosDaFonte, novoProgresso, selecionarFonte } from './rascunhos';

/** Dados e informações novos criados na tela de uma fonte (Sistema, Planilha ou Dashboard): gravados só ao salvar a fonte. */
export function useRascunhosFonte() {
  const [dados, setDados] = useState<DadoRasc[]>([]);
  const [infos, setInfos] = useState<InfoRasc[]>([]);
  const progresso = useRef<Progresso>(novoProgresso());
  const possui = dados.length > 0 || infos.length > 0;
  const limpar = () => {
    setDados([]);
    setInfos([]);
    progresso.current = novoProgresso();
  };
  /** Grava o que foi escolhido e devolve os ids reais para a tela da fonte vincular. */
  const gravar = async (dadosIds: string[], infosIds: string[]) => {
    const u = selecionarFonte(dados, infos, dadosIds, infosIds);
    await gravarRascunhosDaFonte(u.dados, u.infos, progresso.current);
    const real = (x: string) => progresso.current.mapa[x] ?? x;
    return { dados_ids: u.dados_ids.map(real), indicadores_ids: infosIds.map(real) };
  };
  const opcoesDados = (base: OpcaoMais[]) => [...base, ...dados.map((d) => ({ id: d.id, nome: `${d.nome} (novo)` }))];
  const opcoesInfos = (base: OpcaoMais[]) => [...base, ...infos.map((i) => ({ id: i.id, nome: `${i.nome} (nova)` }))];
  const confirmarDescarte = () => !possui || window.confirm('Descartar os itens novos não salvos?');
  return { dados, infos, setDados, setInfos, possui, limpar, gravar, opcoesDados, opcoesInfos, confirmarDescarte };
}

export type Rascunhos = ReturnType<typeof useRascunhosFonte>;
export type JanelaNova = 'dado' | 'info' | null;

/** Janelas de Novo dado e Nova informação abertas a partir de uma fonte; a origem fica fixa na própria fonte. */
export function JanelasNovasFonte({
  aberta,
  aoFechar,
  rasc,
  perfis,
  areaInicial,
  dadosOpcoes,
  dadosIds,
  aoAdicionarDado,
  aoAdicionarInfo,
}: {
  aberta: JanelaNova;
  aoFechar: () => void;
  rasc: Rascunhos;
  perfis: Perfil[];
  areaInicial: string;
  dadosOpcoes: OpcaoMais[]; // dados já cadastrados
  dadosIds: string[]; // dados atualmente vinculados à fonte
  aoAdicionarDado: (id: string) => void;
  aoAdicionarInfo: (id: string) => void;
}) {
  const origem = 'Esta fonte (vinculada ao salvar a fonte)';
  const novosNoForm = rasc.dados.filter((d) => dadosIds.includes(d.id)).map((d) => ({ id: d.id, nome: `${d.nome} (novo)` }));
  return (
    <>
      {aberta === 'dado' && (
        <NovoDadoModal
          perfis={perfis}
          areaInicial={areaInicial}
          origemFixa={origem}
          aoFechar={aoFechar}
          aoCriar={(d) => {
            rasc.setDados((x) => [...x, { ...d, origem: ESTA_FONTE }]);
            aoAdicionarDado(d.id);
            aoFechar();
          }}
        />
      )}
      {aberta === 'info' && (
        <NovaInformacaoModal
          perfis={perfis}
          areaInicial={areaInicial}
          dadosOpcoes={[...dadosOpcoes, ...novosNoForm]}
          origemFixa={origem}
          aoFechar={aoFechar}
          aoCriar={(i) => {
            rasc.setInfos((x) => [...x, i]);
            aoAdicionarInfo(i.id);
            aoFechar();
          }}
        />
      )}
    </>
  );
}
