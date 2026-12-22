import { ErroApi, apiAutenticada } from './auth';
import { TIPOS, type Tipo } from './OrigemInformacao';

/** Dado ou fonte criados nas janelas do cadastro da informação: só são gravados ao salvar a informação. */
export type DadoRasc = { id: string; nome: string; corpo: Record<string, string>; dono_id: string; curador_id: string; origem: string };
export type FonteRasc = { id: string; tipo: Tipo; nome: string; corpo: Record<string, string>; dados_ids: string[] };
/** Informação nova criada a partir de uma fonte: a origem é a própria fonte, vinculada ao salvar a fonte. */
export type InfoRasc = { id: string; nome: string; corpo: Record<string, unknown>; dados_ids: string[] };
export type Progresso = { mapa: Record<string, string>; feitos: Set<string> };

/** Origem do dado criado dentro da Nova fonte: a própria fonte, definida ao confirmar a fonte. */
export const ESTA_FONTE = 'ESTA_FONTE';
let contador = 0;
export const novoIdRasc = (p: 'd' | 'f' | 'i') => `rasc-${p}-${++contador}`;
export const ehRasc = (id: string) => id.startsWith('rasc-');
export const novoProgresso = (): Progresso => ({ mapa: {}, feitos: new Set() });

export class ErroRasc extends Error {}

const MENSAGEM: Record<string, string> = {
  nome_obrigatorio: 'Informe o nome.',
  area_id_obrigatorio: 'Escolha a área.',
  area_invalida: 'Escolha uma área ativa.',
  nome_duplicado_na_area: 'Já existe um item com esse nome nessa área.',
  acesso_negado: 'Você não tem permissão para cadastrar itens dessa área.',
  pessoa_inelegivel: 'Escolha um responsável ativo da lista.',
  localizacao_invalida: 'Localização deve ser um link (https://...) ou caminho de rede.',
};

const tentar = async <T>(rotulo: string, f: () => Promise<T>): Promise<T> => {
  try {
    return await f();
  } catch (e) {
    const texto = e instanceof ErroApi ? (MENSAGEM[e.codigo] ?? (e.codigo.endsWith('_invalido') ? 'Valor fora da lista.' : `Erro ao salvar (${e.codigo}).`)) : 'Não foi possível falar com a API.';
    throw new ErroRasc(`${rotulo}: ${texto}`);
  }
};

/** Só grava o que a informação realmente usa: dados escolhidos, a fonte de origem e o que depende deles. */
export function usados(fontes: FonteRasc[], dados: DadoRasc[], dadosIds: string[], origem: string) {
  const dU = new Set(dadosIds.filter(ehRasc));
  const fU = new Set<string>();
  const o = origem.split(':')[1];
  if (o && ehRasc(o)) fU.add(o);
  let mudou = true;
  while (mudou) {
    mudou = false;
    for (const f of fontes) {
      if (!fU.has(f.id)) continue;
      for (const d of f.dados_ids) {
        if (!ehRasc(d) || dU.has(d)) continue;
        dU.add(d);
        mudou = true;
      }
    }
    for (const d of dados) {
      if (!dU.has(d.id)) continue;
      const fid = d.origem.split(':')[1];
      if (!fid || !ehRasc(fid) || fU.has(fid)) continue;
      fU.add(fid);
      mudou = true;
    }
  }
  return { fontes: fontes.filter((f) => fU.has(f.id)), dados: dados.filter((d) => dU.has(d.id)) };
}

/** Grava o dado e seus responsáveis (a origem é vinculada à parte). Pula o que já foi feito. */
async function criarDado(d: DadoRasc, p: Progresso) {
  if (!p.mapa[d.id]) {
    const r = await tentar(`Dado "${d.nome}"`, () => apiAutenticada<{ id: string }>('/api/v1/dados', { metodo: 'POST', corpo: { ...d.corpo, ativo: true } }));
    p.mapa[d.id] = r.id;
  }
  const chave = `resp:${d.id}`;
  if (p.feitos.has(chave)) return;
  await tentar(`Responsáveis do dado "${d.nome}"`, async () => {
    const resp = { tipo_ativo: 'DADO', ativo_id: p.mapa[d.id] };
    await apiAutenticada('/api/v1/responsaveis', { metodo: 'POST', corpo: { ...resp, pessoa_id: d.dono_id, papel: 'DONO', substituir: true } });
    await apiAutenticada('/api/v1/responsaveis', { metodo: 'POST', corpo: { ...resp, pessoa_id: d.curador_id, papel: 'CURADOR' } });
  });
  p.feitos.add(chave);
}

