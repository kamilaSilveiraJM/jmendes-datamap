import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { STATUS } from './Indicadores';

/**
 * Vínculo Dado ↔ Sistema (#20, RF-SIS-002): papel do sistema (origem, destino, consumo) e fonte oficial.
 * O mesmo painel serve aos dois lados: na tela de Dados lista os sistemas; na de Sistemas, os dados.
 */

export const PAPEL_SISTEMA: Record<string, string> = { ORIGEM: 'Origem', DESTINO: 'Destino', CONSUMO: 'Consumo' };

type Lado = 'DADO' | 'SISTEMA';
type Vinculo = {
  dado_id: string;
  sistema_id: string;
  papel: string;
  fonte_oficial: number;
  conflito_fonte_oficial: number;
  nome: string;
  area_nome: string | null;
  status: string;
  ativo: number;
};
type Opcao = { id: string; nome: string; area_nome: string | null };

const MENSAGEM: Record<string, string> = {
  vinculo_ja_existe: 'Esse vínculo com esse papel já existe.',
  dado_invalido: 'Escolha um dado ativo.',
  sistema_invalido: 'Escolha um sistema ativo.',
  dado_em_fluxo: 'Dado em aprovação ou publicado: abra nova revisão para mudar os vínculos.',
  sistema_em_fluxo: 'Sistema em aprovação ou publicado: abra nova revisão para mudar os vínculos.',
  acesso_negado: 'Você não tem permissão para alterar este item.',
};
const mensagem = (e: unknown) => (e instanceof ErroApi ? (MENSAGEM[e.codigo] ?? `Erro ao salvar (${e.codigo}).`) : 'Não foi possível falar com a API.');

export function VinculosDadoSistema({ lado, id, nome, editavel, fechar }: { lado: Lado; id: string; nome: string; editavel: boolean; fechar: () => void }) {
  const doDado = lado === 'DADO';
  const base = doDado ? `/api/v1/dados/${id}/sistemas` : `/api/v1/sistemas/${id}/dados`;
  const outro = doDado ? 'sistema' : 'dado';
  const [itens, setItens] = useState<Vinculo[] | null>(null);
  const [opcoes, setOpcoes] = useState<Opcao[]>([]);
  const [novo, setNovo] = useState({ outro_id: '', papel: 'ORIGEM', fonte_oficial: false });
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);

  const carregar = useCallback(async () => {
    try {
      setItens(await apiAutenticada<Vinculo[]>(base));
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagem(e) });
    }
  }, [base]);

  useEffect(() => {
    carregar();
    if (editavel)
      apiAutenticada<Opcao[]>(doDado ? '/api/v1/sistemas' : '/api/v1/dados')
        .then(setOpcoes)
        .catch(() => setOpcoes([]));
  }, [carregar, editavel, doDado]);

  const chave = (v: Vinculo) => `${base}/${encodeURIComponent(doDado ? v.sistema_id : v.dado_id)}/${v.papel}`;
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
    if (!novo.outro_id) return;
    agir(
      () => apiAutenticada(base, { metodo: 'POST', corpo: { [`${outro}_id`]: novo.outro_id, papel: novo.papel, fonte_oficial: novo.fonte_oficial } }),
      'Vínculo incluído.',
    ).then(() => setNovo({ ...novo, outro_id: '', fonte_oficial: false }));
  };

  const conflito = itens?.some((v) => v.conflito_fonte_oficial);

  return (
    <section className="painel gerenciar" aria-label={doDado ? `Sistemas do dado ${nome}` : `Dados do sistema ${nome}`}>
      <div className="titulo-painel">
        <h2>
          {doDado ? 'Sistemas do dado' : 'Dados do sistema'}: {nome}
        </h2>
        {itens && itens.length > 0 && (
          <a href={doDado ? `#/sistemas?dado_id=${id}` : `#/dados?sistema_id=${id}`}>{doDado ? 'Abrir na tela de Sistemas' : 'Abrir na tela de Dados'}</a>
        )}
        <button type="button" className="neutro" onClick={fechar}>
          Fechar
        </button>
      </div>
      {aviso && (
        <p className={`aviso ${aviso.tipo}`} role={aviso.tipo === 'erro' ? 'alert' : 'status'}>
          {aviso.texto}
        </p>
      )}
      {conflito && (
        <p className="aviso erro" role="alert">
          Conflito de fonte oficial: {doDado ? 'mais de um sistema está marcado' : 'há dado com mais de um sistema marcado'} como fonte oficial. Combine com o Dono
          qual é a fonte oficial e desmarque as demais.
        </p>
      )}
      <ul className="vinculos">
        {itens?.length === 0 && <li>{doDado ? 'Nenhum sistema vinculado.' : 'Nenhum dado vinculado.'}</li>}
        {itens?.map((v) => (
          <li key={`${v.dado_id}-${v.sistema_id}-${v.papel}`}>
            <span>
              <strong>{v.nome}</strong> — {PAPEL_SISTEMA[v.papel] ?? v.papel}
              {v.fonte_oficial ? ', fonte oficial' : ''}
              {v.conflito_fonte_oficial ? ' (conflito)' : ''} · {v.area_nome ?? '—'}, {STATUS[v.status] ?? v.status}
              {v.ativo ? '' : ' (inativo)'}
            </span>
            {editavel && (
              <span className="acoes">
                <button
                  type="button"
                  className="neutro"
                  onClick={() =>
                    agir(
                      () => apiAutenticada(chave(v), { metodo: 'PUT', corpo: { fonte_oficial: !v.fonte_oficial } }),
                      v.fonte_oficial ? 'Fonte oficial desmarcada.' : 'Marcado como fonte oficial.',
                    )
                  }
                >
                  {v.fonte_oficial ? 'Desmarcar fonte oficial' : 'Marcar fonte oficial'}
                </button>
                <button type="button" className="neutro" onClick={() => agir(() => apiAutenticada(chave(v), { metodo: 'DELETE' }), 'Vínculo removido.')}>
                  Remover
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {editavel ? (
        <form className="formulario" onSubmit={incluir}>
          <label>
            {doDado ? 'Sistema' : 'Dado'}
            <select required value={novo.outro_id} onChange={(e) => setNovo({ ...novo, outro_id: e.target.value })}>
              <option value="">Escolha</option>
              {opcoes.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.nome} ({o.area_nome ?? '—'})
                </option>
              ))}
            </select>
          </label>
          <label>
            Papel do sistema
            <select value={novo.papel} onChange={(e) => setNovo({ ...novo, papel: e.target.value })}>
              {Object.entries(PAPEL_SISTEMA).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="marcar">
            <input type="checkbox" checked={novo.fonte_oficial} onChange={(e) => setNovo({ ...novo, fonte_oficial: e.target.checked })} />
            Fonte oficial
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
