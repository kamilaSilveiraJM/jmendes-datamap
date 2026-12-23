import { useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { Icone } from './Icone';
import type { Area, ItemLista, Perfil } from './Indicadores';
import { ListaBusca } from './ListaBusca';
import { Governanca } from './Responsaveis';

/** Visão geral (Etapa 6): página inicial com os números do catálogo. Só consulta. */

type Lista = { total: number; nomes: string[] };
type Resumo = {
  informacoes: { total: number };
  informacoes_por_categoria: { categoria: string | null; n: number }[];
  dados: { total: number };
  oportunidades: { total: number; incompletas: number };
  fontes: { tipo: string; ativas: number; inativas: number }[];
  areas_responsaveis: Lista;
  grupos_consumidores: Lista;
  recentes: { id: string; nome: string; categoria: string | null; area_nome: string | null }[];
};

const TIPO_FONTE: Record<string, [string, string]> = {
  SISTEMA: ['Sistemas', 'sistemas'],
  PLANILHA: ['Planilhas', 'planilhas'],
  RELATORIO: ['Dashboards', 'dashboards'],
};
function Cartao({ icone, titulo, valor, detalhe }: { icone: string; titulo: string; valor: number; detalhe?: string }) {
  return (
    <section className="cartao">
      <h2 className="cartao-titulo">
        <Icone nome={icone} /> {titulo}
      </h2>
      <p className="cartao-valor">{valor}</p>
      <p className="cartao-detalhe">{detalhe || '—'}</p>
    </section>
  );
}

export function VisaoGeral({ perfis, meuId }: { perfis: Perfil[]; meuId: string }) {
  const [areas, setAreas] = useState<Area[]>([]);
  const [itens, setItens] = useState<ItemLista[]>([]);
  const [consumidores, setConsumidores] = useState<{ tipo: string; id: string; nome: string }[]>([]);
  // Os filtros se aplicam na hora (sem botão Aplicar).
  const [filtro, setFiltro] = useState({ area_id: '', categoria: '', consumidor: '' });
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    apiAutenticada<Area[]>('/api/v1/areas')
      .then(setAreas)
      .catch(() => undefined);
    apiAutenticada<ItemLista[]>('/api/v1/listas')
      .then(setItens)
      .catch(() => undefined);
    apiAutenticada<{ consumidores: { tipo: string; id: string; nome: string }[] }>('/api/v1/indicadores/filtros')
      .then((f) => setConsumidores(f.consumidores))
      .catch(() => undefined);
  }, []);

  const carregar = useCallback(async () => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(filtro)) if (v) q.set(k, v);
    try {
      setErro('');
      setResumo(await apiAutenticada<Resumo>(`/api/v1/visao-geral?${q}`));
    } catch (e) {
      setErro(e instanceof ErroApi ? `Erro ao carregar (${e.codigo}).` : 'Não foi possível falar com a API.');
    }
  }, [filtro]);
  useEffect(() => {
    carregar();
  }, [carregar]);

  const maiorFonte = Math.max(1, ...(resumo?.fontes.map((f) => f.ativas + f.inativas) ?? [1]));
  const maiorCategoria = Math.max(1, ...(resumo?.informacoes_por_categoria.map((c) => c.n) ?? [1]));
  const categorias = itens.filter((i) => i.lista === 'categoria_informacao');
  const rotuloCategoria = (c: string | null) => (c ? (categorias.find((i) => i.codigo === c)?.rotulo ?? c) : 'Sem categoria');
  const temFiltro = Boolean(filtro.area_id || filtro.categoria || filtro.consumidor);

  return (
    <>
      <div className="barra-filtros">
        <ListaBusca
          titulo="Área responsável"
          vazio="Todas as áreas"
          opcoes={areas.map((a) => ({ id: a.id, rotulo: a.nome }))}
          valor={filtro.area_id}
          onChange={(v) => setFiltro({ ...filtro, area_id: v })}
        />
        <ListaBusca
          titulo="Categoria da informação"
          vazio="Todas"
          opcoes={categorias.map((i) => ({ id: i.codigo, rotulo: i.rotulo }))}
          valor={filtro.categoria}
          onChange={(v) => setFiltro({ ...filtro, categoria: v })}
        />
        <ListaBusca
          titulo="Consumidor"
          vazio="Todos"
          opcoes={consumidores.map((c) => ({ id: `${c.tipo}:${c.id}`, rotulo: `${c.nome} (${c.tipo === 'EQUIPE' ? 'equipe/grupo' : 'área'})` }))}
          valor={filtro.consumidor}
          onChange={(v) => setFiltro({ ...filtro, consumidor: v })}
        />
        <button type="button" className="neutro" disabled={!temFiltro} onClick={() => setFiltro({ area_id: '', categoria: '', consumidor: '' })}>
          Limpar filtros
        </button>
        <p className="ajuda" style={{ flexBasis: '100%', margin: 0 }}>A área vale para informações, dados, fontes e oportunidades; categoria e consumidor filtram só as informações.</p>
      </div>

      {erro && (
        <p className="aviso erro" role="alert">
          {erro}
        </p>
      )}
      {!resumo && !erro && <p>Carregando…</p>}

      {resumo && (
        <>
          <div className="grade-cartoes">
            <Cartao icone="documento" titulo="Informações cadastradas" valor={resumo.informacoes.total} />
            <Cartao icone="tabela" titulo="Dados cadastrados" valor={resumo.dados.total} />
            <Cartao icone="banco" titulo="Fontes de dados" valor={resumo.fontes.reduce((t, f) => t + f.ativas + f.inativas, 0)} />
            <Cartao
              icone="lampada"
              titulo="Oportunidades no Backlog"
              valor={resumo.oportunidades.total}
              detalhe={resumo.oportunidades.incompletas ? `${resumo.oportunidades.incompletas} ${resumo.oportunidades.incompletas === 1 ? 'incompleta' : 'incompletas'} (sem categoria ou área)` : 'Nenhuma incompleta'}
            />
            <Cartao icone="pessoa" titulo="Áreas responsáveis" valor={resumo.areas_responsaveis.total} detalhe={resumo.areas_responsaveis.nomes.join(', ')} />
            <Cartao icone="camadas" titulo="Áreas consumidoras" valor={resumo.grupos_consumidores.total} detalhe={resumo.grupos_consumidores.nomes.join(', ')} />
          </div>

          <div className="grade-paineis">
            <section className="bloco">
              <h2 className="bloco-titulo">Fontes por tipo</h2>
              <ul className="barras">
                {resumo.fontes.map((f) => {
                  const [rotulo, aba] = TIPO_FONTE[f.tipo];
                  const total = f.ativas + f.inativas;
                  return (
                    <li key={f.tipo}>
                      <a href={`#/fontes?aba=${aba}`}>{rotulo}</a>
                      <span className="barra" aria-hidden="true">
                        <span style={{ width: `${(total / maiorFonte) * 100}%` }} />
                      </span>
                      <strong>{total}</strong>
                    </li>
                  );
                })}
              </ul>
            </section>
            <section className="bloco">
              <h2 className="bloco-titulo">Informações por categoria</h2>
              <ul className="barras">
                {resumo.informacoes_por_categoria.length === 0 && <li>Nenhuma informação.</li>}
                {resumo.informacoes_por_categoria.map((c) => (
                  <li key={c.categoria ?? 'sem'}>
                    <span>{rotuloCategoria(c.categoria)}</span>
                    <span className="barra" aria-hidden="true">
                      <span style={{ width: `${(c.n / maiorCategoria) * 100}%` }} />
                    </span>
                    <strong>{c.n}</strong>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <div className="grade-rodape">
            <section className="bloco">
              <h2 className="bloco-titulo">
                Informações mapeadas <a href="#/informacoes">Ver todas</a>
              </h2>
              <div className="tabela">
                <table>
                  <thead>
                    <tr>
                      <th>Informação</th>
                      <th>Categoria</th>
                      <th>Área responsável</th>
                    </tr>
                  </thead>
                  <tbody>
                    {resumo.recentes.length === 0 && (
                      <tr>
                        <td colSpan={3}>Nenhuma informação.</td>
                      </tr>
                    )}
                    {resumo.recentes.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <a href={`#/pesquisa?q=${encodeURIComponent(r.nome)}`}>{r.nome}</a>
                        </td>
                        <td>{r.categoria ? rotuloCategoria(r.categoria) : '—'}</td>
                        <td>{r.area_nome ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="bloco">
              <h2 className="bloco-titulo">Acesso rápido</h2>
              <ul className="acesso-rapido">
                <li>
                  <a href="#/informacoes">
                    <Icone nome="documento" /> Consultar informações
                  </a>
                </li>
                <li>
                  <a href="#/fontes">
                    <Icone nome="banco" /> Consultar fontes de dados
                  </a>
                </li>
                <li>
                  <a href="#/dados">
                    <Icone nome="tabela" /> Consultar dados
                  </a>
                </li>
                <li>
                  <a href="#/mapa">
                    <Icone nome="camadas" /> Abrir o Mapa de informação
                  </a>
                </li>
                <li>
                  <a href="#/oportunidades">
                    <Icone nome="lampada" /> Abrir o Backlog de oportunidades
                  </a>
                </li>
              </ul>
            </section>
          </div>

          {/* Antiga aba "Sem Dono e por pessoa" do módulo Responsáveis (removido do menu em 14/12/2026). */}
          <Governanca perfis={perfis} meuId={meuId} />
        </>
      )}
    </>
  );
}
