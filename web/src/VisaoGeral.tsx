import { useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { Icone } from './Icone';
import type { Area, Perfil } from './Indicadores';
import { Governanca } from './Responsaveis';

/** Visão geral (Etapa 6): página inicial com os números do catálogo. Só consulta. */

type Lista = { total: number; nomes: string[] };
type Resumo = {
  informacoes: { total: number };
  fontes: { tipo: string; ativas: number; inativas: number }[];
  areas_responsaveis: Lista;
  grupos_consumidores: Lista;
  recentes: { id: string; nome: string; area_nome: string | null }[];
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
  const [filtro, setFiltro] = useState({ area_id: '' });
  const [aplicado, setAplicado] = useState(filtro);
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    apiAutenticada<Area[]>('/api/v1/areas')
      .then(setAreas)
      .catch(() => undefined);
  }, []);

  const carregar = useCallback(async () => {
    const q = new URLSearchParams();
    if (aplicado.area_id) q.set('area_id', aplicado.area_id);
    try {
      setErro('');
      setResumo(await apiAutenticada<Resumo>(`/api/v1/visao-geral?${q}`));
    } catch (e) {
      setErro(e instanceof ErroApi ? `Erro ao carregar (${e.codigo}).` : 'Não foi possível falar com a API.');
    }
  }, [aplicado]);
  useEffect(() => {
    carregar();
  }, [carregar]);

  const maiorFonte = Math.max(1, ...(resumo?.fontes.map((f) => f.ativas + f.inativas) ?? [1]));

  return (
    <>
      <form
        className="barra-filtros"
        onSubmit={(e) => {
          e.preventDefault();
          setAplicado(filtro);
        }}
      >
        <label>
          Área responsável
          <select value={filtro.area_id} onChange={(e) => setFiltro({ ...filtro, area_id: e.target.value })}>
            <option value="">Todas as áreas</option>
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nome}
              </option>
            ))}
          </select>
        </label>
        <button type="submit">
          <Icone nome="filtro" tamanho={16} /> Aplicar filtros
        </button>
      </form>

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
            <Cartao icone="banco" titulo="Fontes de dados" valor={resumo.fontes.reduce((t, f) => t + f.ativas + f.inativas, 0)} />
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
                      <th>Área responsável</th>
                    </tr>
                  </thead>
                  <tbody>
                    {resumo.recentes.length === 0 && (
                      <tr>
                        <td colSpan={2}>Nenhuma informação.</td>
                      </tr>
                    )}
                    {resumo.recentes.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <a href={`#/pesquisa?q=${encodeURIComponent(r.nome)}`}>{r.nome}</a>
                        </td>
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