/** Grava fontes, depois dados (com responsáveis) e por fim os vínculos entre eles. Pode ser repetida: pula o que já foi feito. */
export async function gravarRascunhos(fontes: FonteRasc[], dados: DadoRasc[], p: Progresso) {
  const real = (x: string) => p.mapa[x] ?? x;
  for (const f of fontes) {
    if (p.mapa[f.id]) continue;
    const r = await tentar(`Fonte "${f.nome}"`, () => apiAutenticada<{ id: string }>(`/api/v1/${TIPOS[f.tipo].rota}`, { metodo: 'POST', corpo: { ...f.corpo, ativo: true } }));
    p.mapa[f.id] = r.id;
  }
  for (const d of dados) await criarDado(d, p);
  const vinculos: [Tipo, string, string][] = [];
  for (const f of fontes) for (const did of f.dados_ids) vinculos.push([f.tipo, f.id, did]);
  for (const d of dados) {
    const [t, fid] = d.origem.split(':');
    if (fid) vinculos.push([t as Tipo, fid, d.id]);
  }
  for (const [t, fid, did] of vinculos) {
    const [rf, rd] = [real(fid), real(did)];
    const chave = `v:${t}:${rf}:${rd}`;
    if (p.feitos.has(chave)) continue;
    await tentar('Vínculo entre fonte e dado', () =>
      apiAutenticada(`/api/v1/${TIPOS[t].rota}/${encodeURIComponent(rf)}/dados`, {
        metodo: 'POST',
        corpo: t === 'SISTEMA' ? { dado_id: rd, papel: 'ORIGEM', fonte_oficial: false } : { dado_id: rd },
      }),
    );
    p.feitos.add(chave);
  }
}

/** Na tela de uma fonte: só entra o que foi escolhido; dados das informações novas também entram nos dados da fonte. */
export function selecionarFonte(dados: DadoRasc[], infos: InfoRasc[], dadosIds: string[], infosIds: string[]) {
  const iU = infos.filter((i) => infosIds.includes(i.id));
  const ids = [...new Set([...dadosIds, ...iU.flatMap((i) => i.dados_ids.filter(ehRasc))])];
  return { dados: dados.filter((d) => ids.includes(d.id)), infos: iU, dados_ids: ids };
}

/**
 * Grava dados e informações novos de uma fonte (a fonte e seus vínculos com eles são gravados pela própria tela da fonte).
 * A informação nasce ligada aos seus dados; a origem (a fonte) é o vínculo que a tela da fonte grava. Pode ser repetida.
 */
export async function gravarRascunhosDaFonte(dados: DadoRasc[], infos: InfoRasc[], p: Progresso) {
  for (const d of dados) await criarDado(d, p);
  for (const i of infos) {
    if (!p.mapa[i.id]) {
      const r = await tentar(`Informação "${i.nome}"`, () => apiAutenticada<{ id: string }>('/api/v1/indicadores', { metodo: 'POST', corpo: { ...i.corpo, ativo: true } }));
      p.mapa[i.id] = r.id;
    }
    for (const did of i.dados_ids) {
      const [ri, rd] = [p.mapa[i.id], p.mapa[did] ?? did];
      const chave = `iv:${ri}:${rd}`;
      if (p.feitos.has(chave)) continue;
      await tentar(`Dados da informação "${i.nome}"`, () => apiAutenticada(`/api/v1/indicadores/${encodeURIComponent(ri)}/dados`, { metodo: 'POST', corpo: { dado_id: rd } }));
      p.feitos.add(chave);
    }
  }
}
