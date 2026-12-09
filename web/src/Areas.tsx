import { useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { SeloStatus } from './Status';

/** Áreas (Etapa 5): árvore Gerência → Área e, ao escolher, os ativos e responsáveis. Só consulta. */

type Area = { id: string; nome: string; sigla: string | null; tipo: 'GERENCIA' | 'AREA'; parent_id: string | null };
type Ativo = { tipo: string; id: string; nome: string; area_nome: string | null; criticidade: string | null; status: string };
type Responsavel = { pessoa_id: string; nome: string; papeis: Record<string, number>; perfis: string[] };
type Visao = {
  area: Area & { gerencia_nome: string | null };
  subareas: { id: string; nome: string }[];
  totais: { tipo: string; total: number }[];
  ativos: Ativo[];
  responsaveis: Responsavel[];
  limite: number;
};

const TIPO: [string, string][] = [
  ['INDICADOR', 'Informação'],
  ['DADO', 'Dado'],
  ['SISTEMA', 'Sistema'],
  ['PLANILHA', 'Planilha'],
  ['RELATORIO', 'Dashboard'],
];
const NOME_TIPO = Object.fromEntries(TIPO);
const PAPEL: Record<string, string> = { DONO: 'Dono', CURADOR: 'Curador', TECNICO: 'Técnico', RESPONSAVEL: 'Responsável' };
const PERFIL: Record<string, string> = {
  ADMIN: 'Admin',
  DONO: 'Dono',
  CURADOR: 'Curador',
  ENTREVISTADOR: 'Entrevistador',
  CONSULTA: 'Consulta',
  SEGURANCA_PRIVACIDADE: 'Segurança e Privacidade',
};
const CRITICIDADE: Record<string, string> = { CRITICA: 'Crítica', ALTA: 'Alta', MEDIA: 'Média', BAIXA: 'Baixa' };

const mensagem = (e: unknown) => (e instanceof ErroApi ? `Erro ao carregar (${e.codigo}).` : 'Não foi possível falar com a API.');

export function Areas() {
  const [areas, setAreas] = useState<Area[]>([]);
  const [escolhida, setEscolhida] = useState('');
  const [visao, setVisao] = useState<Visao | null>(null);
  const [filtroTipo, setFiltroTipo] = useState('');
  const [erro, setErro] = useState('');

  useEffect(() => {
    apiAutenticada<Area[]>('/api/v1/areas')
      .then(setAreas)
      .catch((e) => setErro(mensagem(e)));
  }, []);

  useEffect(() => {
    if (!escolhida) return;
    setVisao(null);
    setFiltroTipo('');
    apiAutenticada<Visao>(`/api/v1/areas/${encodeURIComponent(escolhida)}/visao`)
      .then(setVisao)
      .catch((e) => setErro(mensagem(e)));
  }, [escolhida]);

  // Árvore: Gerências com suas áreas; áreas sem gerência num grupo à parte.
  const gerencias = areas.filter((a) => a.tipo === 'GERENCIA');
  const filhas = (id: string) => areas.filter((a) => a.parent_id === id);
  const soltas = areas.filter((a) => a.tipo === 'AREA' && !gerencias.some((g) => g.id === a.parent_id));
  const item = (a: Area) => (
    <button type="button" className={`link-arvore${a.id === escolhida ? ' ativo' : ''}`} aria-current={a.id === escolhida ? 'true' : undefined} onClick={() => setEscolhida(a.id)}>
      {a.nome}
      {a.sigla ? ` (${a.sigla})` : ''}
    </button>
  );

  const total = (tipo: string) => visao?.totais.find((t) => t.tipo === tipo)?.total ?? 0;
  const ativos = visao ? visao.ativos.filter((a) => !filtroTipo || a.tipo === filtroTipo) : [];

  return (
    <>
      {erro && (
        <p className="aviso erro" role="alert">
          {erro}
        </p>
      )}
      <p className="ajuda">Consulta. Para incluir, renomear ou inativar áreas, o Administrador usa "Cadastro de áreas e gerências".</p>
      <div className="areas">
        <nav className="arvore" aria-label="Gerências e áreas">
          <ul>
            {gerencias.map((g) => (
              <li key={g.id}>
                {item(g)}
                {filhas(g.id).length > 0 && (
                  <ul>
                    {filhas(g.id).map((a) => (
                      <li key={a.id}>{item(a)}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
            {soltas.length > 0 && (
              <li>
                <span className="grupo-arvore">Sem gerência</span>
                <ul>
                  {soltas.map((a) => (
                    <li key={a.id}>{item(a)}</li>
                  ))}
                </ul>
              </li>
            )}
          </ul>
        </nav>

        <section className="visao-area" aria-live="polite">
          {!escolhida && <p>Escolha uma gerência ou área para ver seus ativos e responsáveis.</p>}
          {escolhida && !visao && !erro && <p>Carregando…</p>}
          {visao && (
            <>
              <h2>
                {visao.area.tipo === 'GERENCIA' ? 'Gerência' : 'Área'}: {visao.area.nome}
              </h2>
              {visao.area.gerencia_nome && <p className="ajuda">Ligada à gerência {visao.area.gerencia_nome}.</p>}
              {visao.subareas.length > 0 && (
                <p className="ajuda">Inclui os ativos das áreas: {visao.subareas.map((s) => s.nome).join(', ')}.</p>
              )}

              <ul className="totais">
                {TIPO.map(([k, rotulo]) => (
                  <li key={k}>
                    <button type="button" className={filtroTipo === k ? '' : 'neutro'} aria-pressed={filtroTipo === k} onClick={() => setFiltroTipo(filtroTipo === k ? '' : k)}>
                      {rotulo}: {total(k)}
                    </button>
                  </li>
                ))}
              </ul>

              <h3>Ativos</h3>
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
                    {ativos.length === 0 && (
                      <tr>
                        <td colSpan={5}>Nenhum ativo.</td>
                      </tr>
                    )}
                    {ativos.map((a) => (
                      <tr key={`${a.tipo}-${a.id}`}>
                        <td>{NOME_TIPO[a.tipo] ?? a.tipo}</td>
                        <td>
                          <a href={`#/pesquisa?q=${encodeURIComponent(a.nome)}`}>{a.nome}</a>
                        </td>
                        <td>{a.area_nome ?? '—'}</td>
                        <td>{a.criticidade ? (CRITICIDADE[a.criticidade] ?? a.criticidade) : '—'}</td>
                        <td>
                          <SeloStatus status={a.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {visao.ativos.length >= visao.limite && <p className="ajuda">Mostrando os primeiros {visao.limite} ativos.</p>}

              <h3>Responsáveis</h3>
              <div className="tabela">
                <table>
                  <thead>
                    <tr>
                      <th>Pessoa</th>
                      <th>Papéis nos ativos</th>
                      <th>Perfis na área</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visao.responsaveis.length === 0 && (
                      <tr>
                        <td colSpan={3}>Nenhum responsável.</td>
                      </tr>
                    )}
                    {visao.responsaveis.map((r) => (
                      <tr key={r.pessoa_id}>
                        <td>{r.nome}</td>
                        <td>
                          {Object.entries(r.papeis)
                            .map(([p, n]) => `${PAPEL[p] ?? p} de ${n}`)
                            .join(', ') || '—'}
                        </td>
                        <td>{r.perfis.map((p) => PERFIL[p] ?? p).join(', ') || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>
    </>
  );
}
