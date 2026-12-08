import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { Icone } from './Icone';
import type { ItemLista } from './Indicadores';
import { useParametroRota } from './navegacao';
import { PAPEL } from './Responsaveis';
import { SeloStatus } from './Status';
import { PAPEL_SISTEMA } from './VinculosDadoSistema';

/**
 * Mapa de informações (Etapa 10, #30): rastreabilidade de uma informação, da origem ao consumo.
 * Colunas: Fontes → Dados → Informação → Consumidores. Clique num item para ver detalhes e relacionamentos.
 * Zoom, ajustar à tela e exportar (imagem PNG e planilha CSV). Só metadados.
 */

type Fonte = { tipo: 'SISTEMA' | 'PLANILHA' | 'RELATORIO'; id: string; nome: string; papel?: string; fonte_oficial?: number; modulo?: string | null; atualizacao?: string | null };
type Dado = {
  id: string;
  nome: string;
  area_nome: string | null;
  criticidade: string | null;
  lgpd: string | null;
  status: string;
  fontes: Fonte[];
  atualizacao: string[];
};
type Consumidor = { tipo: 'AREA' | 'EQUIPE'; id: string; nome: string; equipe_tipo: string | null; finalidade: string | null; forma_consumo_rotulo: string | null };
type Rastreio = {
  informacao: { id: string; nome: string; descricao: string | null; area_nome: string | null; criticidade: string | null; status: string };
  dados: Dado[];
  fontes_diretas: Fonte[];
  responsaveis: { papel: string; nome: string; responsavel_tipo: string }[];
  consumidores: Consumidor[];
};
type InformacaoResumo = { id: string; nome: string; area_nome: string | null };

type TipoNo = 'FONTE' | 'DADO' | 'INFORMACAO' | 'CONSUMIDOR';
type No = { chave: string; tipo: TipoNo; titulo: string; subtitulo: string; coluna: number; linha: number; ref: Fonte | Dado | Consumidor | null };
type Aresta = { de: string; para: string; rotulo: string };

const TIPO_FONTE: Record<string, string> = { SISTEMA: 'Sistema', PLANILHA: 'Planilha', RELATORIO: 'Dashboard' };
const COLUNAS = ['Fontes de dados', 'Dados', 'Informação', 'Consumidores'];
const L = 220; // largura do nó
const A = 46; // altura do nó
const PASSO_Y = 64;
const PASSO_X = L + 100;
const TOPO = 56;
const TURQUESA = 'rgb(0,101,121)';
const CINZA = '#c4ccd0';
const FONTE_SVG = "'Segoe UI', Arial, sans-serif";

const cortar = (s: string, n = 30) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const nomeConsumidor = (c: Consumidor) => (c.tipo === 'AREA' ? 'Área' : c.equipe_tipo === 'GRUPO' ? 'Grupo' : 'Equipe');

