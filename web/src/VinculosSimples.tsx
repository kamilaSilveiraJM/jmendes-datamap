import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { STATUS } from './Indicadores';

/**
 * Vínculo simples entre dois tipos: Planilha ↔ Dado, Informação e Sistema (#23); Dashboard ↔ Informação e Dado (#22).
 * Serve aos dois lados: `de` é o item aberto; `para` é o tipo do vizinho.
 */

export type Tipo = 'INDICADOR' | 'DADO' | 'SISTEMA' | 'PLANILHA' | 'RELATORIO';
const ROTA: Record<Tipo, string> = { INDICADOR: 'indicadores', DADO: 'dados', SISTEMA: 'sistemas', PLANILHA: 'planilhas', RELATORIO: 'dashboards' };
const CAMPO: Record<Tipo, string> = { INDICADOR: 'indicador_id', DADO: 'dado_id', SISTEMA: 'sistema_id', PLANILHA: 'planilha_id', RELATORIO: 'relatorio_id' };
/** Rótulos no singular e no plural. */
const NOME: Record<Tipo, [string, string]> = {
  INDICADOR: ['Informação', 'Informações'],
  DADO: ['Dado', 'Dados'],
  SISTEMA: ['Sistema', 'Sistemas'],
  PLANILHA: ['Planilha', 'Planilhas'],
  RELATORIO: ['Dashboard', 'Dashboards'],
};

/** Complemento do título do painel, pelo tipo do item aberto. */
const DO_ITEM: Record<Tipo, string> = { INDICADOR: 'da informação', DADO: 'do dado', SISTEMA: 'do sistema', PLANILHA: 'da planilha', RELATORIO: 'do dashboard' };

type Vizinho = { id: string; nome: string; area_nome: string | null; status: string; ativo: number };

const MENSAGEM: Record<string, string> = {
  vinculo_ja_existe: 'Esse vínculo já existe.',
  acesso_negado: 'Você não tem permissão para alterar este item.',
  indicador_em_fluxo: 'Item em aprovação ou publicado: abra nova revisão para mudar os vínculos.',
  dado_em_fluxo: 'Item em aprovação ou publicado: abra nova revisão para mudar os vínculos.',
  sistema_em_fluxo: 'Item em aprovação ou publicado: abra nova revisão para mudar os vínculos.',
  planilha_em_fluxo: 'Item em aprovação ou publicado: abra nova revisão para mudar os vínculos.',
  dashboard_em_fluxo: 'Item em aprovação ou publicado: abra nova revisão para mudar os vínculos.',
};
const mensagem = (e: unknown) =>
  e instanceof ErroApi
    ? (MENSAGEM[e.codigo] ?? (e.codigo.endsWith('_invalido') ? 'Escolha um item ativo.' : `Erro ao salvar (${e.codigo}).`))
    : 'Não foi possível falar com a API.';

export function VinculosSimples({
  de,
  id,
  nome,
  para,
  editavel,
  fechar,
}: { de: Tipo; id: string; nome: string; para: Tipo; editavel: boolean; fechar: () => void }) {
  const base = `/api/v1/${ROTA[de]}/${encodeURIComponent(id)}/${ROTA[para]}`;
  const [itens, setItens] = useState<Vizinho[] | null>(null);
  const [opcoes, setOpcoes] = useState<Vizinho[]>([]);
  const [escolhido, setEscolhido] = useState('');
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);

  const carregar = useCallback(async () => {
    try {
      setItens(await apiAutenticada<Vizinho[]>(base));
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagem(e) });
    }
  }, [base]);

  useEffect(() => {
    carregar();
    if (editavel)
      apiAutenticada<Vizinho[]>(`/api/v1/${ROTA[para]}`)
        .then(setOpcoes)
        .catch(() => setOpcoes([]));
  }, [carregar, editavel, para]);

  const agir = async (f: () => Promise<unknown>, ok: string) => {
    try {
      await f();
      setAviso({ tipo: 'ok', texto: ok });
      await carregar();
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagem(e) });
    }
  };
  const incluir = (e: FormEvent) => {
    e.preventDefault();
    if (!escolhido) return;
    agir(() => apiAutenticada(base, { metodo: 'POST', corpo: { [CAMPO[para]]: escolhido } }), 'Vínculo incluído.').then(() => setEscolhido(''));
  };
  const ja = new Set(itens?.map((i) => i.id));

  return (
    <section className="painel gerenciar" aria-label={`${NOME[para][1]} de ${nome}`}>
      <div className="titulo-painel">
        <h2>
          {NOME[para][1]} {DO_ITEM[de]}: {nome}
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
        {itens?.length === 0 && <li>Nenhum vínculo.</li>}
        {itens?.map((v) => (
          <li key={v.id}>
            <span>
              <strong>{v.nome}</strong> — {v.area_nome ?? '—'}, {STATUS[v.status] ?? v.status}
              {v.ativo ? '' : ' (inativo)'}
            </span>
            {editavel && (
              <button
                type="button"
                className="neutro"
                aria-label={`Remover ${v.nome}`}
                onClick={() => agir(() => apiAutenticada(`${base}/${encodeURIComponent(v.id)}`, { metodo: 'DELETE' }), 'Vínculo removido.')}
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
            {NOME[para][0]}
            <select required value={escolhido} onChange={(e) => setEscolhido(e.target.value)}>
              <option value="">Escolha</option>
              {opcoes
                .filter((o) => !ja.has(o.id))
                .map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.nome} ({o.area_nome ?? '—'})
                  </option>
                ))}
            </select>
          </label>
          <div className="acoes">
            <button type="submit">Vincular</button>
          </div>
        </form>
      ) : (
        <p className="ajuda">Vínculos só mudam com o item em rascunho ou devolvido, por quem pode editá-lo.</p>
      )}
    </section>
  );
}
