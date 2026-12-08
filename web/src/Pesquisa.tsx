import { useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { type Area, type ItemLista, STATUS } from './Indicadores';
import { useParametroRota } from './navegacao';

/** Pesquisa global, filtros, ficha do ativo e exportação Excel (#24). */

const TIPO: Record<string, string> = {
  INDICADOR: 'Informação',
  DADO: 'Dado',
  SISTEMA: 'Sistema',
  RELATORIO: 'Dashboard',
  PLANILHA: 'Planilha',
  AREA: 'Área',
};
const PAPEL: Record<string, string> = { DONO: 'Dono', CURADOR: 'Curador', TECNICO: 'Técnico', RESPONSAVEL: 'Responsável' };
const RELACAO: Record<string, string> = {
  COMPOSTO_POR: 'composto por',
  CONSUMIDO_POR: 'consumido por',
  EXIBIDO_EM: 'exibido em',
  USA_PLANILHA: 'usa planilha',
  ORIGEM: 'origem',
  DESTINO: 'destino',
  CONSUMO: 'consumo',
  ARMAZENADO_EM: 'armazenado em',
  CONSOME: 'consome',
  LIGADA_A: 'ligada a',
  EXECUTA_EM: 'executa em',
  PERTENCE_A: 'pertence a',
};
/** Campos exibidos na ficha (na ordem) e, quando houver, a lista controlada que dá o rótulo. */
export const CAMPOS: [string, string, string?][] = [
  ['descricao', 'Descrição'],
  ['finalidade', 'Finalidade'],
  ['objetivo', 'Objetivo'],
  ['formula', 'Fórmula'],
  ['area_nome', 'Área'],
  ['tipo', 'Tipo', 'tipo_relatorio'],
  ['categoria', 'Categoria', 'categoria_sistema'],
  ['fabricante', 'Fabricante'],
  ['criticidade', 'Criticidade', 'criticidade'],
  ['lgpd', 'LGPD', 'lgpd'],
  ['confidencialidade', 'Confidencialidade', 'confidencialidade'],
  ['qualidade_percebida', 'Qualidade percebida', 'qualidade'],
  ['confiabilidade', 'Confiabilidade', 'confiabilidade'],
  ['frequencia', 'Frequência', 'frequencia'],
  ['frequencia_atualizacao', 'Frequência de atualização', 'frequencia'],
  ['localizacao', 'Localização'],
  ['freq_recertificacao', 'Recertificação', 'freq_recertificacao'],
  ['proxima_revisao', 'Próxima revisão'],
];

type Resultado = { tipo: string; id: string; nome: string; area_nome: string | null; criticidade: string | null; status: string | null; descricao: string | null };
type Ficha = {
  tipo: string;
  ativo: Record<string, unknown> & { nome: string; status: string };
  responsaveis: { papel: string; pessoa_id: string; nome: string; cargo: string | null }[];
  ligacoes: { relacao: string; sentido: 'SAIDA' | 'ENTRADA'; tipo: string; id: string; nome: string }[];
};

const mensagem = (e: unknown) => (e instanceof ErroApi ? `Erro na pesquisa (${e.codigo}).` : 'Não foi possível falar com a API.');

export function Pesquisa() {
  const termo = useParametroRota('q'); // vindo da busca do topo
  const [filtro, setFiltro] = useState({ q: termo, tipo: '', area_id: '', criticidade: '', status: '' });
  useEffect(() => setFiltro((f) => ({ ...f, q: termo })), [termo]);
  const [resultados, setResultados] = useState<Resultado[]>([]);
  const [limite, setLimite] = useState(200);
  const [areas, setAreas] = useState<Area[]>([]);
  const [itens, setItens] = useState<ItemLista[]>([]);
  const [ficha, setFicha] = useState<Ficha | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const rotulo = (lista: string | undefined, codigo: unknown) =>
    lista ? (itens.find((i) => i.lista === lista && i.codigo === codigo)?.rotulo ?? String(codigo)) : String(codigo);

  const carregar = useCallback(async () => {
    const q = new URLSearchParams(Object.entries(filtro).filter(([, v]) => v.trim()));
    try {
      const r = await apiAutenticada<{ resultados: Resultado[]; limite: number }>(`/api/v1/pesquisa?${q}`);
      setResultados(r.resultados);
      setLimite(r.limite);
      setAviso(null);
    } catch (e) {
      setAviso(mensagem(e));
    }
  }, [filtro]);

  useEffect(() => {
    Promise.all([apiAutenticada<Area[]>('/api/v1/areas'), apiAutenticada<ItemLista[]>('/api/v1/listas')])
      .then(([a, l]) => {
        setAreas(a);
        setItens(l);
      })
      .catch((e) => setAviso(mensagem(e)));
  }, []);
  useEffect(() => {
    const t = setTimeout(carregar, 250); // espera a digitação
    return () => clearTimeout(t);
  }, [carregar]);

  const abrir = async (tipo: string, id: string) => {
    if (tipo === 'AREA') return;
    try {
      setFicha(await apiAutenticada<Ficha>(`/api/v1/pesquisa/ficha/${tipo}/${encodeURIComponent(id)}`));
    } catch (e) {
      setAviso(mensagem(e));
    }
  };

  const exportar = async () => {
    // Carregada só ao exportar, para não pesar a abertura do sistema.
    const { default: writeExcelFile } = await import('write-excel-file/browser');
    const cabecalho = ['Tipo', 'Nome', 'Área', 'Criticidade', 'Situação'].map((value) => ({ value, fontWeight: 'bold' as const }));
    const linhas = resultados.map((r) => [
      { value: TIPO[r.tipo] ?? r.tipo },
      { value: r.nome },
      { value: r.area_nome ?? '' },
      { value: r.criticidade ? rotulo('criticidade', r.criticidade) : '' },
      { value: r.status ? (STATUS[r.status] ?? r.status) : '' },
    ]);
    const data = new Date().toISOString().slice(0, 10);
    await writeExcelFile([cabecalho, ...linhas], { columns: [{ width: 14 }, { width: 50 }, { width: 25 }, { width: 14 }, { width: 14 }] }).toFile(
      `datamap-pesquisa-${data}.xlsx`,
    );
  };

  const seletor = (k: 'tipo' | 'area_id' | 'criticidade' | 'status', titulo: string, opcoes: [string, string][]) => (
    <label>
      {titulo}
      <select value={filtro[k]} onChange={(e) => setFiltro({ ...filtro, [k]: e.target.value })}>
        <option value="">Todos</option>
        {opcoes.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <>
      {aviso && (
        <p className="aviso erro" role="alert">
          {aviso}
        </p>
      )}

      {ficha && (
        <section className="painel" aria-label="Ficha do ativo">
          <h2>
            {TIPO[ficha.tipo]}: {ficha.ativo.nome}
          </h2>
          <p className="ajuda">
            Situação: {STATUS[ficha.ativo.status] ?? ficha.ativo.status}
            {ficha.ativo.ativo ? '' : ' (inativo)'}
          </p>
          <dl>
            {CAMPOS.filter(([k]) => ficha.ativo[k] !== undefined && ficha.ativo[k] !== null && ficha.ativo[k] !== '').map(([k, t, lista]) => (
              <div key={k}>
                <dt>{t}</dt>
                <dd>{rotulo(lista, ficha.ativo[k])}</dd>
              </div>
            ))}
          </dl>
          <h3>Responsáveis</h3>
          {ficha.responsaveis.length === 0 ? (
            <p className="ajuda">Nenhum responsável atribuído.</p>
          ) : (
            <ul>
              {ficha.responsaveis.map((r) => (
                <li key={`${r.papel}-${r.pessoa_id}`}>
                  <strong>{PAPEL[r.papel] ?? r.papel}:</strong> {r.nome}
                  {r.cargo ? ` (${r.cargo})` : ''}
                </li>
              ))}
            </ul>
          )}
          <h3>Ligações</h3>
          {ficha.ligacoes.length === 0 ? (
            <p className="ajuda">Nenhuma ligação registrada.</p>
          ) : (
            <ul>
              {ficha.ligacoes.map((l) => (
                <li key={`${l.sentido}-${l.relacao}-${l.tipo}-${l.id}`}>
                  {l.sentido === 'SAIDA' ? (RELACAO[l.relacao] ?? l.relacao) : `${RELACAO[l.relacao] ?? l.relacao} (de)`} · {TIPO[l.tipo] ?? l.tipo}:{' '}
                  {l.tipo === 'AREA' ? (
                    l.nome
                  ) : (
                    <button type="button" className="link" onClick={() => abrir(l.tipo, l.id)}>
                      {l.nome}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="acoes">
            <button type="button" className="neutro" onClick={() => setFicha(null)}>
              Fechar ficha
            </button>
          </div>
        </section>
      )}

      <div className="formulario">
        <label className="largo">
          Pesquisar
          <input
            type="search"
            placeholder="Nome ou descrição (acentos são opcionais)"
            value={filtro.q}
            onChange={(e) => setFiltro({ ...filtro, q: e.target.value })}
          />
        </label>
        {seletor('tipo', 'Tipo', Object.entries(TIPO).filter(([k]) => k !== 'AREA'))}
        {seletor(
          'area_id',
          'Área',
          areas.map((a) => [a.id, a.nome]),
        )}
        {seletor(
          'criticidade',
          'Criticidade',
          itens.filter((i) => i.lista === 'criticidade').map((i) => [i.codigo, i.rotulo]),
        )}
        {seletor('status', 'Situação', Object.entries(STATUS))}
        <div className="acoes">
          <button type="button" disabled={resultados.length === 0} onClick={exportar}>
            Exportar Excel
          </button>
        </div>
      </div>

      <p className="ajuda">
        {resultados.length} resultado(s){resultados.length >= limite ? ` (mostrando os ${limite} primeiros; refine a pesquisa)` : ''}. A exportação
        leva os resultados exibidos.
      </p>

      <div className="tabela">
        <table>
          <thead>
            <tr>
              <th>Tipo</th>
              <th>Nome</th>
              <th>Área</th>
              <th>Criticidade</th>
              <th>Situação</th>
            </tr>
          </thead>
          <tbody>
            {resultados.length === 0 && (
              <tr>
                <td colSpan={5}>Nenhum ativo encontrado.</td>
              </tr>
            )}
            {resultados.map((r) => (
              <tr key={`${r.tipo}-${r.id}`}>
                <td>{TIPO[r.tipo] ?? r.tipo}</td>
                <td title={r.descricao ?? undefined}>
                  <button type="button" className="link" onClick={() => abrir(r.tipo, r.id)}>
                    {r.nome}
                  </button>
                </td>
                <td>{r.area_nome ?? '—'}</td>
                <td>{r.criticidade ? rotulo('criticidade', r.criticidade) : '—'}</td>
                <td>{r.status ? (STATUS[r.status] ?? r.status) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
