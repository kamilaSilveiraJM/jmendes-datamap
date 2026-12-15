import { useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { Icone } from './Icone';
import type { Area, Perfil } from './Indicadores';
import { Governanca } from './Responsaveis';
import { ROTULO_GRUPO, SeloStatus } from './Status';
import { FilaAprovacao } from './Workflow';

/** Visão geral (Etapa 6): página inicial com os números do catálogo. Só consulta. */

type Lista = { total: number; nomes: string[] };
type Resumo = {
  informacoes: { total: number; por_status: Record<string, number> };
  fontes: { tipo: string; ativas: number; inativas: number }[];
  areas_responsaveis: Lista;
  grupos_consumidores: Lista;
  atencao: { em_validacao: Lista; devolvidas: Lista; rascunho: Lista; fontes_inativas: Lista; revisoes_vencidas?: Lista };
  recentes: { id: string; nome: string; area_nome: string | null; status_grupo: string }[];
};

/** Ordem e cor dos status no gráfico: só Azul Turquesa, preto e cinzas (identidade J. Mendes). */
const FATIAS: [string, string][] = [
  ['VALIDADA', 'rgb(0, 101, 121)'],
  ['EM_VALIDACAO', 'rgb(0, 0, 0)'],
  ['DEVOLVIDO', 'rgb(110, 110, 110)'],
  ['RASCUNHO', 'rgb(190, 190, 190)'],
];
const TIPO_FONTE: Record<string, [string, string]> = {
  SISTEMA: ['Sistemas', 'sistemas'],
  PLANILHA: ['Planilhas', 'planilhas'],
  RELATORIO: ['Dashboards', 'dashboards'],
};
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

function Cartao({ icone, titulo, valor, detalhe }: { icone: string; titulo: string; valor: number; detalhe: string }) {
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

/** Rosca de status: um círculo por fatia, com o total no centro. A legenda traz os números (acessível sem a cor). */
function Rosca({ porStatus, total }: { porStatus: Record<string, number>; total: number }) {
  const raio = 40;
  const volta = 2 * Math.PI * raio;
  let inicio = 0;
  return (
    <div className="rosca">
      <svg viewBox="0 0 100 100" width="150" height="150" role="img" aria-label={`Status das informações: ${total} no total`}>
        <circle cx="50" cy="50" r={raio} fill="none" stroke="rgb(235, 235, 235)" strokeWidth="14" />
        {total > 0 &&
          FATIAS.map(([g, cor]) => {
            const parte = (porStatus[g] ?? 0) / total;
            const arco = (
              <circle
                key={g}
                cx="50"
                cy="50"
                r={raio}
                fill="none"
                stroke={cor}
                strokeWidth="14"
                strokeDasharray={`${parte * volta} ${volta}`}
                strokeDashoffset={-inicio * volta}
                transform="rotate(-90 50 50)"
              />
            );
            inicio += parte;
            return arco;
          })}
        <text x="50" y="50" textAnchor="middle" fontSize="18" fontWeight="700">
          {total}
        </text>
        <text x="50" y="64" textAnchor="middle" fontSize="9">
          Total
        </text>
      </svg>
      <ul className="legenda">
        {FATIAS.map(([g, cor]) => (
          <li key={g}>
            <span className="marcador" style={{ background: cor }} />
            {ROTULO_GRUPO[g]}: <strong>{porStatus[g] ?? 0}</strong>
            {total > 0 ? ` (${Math.round(((porStatus[g] ?? 0) / total) * 100)}%)` : ''}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function VisaoGeral({ perfis, meuId }: { perfis: Perfil[]; meuId: string }) {
  const [areas, setAreas] = useState<Area[]>([]);
  const [filtro, setFiltro] = useState({ area_id: '', status: '' });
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
    if (aplicado.status) q.set('status', aplicado.status);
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

  const ps = resumo?.informacoes.por_status ?? {};
  const fontesAtivas = resumo?.fontes.reduce((s, f) => s + f.ativas, 0) ?? 0;
  const fontesInativas = resumo?.fontes.reduce((s, f) => s + f.inativas, 0) ?? 0;
  const maiorFonte = Math.max(1, ...(resumo?.fontes.map((f) => f.ativas + f.inativas) ?? [1]));
  const atencao = resumo
    ? [
        { icone: 'alerta', lista: resumo.atencao.em_validacao, texto: (n: number) => plural(n, 'informação em validação', 'informações em validação') },
        { icone: 'alerta', lista: resumo.atencao.devolvidas, texto: (n: number) => plural(n, 'informação devolvida para ajuste', 'informações devolvidas para ajuste') },
        { icone: 'documento', lista: resumo.atencao.rascunho, texto: (n: number) => plural(n, 'informação em rascunho', 'informações em rascunho') },
        { icone: 'banco', lista: resumo.atencao.fontes_inativas, texto: (n: number) => plural(n, 'fonte inativa', 'fontes inativas') },
        ...(resumo.atencao.revisoes_vencidas
          ? [{ icone: 'alerta', lista: resumo.atencao.revisoes_vencidas, texto: (n: number) => plural(n, 'item com revisão vencida', 'itens com revisão vencida') }]
          : []),
      ].filter((a) => a.lista.total > 0)
    : [];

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
        <label>
          Status da informação
          <select value={filtro.status} onChange={(e) => setFiltro({ ...filtro, status: e.target.value })}>
            <option value="">Todos</option>
            {FATIAS.map(([g]) => (
              <option key={g} value={g}>
                {ROTULO_GRUPO[g]}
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
            <Cartao
              icone="documento"
              titulo="Informações cadastradas"
              valor={resumo.informacoes.total}
              detalhe={FATIAS.filter(([g]) => ps[g])
                .map(([g]) => `${ps[g]} ${ROTULO_GRUPO[g].toLowerCase()}`)
                .join(' · ')}
            />
            <Cartao icone="banco" titulo="Fontes de dados" valor={fontesAtivas + fontesInativas} detalhe={`${plural(fontesAtivas, 'ativa', 'ativas')} · ${plural(fontesInativas, 'inativa', 'inativas')}`} />
            <Cartao icone="pessoa" titulo="Áreas responsáveis" valor={resumo.areas_responsaveis.total} detalhe={resumo.areas_responsaveis.nomes.join(', ')} />
            <Cartao icone="camadas" titulo="Áreas consumidoras" valor={resumo.grupos_consumidores.total} detalhe={resumo.grupos_consumidores.nomes.join(', ')} />
          </div>

          <div className="grade-paineis">
            <section className="bloco">
              <h2 className="bloco-titulo">Status das informações</h2>
              <Rosca porStatus={ps} total={resumo.informacoes.total} />
            </section>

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
              <h2 className="bloco-titulo">Pontos de atenção</h2>
              {atencao.length === 0 ? (
                <p>Nenhum ponto de atenção.</p>
              ) : (
                <ul className="atencao">
                  {atencao.map((a) => (
                    <li key={a.texto(2)}>
                      <Icone nome={a.icone} />
                      <span>
                        <strong>{a.texto(a.lista.total)}</strong>
                        <br />
                        <span className="ajuda">{a.lista.nomes.join(', ')}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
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
                      <th>Status</th>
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
                        <td>{r.area_nome ?? '—'}</td>
                        <td>
                          <SeloStatus status={r.status_grupo} />
                        </td>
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

          <FilaAprovacao />
          {/* Antiga aba "Sem Dono e por pessoa" do módulo Responsáveis (removido do menu em 14/12/2026). */}
          <Governanca perfis={perfis} meuId={meuId} />
        </>
      )}
    </>
  );
}
