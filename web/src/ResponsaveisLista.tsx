import { useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { type Area, type Perfil, podeEscrever } from './Indicadores';
import { BlocoLista, Paginacao, usePaginacao } from './Lista';
import { useParametroRota } from './navegacao';
import { PAPEL, PAPEL_DESCRICAO, PainelResponsaveis, TIPO_ATIVO } from './Responsaveis';
import { ROTULO_GRUPO, SeloStatus } from './Status';

/** Endereço do item no DataMap (o dado ainda não tem detalhe próprio: abre a aba Dados). */
export const linkDoItem = (tipo: string, id: string) =>
  tipo === 'INDICADOR'
    ? `#/informacoes?id=${encodeURIComponent(id)}`
    : tipo === 'DADO'
      ? '#/informacoes?aba=dados'
      : `#/fontes?tipo=${tipo}&id=${encodeURIComponent(id)}`;

type Vinculo = {
  responsavel_tipo: 'PESSOA' | 'EQUIPE';
  responsavel_id: string;
  responsavel_nome: string;
  responsavel_area_nome: string | null;
  equipe_tipo: string | null;
  papel: string;
  tipo_ativo: string;
  ativo_id: string;
  item_nome: string;
  item_area_id: string | null;
  item_area_nome: string | null;
  status: string;
};
type Item = { tipo: string; id: string; nome: string; area_id: string | null };

const VAZIO = { q: '', area_id: '', papel: '', responsavel_tipo: '', tipo_ativo: '', status: '' };

/** Responsáveis (Etapa 9): vínculos responsável (pessoa ou equipe) ↔ item, com filtros. */
export function ResponsaveisLista({ perfis }: { perfis: Perfil[] }) {
  const [lista, setLista] = useState<Vinculo[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const qInicial = useParametroRota('q'); // vindo de Equipes
  const [filtro, setFiltro] = useState({ ...VAZIO, q: qInicial ?? '' });
  const [aberto, setAberto] = useState<Item | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const pag = usePaginacao(lista);

  const carregar = useCallback(async () => {
    const q = new URLSearchParams(Object.entries(filtro).filter(([, v]) => v.trim()));
    try {
      setLista(await apiAutenticada<Vinculo[]>(`/api/v1/responsaveis/vinculos?${q}`));
      setErro(null);
    } catch (e) {
      setErro(e instanceof ErroApi ? `Erro ao carregar (${e.codigo}).` : 'Não foi possível falar com a API.');
    }
  }, [filtro]);
  useEffect(() => {
    apiAutenticada<Area[]>('/api/v1/areas')
      .then(setAreas)
      .catch(() => setAreas([]));
  }, []);
  useEffect(() => {
    const t = setTimeout(carregar, 250);
    return () => clearTimeout(t);
  }, [carregar]);

  const campo = (k: keyof typeof VAZIO, titulo: string, opcoes: [string, string][], todos = 'Todos') => (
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
      {erro && (
        <p className="aviso erro" role="alert">
          {erro}
        </p>
      )}
      {aberto && (
        <PainelResponsaveis
          key={`${aberto.tipo}-${aberto.id}`}
          tipo={aberto.tipo}
          id={aberto.id}
          nome={aberto.nome}
          editavel={podeEscrever(perfis, aberto.area_id ?? undefined)}
          fechar={() => {
            setAberto(null);
            carregar();
          }}
        />
      )}
      <div className="barra-filtros">
        <label>
          Nome ou equipe
          <input type="search" placeholder="Pessoa ou equipe" value={filtro.q} onChange={(e) => setFiltro({ ...filtro, q: e.target.value })} />
        </label>
        {campo(
          'area_id',
          'Área do item',
          areas.map((a) => [a.id, a.nome]),
          'Todas as áreas',
        )}
        {campo('papel', 'Papel', Object.entries(PAPEL_DESCRICAO))}
        {campo('responsavel_tipo', 'Responsável é', [
          ['PESSOA', 'Pessoa'],
          ['EQUIPE', 'Equipe ou grupo'],
        ])}
        {campo('tipo_ativo', 'Tipo de item', Object.entries(TIPO_ATIVO))}
        {campo('status', 'Status do item', Object.entries(ROTULO_GRUPO))}
        <button type="button" className="neutro" onClick={() => setFiltro(VAZIO)}>
          Limpar filtros
        </button>
      </div>

      <BlocoLista icone="pessoa" titulo="Vínculos de responsabilidade" total={lista.length} singular="vínculo encontrado" plural="vínculos encontrados">
        <div className="tabela">
          <table>
            <thead>
              <tr>
                <th>Responsável</th>
                <th>Papel</th>
                <th>Item vinculado</th>
                <th>Área do item</th>
                <th>Status</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {lista.length === 0 && (
                <tr>
                  <td colSpan={6}>Nenhum vínculo encontrado.</td>
                </tr>
              )}
              {pag.itens.map((v) => (
                <tr key={`${v.responsavel_id}-${v.papel}-${v.tipo_ativo}-${v.ativo_id}`}>
                  <td>
                    <strong>{v.responsavel_nome}</strong>
                    <span className="subtitulo">
                      {v.responsavel_tipo === 'PESSOA' ? 'Pessoa' : v.equipe_tipo === 'GRUPO' ? 'Grupo' : 'Equipe'}
                      {v.responsavel_area_nome ? ` · ${v.responsavel_area_nome}` : ''}
                    </span>
                  </td>
                  <td>{PAPEL[v.papel] ?? v.papel}</td>
                  <td>
                    <a href={linkDoItem(v.tipo_ativo, v.ativo_id)}>{v.item_nome}</a>
                    <span className="subtitulo">{TIPO_ATIVO[v.tipo_ativo] ?? v.tipo_ativo}</span>
                  </td>
                  <td>{v.item_area_nome ?? '—'}</td>
                  <td>
                    <SeloStatus status={v.status} />
                  </td>
                  <td>
                    <button
                      type="button"
                      className="botao-detalhes"
                      onClick={() => setAberto({ tipo: v.tipo_ativo, id: v.ativo_id, nome: v.item_nome, area_id: v.item_area_id })}
                    >
                      Responsáveis do item ›
                    </button>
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
