import { useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import type { Area, ItemLista } from './Indicadores';
import { BlocoLista, Paginacao, usePaginacao } from './Lista';
import { ROTULO_GRUPO, SeloStatus } from './Status';

type Consumo = {
  consumidor_tipo: 'AREA' | 'EQUIPE';
  consumidor_id: string;
  consumidor_nome: string;
  equipe_tipo: string | null;
  indicador_id: string;
  informacao_nome: string;
  informacao_area_nome: string | null;
  status: string;
  finalidade: string | null;
  forma_consumo: string | null;
  tipo_consumo: string | null;
  frequencia: string | null;
};

const VAZIO = { q: '', informacao: '', consumidor_tipo: '', forma_consumo: '', area_id: '', status: '' };

/**
 * Consumidores (Etapa 9): quem usa cada informação (área ou equipe/grupo), para qual finalidade e de que forma.
 * O cadastro fica no detalhe da informação, seção Consumidores.
 */
export function ConsumidoresLista() {
  const [lista, setLista] = useState<Consumo[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [formas, setFormas] = useState<ItemLista[]>([]);
  const [filtro, setFiltro] = useState(VAZIO);
  const [erro, setErro] = useState<string | null>(null);
  const pag = usePaginacao(lista);

  const carregar = useCallback(async () => {
    const q = new URLSearchParams(Object.entries(filtro).filter(([, v]) => v.trim()));
    try {
      setLista(await apiAutenticada<Consumo[]>(`/api/v1/consumidores?${q}`));
      setErro(null);
    } catch (e) {
      setErro(e instanceof ErroApi ? `Erro ao carregar (${e.codigo}).` : 'Não foi possível falar com a API.');
    }
  }, [filtro]);
  useEffect(() => {
    Promise.all([apiAutenticada<Area[]>('/api/v1/areas'), apiAutenticada<ItemLista[]>('/api/v1/listas')])
      .then(([a, l]) => {
        setAreas(a);
        setFormas(l.filter((i) => i.lista === 'forma_consumo'));
      })
      .catch(() => setAreas([]));
  }, []);
  useEffect(() => {
    const t = setTimeout(carregar, 250);
    return () => clearTimeout(t);
  }, [carregar]);

  const forma = (c: string | null) => (c ? (formas.find((f) => f.codigo === c)?.rotulo ?? c) : '—');
  const selecao = (k: keyof typeof VAZIO, titulo: string, opcoes: [string, string][], todos = 'Todos') => (
    <label>
      {titulo}
      <select value={filtro[k]} onChange={(e) => setFiltro({ ...filtro, [k]: e.target.value })}>
        <option value="">{todos}</option>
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
      <p className="aviso info">
        Consumir uma informação não dá permissão de edição nem responsabilidade sobre ela. Para incluir ou alterar um consumidor, abra a informação e use a seção
        Consumidores.
      </p>
      {erro && (
        <p className="aviso erro" role="alert">
          {erro}
        </p>
      )}
      <div className="barra-filtros">
        <label>
          Consumidor
          <input type="search" placeholder="Área, equipe ou grupo" value={filtro.q} onChange={(e) => setFiltro({ ...filtro, q: e.target.value })} />
        </label>
        <label>
          Informação
          <input
            type="search"
            placeholder="Nome da informação"
            value={filtro.informacao}
            onChange={(e) => setFiltro({ ...filtro, informacao: e.target.value })}
          />
        </label>
        {selecao('consumidor_tipo', 'Tipo de consumidor', [
          ['AREA', 'Área'],
          ['EQUIPE', 'Equipe ou grupo'],
        ])}
        {selecao(
          'forma_consumo',
          'Forma de consumo',
          formas.map((f) => [f.codigo, f.rotulo]),
          'Todas',
        )}
        {selecao(
          'area_id',
          'Área responsável',
          areas.map((a) => [a.id, a.nome]),
          'Todas as áreas',
        )}
        {selecao('status', 'Status da informação', Object.entries(ROTULO_GRUPO))}
        <button type="button" className="neutro" onClick={() => setFiltro(VAZIO)}>
          Limpar filtros
        </button>
      </div>

      <BlocoLista icone="camadas" titulo="Consumidores das informações" total={lista.length} singular="vínculo encontrado" plural="vínculos encontrados">
        <div className="tabela">
          <table>
            <thead>
              <tr>
                <th>Consumidor</th>
                <th>Informação vinculada</th>
                <th>Finalidade de uso</th>
                <th>Forma de consumo</th>
                <th>Status</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {lista.length === 0 && (
                <tr>
                  <td colSpan={6}>Nenhum consumidor encontrado.</td>
                </tr>
              )}
              {pag.itens.map((c) => (
                <tr key={`${c.consumidor_tipo}-${c.consumidor_id}-${c.indicador_id}`}>
                  <td>
                    <strong>{c.consumidor_nome}</strong>
                    <span className="subtitulo">{c.consumidor_tipo === 'AREA' ? 'Área' : c.equipe_tipo === 'GRUPO' ? 'Grupo' : 'Equipe'}</span>
                  </td>
                  <td>
                    <strong>{c.informacao_nome}</strong>
                    {c.informacao_area_nome && <span className="subtitulo">{c.informacao_area_nome}</span>}
                  </td>
                  <td>{c.finalidade ?? '—'}</td>
                  <td>{forma(c.forma_consumo)}</td>
                  <td>
                    <SeloStatus status={c.status} />
                  </td>
                  <td>
                    <a className="botao-detalhes" href={`#/informacoes?id=${encodeURIComponent(c.indicador_id)}&secao=consumidores`}>
                      Ver informação ›
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Paginacao p={pag} nome="vínculos" />
      </BlocoLista>
    </>
  );
}