/** Monta nós e arestas em colunas a partir do rastreio. */
function montar(r: Rastreio) {
  const nos: No[] = [];
  const arestas: Aresta[] = [];
  const fontes = new Map<string, Fonte>();
  for (const d of r.dados) for (const f of d.fontes) fontes.set(`F:${f.tipo}:${f.id}`, f);
  for (const f of r.fontes_diretas) fontes.set(`F:${f.tipo}:${f.id}`, f);
  [...fontes.entries()]
    .sort(([, a], [, b]) => a.nome.localeCompare(b.nome, 'pt-BR'))
    .forEach(([chave, f], i) => {
      nos.push({ chave, tipo: 'FONTE', titulo: f.nome, subtitulo: TIPO_FONTE[f.tipo] ?? f.tipo, coluna: 0, linha: i, ref: f });
    });
  r.dados.forEach((d, i) => {
    nos.push({ chave: `D:${d.id}`, tipo: 'DADO', titulo: d.nome, subtitulo: `Dado${d.area_nome ? ` · ${d.area_nome}` : ''}`, coluna: 1, linha: i, ref: d });
    for (const f of d.fontes) {
      const rotulo = f.papel ? [PAPEL_SISTEMA[f.papel] ?? f.papel, f.modulo].filter(Boolean).join(' · ') : '';
      arestas.push({ de: `F:${f.tipo}:${f.id}`, para: `D:${d.id}`, rotulo });
    }
    arestas.push({ de: `D:${d.id}`, para: 'I', rotulo: 'compõe' });
  });
  nos.push({ chave: 'I', tipo: 'INFORMACAO', titulo: r.informacao.nome, subtitulo: `Informação${r.informacao.area_nome ? ` · ${r.informacao.area_nome}` : ''}`, coluna: 2, linha: 0, ref: null });
  for (const f of r.fontes_diretas) arestas.push({ de: `F:${f.tipo}:${f.id}`, para: 'I', rotulo: 'ligada à informação' });
  r.consumidores.forEach((c, i) => {
    nos.push({ chave: `C:${c.tipo}:${c.id}`, tipo: 'CONSUMIDOR', titulo: c.nome, subtitulo: nomeConsumidor(c), coluna: 3, linha: i, ref: c });
    arestas.push({ de: 'I', para: `C:${c.tipo}:${c.id}`, rotulo: c.forma_consumo_rotulo ?? '' });
  });
  // Posição: colunas centradas na maior.
  const porColuna = [0, 1, 2, 3].map((c) => nos.filter((n) => n.coluna === c).length);
  const linhas = Math.max(1, ...porColuna);
  const pos = new Map<string, { x: number; y: number }>();
  for (const n of nos) {
    const deslocamento = ((linhas - porColuna[n.coluna]) * PASSO_Y) / 2;
    pos.set(n.chave, { x: 20 + n.coluna * PASSO_X, y: TOPO + deslocamento + n.linha * PASSO_Y });
  }
  return { nos, arestas, pos, largura: 40 + 3 * PASSO_X + L, altura: TOPO + linhas * PASSO_Y + 10 };
}

export function Mapa() {
  const id = useParametroRota('id');
  const [informacoes, setInformacoes] = useState<InformacaoResumo[]>([]);
  const [busca, setBusca] = useState('');
  const [rastreio, setRastreio] = useState<Rastreio | null>(null);
  const [itens, setItens] = useState<ItemLista[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [selecionado, setSelecionado] = useState('I');
  const [escala, setEscala] = useState(1);
  const area = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);

  useEffect(() => {
    Promise.all([apiAutenticada<InformacaoResumo[]>('/api/v1/indicadores'), apiAutenticada<ItemLista[]>('/api/v1/listas')])
      .then(([i, l]) => {
        setInformacoes(i);
        setItens(l);
      })
      .catch(() => setErro('Não foi possível carregar as informações.'));
  }, []);
  useEffect(() => {
    setRastreio(null);
    setSelecionado('I');
    if (!id) return;
    apiAutenticada<Rastreio>(`/api/v1/mapa/informacao/${encodeURIComponent(id)}`)
      .then((r) => {
        setRastreio(r);
        setErro(null);
      })
      .catch((e) => setErro(e instanceof ErroApi && e.status === 404 ? 'Informação não encontrada ou inativa.' : 'Não foi possível carregar o mapa.'));
  }, [id]);

  const grafo = useMemo(() => (rastreio ? montar(rastreio) : null), [rastreio]);
  const rotulo = (l: string, c: string | null) => (c ? (itens.find((i) => i.lista === l && i.codigo === c)?.rotulo ?? c) : '—');

  const ajustar = () => {
    if (!grafo || !area.current) return;
    const e = Math.min(area.current.clientWidth / grafo.largura, 1.5);
    setEscala(Math.max(0.4, Math.round(e * 10) / 10));
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: ajusta só quando o mapa muda
  useEffect(() => {
    if (grafo) ajustar();
  }, [grafo]);

  const baixar = (blob: Blob, nome: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nome;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const arquivo = (ext: string) => `mapa-${(rastreio?.informacao.nome ?? 'informacao').replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase()}.${ext}`;

  const exportarImagem = () => {
    if (!svg.current || !grafo) return;
    const copia = svg.current.cloneNode(true) as SVGSVGElement;
    copia.setAttribute('width', String(grafo.largura));
    copia.setAttribute('height', String(grafo.altura));
    copia.removeAttribute('style');
    const texto = new XMLSerializer().serializeToString(copia);
    const img = new Image();
    const url = URL.createObjectURL(new Blob([texto], { type: 'image/svg+xml;charset=utf-8' }));
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = grafo.largura * 2;
      canvas.height = grafo.altura * 2;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(2, 2);
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      canvas.toBlob((b) => b && baixar(b, arquivo('png')), 'image/png');
    };
    img.src = url;
  };
  const exportarPlanilha = () => {
    if (!grafo) return;
    const nome = new Map(grafo.nos.map((n) => [n.chave, n]));
    const csv = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const linhas = [
      ['Origem (tipo)', 'Origem', 'Relação', 'Destino (tipo)', 'Destino'],
      ...grafo.arestas.map((a) => {
        const de = nome.get(a.de);
        const para = nome.get(a.para);
        return [de?.subtitulo.split(' · ')[0] ?? '', de?.titulo ?? '', a.rotulo, para?.subtitulo.split(' · ')[0] ?? '', para?.titulo ?? ''];
      }),
    ];
    baixar(new Blob([`﻿${linhas.map((l) => l.map(csv).join(';')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' }), arquivo('csv'));
  };

  const filtradas = informacoes.filter((i) => !busca.trim() || i.nome.toLocaleLowerCase('pt-BR').includes(busca.trim().toLocaleLowerCase('pt-BR')));
  const ligadas = new Set(grafo?.arestas.filter((a) => a.de === selecionado || a.para === selecionado).flatMap((a) => [a.de, a.para]));

  return (
    <>
      <div className="barra-filtros">
        <label>
          Buscar informação
          <input type="search" placeholder="Nome da informação" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </label>
        <label className="largo">
          Informação
          <select
            value={id ?? ''}
            onChange={(e) => {
              window.location.hash = e.target.value ? `#/mapa?id=${encodeURIComponent(e.target.value)}` : '#/mapa';
            }}
          >
            <option value="">Escolha uma informação</option>
            {id && !filtradas.some((i) => i.id === id) && rastreio && <option value={id}>{rastreio.informacao.nome}</option>}
            {filtradas.map((i) => (
              <option key={i.id} value={i.id}>
                {i.nome}
                {i.area_nome ? ` · ${i.area_nome}` : ''}
              </option>
            ))}
          </select>
        </label>
      </div>
      {erro && (
        <p className="aviso erro" role="alert">
          {erro}
        </p>
      )}
      {!id && !erro && <p className="aviso info">Escolha uma informação para ver de onde vêm os dados, quem os atualiza e quem consome a informação.</p>}

      {rastreio && grafo && (
        <div className="mapa">
          <section className="bloco mapa-quadro">
            <div className="mapa-ferramentas" role="toolbar" aria-label="Ferramentas do mapa">
              <button type="button" className="neutro" aria-label="Diminuir zoom" onClick={() => setEscala((e) => Math.max(0.4, Math.round((e - 0.1) * 10) / 10))}>
                −
              </button>
              <span aria-live="polite">{Math.round(escala * 100)}%</span>
              <button type="button" className="neutro" aria-label="Aumentar zoom" onClick={() => setEscala((e) => Math.min(2, Math.round((e + 0.1) * 10) / 10))}>
                +
              </button>
              <button type="button" className="neutro" onClick={ajustar}>
                Ajustar à tela
              </button>
              <span className="espaco" />
              <button type="button" className="neutro" onClick={exportarImagem}>
                Exportar imagem
              </button>
              <button type="button" className="neutro" onClick={exportarPlanilha}>
                Exportar planilha
              </button>
            </div>
            <div className="mapa-area" ref={area}>
              <svg
                ref={svg}
                xmlns="http://www.w3.org/2000/svg"
                viewBox={`0 0 ${grafo.largura} ${grafo.altura}`}
                width={grafo.largura * escala}
                height={grafo.altura * escala}
                fontFamily={FONTE_SVG}
                role="img"
                aria-label={`Mapa de rastreabilidade de ${rastreio.informacao.nome}`}
              >
                <rect width={grafo.largura} height={grafo.altura} fill="#ffffff" />
                {COLUNAS.map((t, c) => (
                  <text key={t} x={20 + c * PASSO_X + L / 2} y={26} textAnchor="middle" fontSize={13} fontWeight={700} fill="#000000">
                    {t}
                  </text>
                ))}
                {grafo.arestas.map((a) => {
                  const p = grafo.pos.get(a.de);
                  const q = grafo.pos.get(a.para);
                  if (!p || !q) return null;
                  const x1 = p.x + L;
                  const y1 = p.y + A / 2;
                  const x2 = q.x;
                  const y2 = q.y + A / 2;
                  const meio = (x1 + x2) / 2;
                  const ativa = a.de === selecionado || a.para === selecionado;
                  return (
                    <g key={`${a.de}>${a.para}>${a.rotulo}`}>
                      <path d={`M${x1},${y1} C${meio},${y1} ${meio},${y2} ${x2},${y2}`} fill="none" stroke={ativa ? TURQUESA : CINZA} strokeWidth={ativa ? 2 : 1.2} />
                      {ativa && a.rotulo && (
                        <text x={meio} y={(y1 + y2) / 2 - 4} textAnchor="middle" fontSize={11} fill={TURQUESA}>
                          {cortar(a.rotulo, 24)}
                        </text>
                      )}
                    </g>
                  );
                })}
                {grafo.nos.map((n) => {
                  const p = grafo.pos.get(n.chave);
                  if (!p) return null;
                  const centro = n.tipo === 'INFORMACAO';
                  const sel = n.chave === selecionado;
                  const apagado = selecionado !== 'I' && !sel && !ligadas.has(n.chave);
                  return (
                    <g
                      key={n.chave}
                      // biome-ignore lint/a11y/useSemanticElements: nó do SVG clicável, com teclado
                      role="button"
                      tabIndex={0}
                      aria-pressed={sel}
                      aria-label={`${n.subtitulo}: ${n.titulo}`}
                      transform={`translate(${p.x},${p.y})`}
                      opacity={apagado ? 0.45 : 1}
                      style={{ cursor: 'pointer' }}
                      onClick={() => setSelecionado(n.chave)}
                      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setSelecionado(n.chave)}
                    >
                      <title>{`${n.subtitulo}: ${n.titulo}`}</title>
                      <rect width={L} height={A} rx={6} fill={centro ? TURQUESA : '#ffffff'} stroke={sel ? (centro ? '#000000' : TURQUESA) : CINZA} strokeWidth={sel ? 2.5 : 1} />
                      <text x={12} y={19} fontSize={13} fontWeight={700} fill={centro ? '#ffffff' : '#000000'}>
                        {cortar(n.titulo)}
                      </text>
                      <text x={12} y={36} fontSize={11} fill={centro ? '#ffffff' : '#555555'}>
                        {cortar(n.subtitulo, 34)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
            {rastreio.dados.length === 0 && <p className="dica">Esta informação ainda não tem dados vinculados.</p>}
          </section>
          <Detalhe rastreio={rastreio} grafo={grafo} chave={selecionado} rotulo={rotulo} />
        </div>
      )}
    </>
  );
}

function Detalhe({
  rastreio,
  grafo,
  chave,
  rotulo,
}: { rastreio: Rastreio; grafo: ReturnType<typeof montar>; chave: string; rotulo: (l: string, c: string | null) => string }) {
  const no = grafo.nos.find((n) => n.chave === chave) ?? grafo.nos.find((n) => n.chave === 'I');
  if (!no) return null;
  const nome = new Map(grafo.nos.map((n) => [n.chave, n.titulo]));
  const relacoes = grafo.arestas.filter((a) => a.de === no.chave || a.para === no.chave);
  const campo = (t: string, v: ReactNode) => (
    <div key={t}>
      <dt>{t}</dt>
      <dd>{v || '—'}</dd>
    </div>
  );
  const i = rastreio.informacao;
  let campos: ReactNode[] = [];
  let link: [string, string] | null = null;
  if (no.tipo === 'INFORMACAO') {
    campos = [
      campo('Área responsável', i.area_nome),
      campo('Status', <SeloStatus status={i.status} />),
      campo('Criticidade', rotulo('criticidade', i.criticidade)),
      campo('Descrição', i.descricao),
      ...rastreio.responsaveis.map((r) => campo(PAPEL[r.papel] ?? r.papel, `${r.nome}${r.responsavel_tipo === 'EQUIPE' ? ' (equipe)' : ''}`)),
    ];
    link = [`#/informacoes?id=${encodeURIComponent(i.id)}`, 'Abrir informação'];
  } else if (no.tipo === 'DADO') {
    const d = no.ref as Dado;
    campos = [
      campo('Área', d.area_nome),
      campo('Status', <SeloStatus status={d.status} />),
      campo('Criticidade', rotulo('criticidade', d.criticidade)),
      campo('LGPD', rotulo('lgpd', d.lgpd)),
      campo('Atualização do dado', d.atualizacao.join(', ')),
      ...d.fontes.map((f) =>
        campo(
          `${TIPO_FONTE[f.tipo]}: ${f.nome}`,
          f.papel
            ? [PAPEL_SISTEMA[f.papel] ?? f.papel, f.fonte_oficial ? 'fonte oficial' : '', f.modulo ? `módulo ${f.modulo}` : '', f.atualizacao ? `atualiza: ${f.atualizacao}` : '']
                .filter(Boolean)
                .join(' · ')
            : 'Vinculado',
        ),
      ),
    ];
    link = ['#/informacoes?aba=dados', 'Abrir a aba Dados'];
  } else if (no.tipo === 'FONTE') {
    const f = no.ref as Fonte;
    campos = [campo('Tipo', TIPO_FONTE[f.tipo])];
    link = [`#/fontes?tipo=${f.tipo}&id=${encodeURIComponent(f.id)}`, 'Abrir fonte'];
  } else {
    const c = no.ref as Consumidor;
    campos = [campo('Tipo', nomeConsumidor(c)), campo('Finalidade de uso', c.finalidade), campo('Forma de consumo', c.forma_consumo_rotulo)];
  }

  return (
    <aside className="bloco mapa-detalhe" aria-label="Detalhes do item selecionado">
      <h3 className="bloco-titulo">Detalhes</h3>
      <p className="mapa-detalhe-nome">
        <strong>{no.titulo}</strong>
        <span className="subtitulo">{no.subtitulo}</span>
      </p>
      <dl className="ficha">{campos}</dl>
      <h4>Relacionamentos ({relacoes.length})</h4>
      <ul className="relacionamentos">
        {relacoes.length === 0 && <li>Nenhum.</li>}
        {relacoes.map((a) => (
          <li key={`${a.de}>${a.para}>${a.rotulo}`}>
            <Icone nome={a.de === no.chave ? 'mapa' : 'camadas'} /> {a.de === no.chave ? '→' : '←'} {nome.get(a.de === no.chave ? a.para : a.de)}
            {a.rotulo ? <span className="subtitulo">{a.rotulo}</span> : null}
          </li>
        ))}
      </ul>
      {link && (
        <a className="botao-detalhes" href={link[0]}>
          {link[1]} ›
        </a>
      )}
    </aside>
  );
}
