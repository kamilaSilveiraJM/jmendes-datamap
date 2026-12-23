import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { apiAutenticada } from './auth';
import { Icone } from './Icone';
import type { ItemLista } from './Indicadores';
import type { Area } from './Indicadores';
import { ListaBusca } from './ListaBusca';
import { type Arvore, type Grafo, type NoMapa, ROTULO_FONTE, ROTULO_TIPO, type Reducao, SEM_REDUCAO, type Tipo, consumidorSubtipo, montarArvore, opcoes, todosNos } from './mapaGrafo';
import { useParametroRota } from './navegacao';
import { PAPEL } from './Responsaveis';
import { PAPEL_SISTEMA } from './VinculosDadoSistema';

/**
 * Mapa de informações em formato de mapa mental. O usuário filtra por um recurso (responsável, informação, origem,
 * dado ou consumidor); ele fica no centro e o fluxo se abre para os dois lados, na ordem
 * responsável/consumidor > informação > origem > dados. Cada ramo pode ser expandido ou recuado, e o detalhe de
 * cada cartão só aparece ao clicar nele. Zoom, ajustar à tela e exportar (PNG e CSV). Só metadados.
 */

const TIPOS: Tipo[] = ['INFORMACAO', 'CONSUMIDOR', 'ORIGEM', 'DADO'];
type FonteTipo = 'SISTEMA' | 'PLANILHA' | 'RELATORIO';
/** Campos que escolhem o centro do mapa (um só vale por vez). Planilha, Sistema e Dashboard são os tipos de Origem. */
const CAMPOS_CENTRO: { rotulo: string; tipo: Tipo; fonte?: FonteTipo }[] = [
  { rotulo: 'Informação', tipo: 'INFORMACAO' },
  { rotulo: 'Dado', tipo: 'DADO' },
  { rotulo: 'Planilha', tipo: 'ORIGEM', fonte: 'PLANILHA' },
  { rotulo: 'Sistema', tipo: 'ORIGEM', fonte: 'SISTEMA' },
  { rotulo: 'Dashboard', tipo: 'ORIGEM', fonte: 'RELATORIO' },
  { rotulo: 'Consumidor', tipo: 'CONSUMIDOR' },
];
const MIN = 0.3;
const MAX = 2;
const LIMITE_AUTO = 60; // acima disso, abre só dois níveis a partir do centro
const TURQUESA = 'rgb(0,101,121)';
const CINZA = '#c4ccd0';
const FONTE_SVG = "'Segoe UI', Arial, sans-serif";

type Estado = { arv: Arvore | null; abertos: Set<string>; detalhes: Set<string>; foco: string | null };
const ICONE_TIPO: Record<Tipo, string> = { RESPONSAVEL: 'pessoa', CONSUMIDOR: 'camadas', INFORMACAO: 'documento', ORIGEM: 'banco', DADO: 'tabela' };
/** O nó está no caminho entre o cartão em foco e o centro (a chave de cada nó é o caminho até ele). */
const noCaminho = (foco: string | null, chave: string) => foco !== null && (foco === chave || foco.startsWith(`${chave}/`));
type Ferramentas = {
  abertos: Set<string>;
  detalhes: Set<string>;
  foco: string | null;
  alternar: (chave: string) => void;
  alternarDetalhe: (chave: string) => void;
  campos: (no: NoMapa) => { linhas: [string, ReactNode][]; link: [string, string] | null };
};

const cortar = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function Mapa() {
  const tipoRota = useParametroRota('tipo') as Tipo;
  const idRota = useParametroRota('id');
  // Endereços antigos (ex.: tipo=RESPONSAVEL, que saiu dos filtros) abrem sem recurso escolhido.
  const tipoValido = TIPOS.includes(tipoRota);
  const tipo: Tipo = tipoValido ? tipoRota : 'INFORMACAO';
  const id = tipoValido || !tipoRota ? idRota : '';
  const [grafo, setGrafo] = useState<Grafo | null>(null);
  const [itens, setItens] = useState<ItemLista[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [reducao, setReducao] = useState<Reducao>(SEM_REDUCAO);
  const [erro, setErro] = useState<string | null>(null);
  const [escala, setEscala] = useState(1);
  const [natural, setNatural] = useState({ w: 0, h: 0 });
  const [estado, setEstado] = useState<Estado>({ arv: null, abertos: new Set(), detalhes: new Set(), foco: null });
  const manual = useRef(false); // true depois que a pessoa mexe no zoom: para de reajustar sozinho
  const area = useRef<HTMLDivElement>(null);
  const raiz = useRef<HTMLDivElement>(null);

  useEffect(() => {
    Promise.all([apiAutenticada<Grafo>('/api/v1/mapa/grafo'), apiAutenticada<ItemLista[]>('/api/v1/listas'), apiAutenticada<Area[]>('/api/v1/areas')])
      .then(([g, l, a]) => {
        setGrafo(g);
        setItens(l);
        setAreas(a);
      })
      .catch(() => setErro('Não foi possível carregar o mapa.'));
  }, []);

  const arvore = useMemo(() => (grafo && id ? montarArvore(grafo, tipo, id) : null), [grafo, tipo, id]);

  // Ao trocar de mapa, recomeça com o padrão de abertura (derivado na renderização, sem efeito extra).
  if (estado.arv !== arvore) {
    const nos = arvore ? todosNos(arvore) : [];
    const todos = arvore !== null && arvore.total <= LIMITE_AUTO;
    setEstado({ arv: arvore, abertos: new Set(nos.filter((n) => todos || n.nivel < 2).map((n) => n.no.chave)), detalhes: new Set(), foco: null });
  }
  const { abertos, detalhes, foco } = estado;
  const alternarEm = (campo: 'abertos' | 'detalhes') => (chave: string) =>
    setEstado((e) => {
      const novo = new Set(e[campo]);
      novo.has(chave) ? novo.delete(chave) : novo.add(chave);
      // Clicar no cartão também põe o caminho dele em destaque; clicar no centro limpa o destaque.
      const foco = campo === 'detalhes' ? (arvore && chave === arvore.centro.chave ? null : chave) : e.foco;
      return { ...e, [campo]: novo, foco };
    });

  const rotuloLista = (l: string, c: string | null) => (c ? (itens.find((i) => i.lista === l && i.codigo === c)?.rotulo ?? c) : '—');

  const ajustar = () => {
    if (!area.current || !raiz.current || area.current.clientWidth === 0 || raiz.current.offsetWidth === 0) return;
    const e = Math.min(area.current.clientWidth / raiz.current.offsetWidth, 1);
    // Em tela estreita não encolhe até ficar ilegível: mantém 60% e o mapa rola na horizontal.
    setEscala(Math.max(area.current.clientWidth < 700 ? 0.6 : MIN, Math.floor(e * 20) / 20));
  };
  // Ajusta ao abrir um mapa e quando o espaço muda (girar a tela, abrir ou fechar o menu), enquanto não houver zoom manual.
  // biome-ignore lint/correctness/useExhaustiveDependencies: ajustar lê só as referências do DOM
  useEffect(() => {
    manual.current = false;
    if (!arvore || !area.current || !raiz.current) return;
    ajustar();
    const a = new ResizeObserver(() => !manual.current && ajustar());
    const r = new ResizeObserver(() => raiz.current && setNatural({ w: raiz.current.offsetWidth, h: raiz.current.offsetHeight }));
    a.observe(area.current);
    r.observe(raiz.current);
    return () => {
      a.disconnect();
      r.disconnect();
    };
  }, [arvore]);
  const zoom = (f: (e: number) => number) => {
    manual.current = true;
    setEscala(f);
  };

  const campos: Ferramentas['campos'] = (no) => {
    if (!grafo) return { linhas: [], link: null };
    const campo = (t: string, v: ReactNode): [string, ReactNode] => [t, v || '—'];
    if (no.tipo === 'INFORMACAO') {
      const i = grafo.informacoes.find((x) => x.id === no.id);
      if (!i) return { linhas: [], link: null };
      return {
        linhas: [campo('Área responsável', i.area_nome), campo('Criticidade', rotuloLista('criticidade', i.criticidade)), campo('Descrição', i.descricao)],
        link: [`#/informacoes?id=${encodeURIComponent(i.id)}`, 'Abrir informação'],
      };
    }
    if (no.tipo === 'DADO') {
      const d = grafo.dados.find((x) => x.id === no.id);
      if (!d) return { linhas: [], link: null };
      return {
        linhas: [
          campo('Área', d.area_nome),
          campo('LGPD', rotuloLista('lgpd', d.lgpd)),
          campo('Atualização do dado', d.atualizacao.join(', ')),
        ],
        link: ['#/dados', 'Abrir Dados'],
      };
    }
    if (no.tipo === 'ORIGEM') {
      const [t, fid] = [no.id.split(':')[0], no.id.slice(no.id.indexOf(':') + 1)];
      const alvo = no.ctx.info ? (no.ctx.dados ?? []) : (no.ctx.dados ?? null);
      const rel = grafo.dado_fonte.filter((x) => x.tipo === t && x.id === fid && (alvo === null || alvo.includes(x.dado_id)) && x.papel);
      const nomeDado = (did: string) => grafo.dados.find((d) => d.id === did)?.nome ?? did;
      const linhas: [string, ReactNode][] = [campo('Tipo', ROTULO_FONTE[t] ?? t)];
      for (const x of rel.slice(0, 5)) {
        linhas.push(campo(nomeDado(x.dado_id), [PAPEL_SISTEMA[x.papel ?? ''] ?? x.papel, x.fonte_oficial ? 'fonte oficial' : '', x.modulo ? `módulo ${x.modulo}` : '', x.atualizacao ? `atualiza: ${x.atualizacao}` : ''].filter(Boolean).join(' · ')));
      }
      if (rel.length > 5) linhas.push(campo('Outros dados', `+${rel.length - 5}`));
      return { linhas, link: [`#/fontes?tipo=${t}&id=${encodeURIComponent(fid)}`, 'Abrir fonte'] };
    }
    if (no.tipo === 'RESPONSAVEL') {
      const rel = grafo.responsaveis.filter((r) => `${r.tipo}:${r.id}` === no.id && (!no.ctx.info || r.info_id === no.ctx.info));
      const papeis = [...new Set(rel.map((r) => PAPEL[r.papel] ?? r.papel))].join(', ');
      return { linhas: [campo('Tipo', no.subtipo), campo(no.ctx.info ? 'Papel na informação' : 'Papéis', papeis), ...(no.ctx.info ? [] : [campo('Informações', String(rel.length))])], link: null };
    }
    const rel = grafo.consumidores.filter((c) => `${c.tipo}:${c.id}` === no.id && (!no.ctx.info || c.info_id === no.ctx.info));
    const um = no.ctx.info ? rel[0] : null;
    return {
      linhas: um ? [campo('Tipo', consumidorSubtipo(um)), campo('Finalidade de uso', um.finalidade), campo('Forma de consumo', um.forma_consumo_rotulo)] : [campo('Tipo', no.subtipo), campo('Informações atendidas', String(rel.length))],
      link: null,
    };
  };
  const ferr: Ferramentas = { abertos, detalhes, foco, alternar: alternarEm('abertos'), alternarDetalhe: alternarEm('detalhes'), campos };

  const baixar = (blob: Blob, nome: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nome;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const arquivo = (ext: string) => `mapa-${(arvore?.centro.titulo ?? 'recurso').replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase()}.${ext}`;

  /** Desenha o que está visível (cartões e ligações) como SVG, medindo o DOM, e baixa em PNG. */
  const exportarImagem = () => {
    const el = raiz.current;
    if (!el || !arvore) return;
    const base = el.getBoundingClientRect();
    const p = (r: DOMRect) => ({ x: (r.left - base.left) / escala, y: (r.top - base.top) / escala, w: r.width / escala, h: r.height / escala });
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const cartoes = [...el.querySelectorAll<HTMLElement>('.mm-cartao')];
    const porChave = new Map(cartoes.map((c) => [c.dataset.chave ?? '', c]));
    let arestas = '';
    let formas = '';
    for (const c of cartoes) {
      const pai = porChave.get(c.dataset.pai ?? '');
      const r = p(c.getBoundingClientRect());
      if (pai) {
        const q = p(pai.getBoundingClientRect());
        const dir = c.dataset.lado === 'dir';
        const x1 = dir ? q.x + q.w : q.x;
        const x2 = dir ? r.x : r.x + r.w;
        const m = (x1 + x2) / 2;
        arestas += `<path d="M${x1},${q.y + q.h / 2} C${m},${q.y + q.h / 2} ${m},${r.y + r.h / 2} ${x2},${r.y + r.h / 2}" fill="none" stroke="${CINZA}" stroke-width="1.5"/>`;
      }
      const centro = c.classList.contains('mm-centro');
      const cab = c.querySelector('.mm-cab');
      const tipoTxt = cab?.querySelector('.mm-tipo')?.textContent ?? '';
      const titulo = cab?.querySelector('.mm-titulo')?.textContent ?? '';
      formas += `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="6" fill="${centro ? TURQUESA : '#fff'}" stroke="${centro ? '#000' : TURQUESA}" stroke-width="${centro ? 2 : 1}"/>`;
      formas += `<text x="${r.x + 10}" y="${r.y + 16}" font-size="10" fill="${centro ? '#fff' : '#555'}">${esc(cortar(tipoTxt, 40))}</text>`;
      formas += `<text x="${r.x + 10}" y="${r.y + 34}" font-size="13" font-weight="700" fill="${centro ? '#fff' : '#000'}">${esc(cortar(titulo, 32))}</text>`;
      for (const l of c.querySelectorAll<HTMLElement>('.mm-linha')) {
        const q = p(l.getBoundingClientRect());
        formas += `<text x="${r.x + 10}" y="${q.y + 13}" font-size="11" fill="#000">${esc(cortar(l.innerText.replace(/\s+/g, ' '), 38))}</text>`;
      }
    }
    const w = Math.ceil(el.offsetWidth);
    const h = Math.ceil(el.offsetHeight);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="${FONTE_SVG}"><rect width="${w}" height="${h}" fill="#fff"/>${arestas}${formas}</svg>`;
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = w * 2;
      canvas.height = h * 2;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.scale(2, 2);
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      canvas.toBlob((b) => b && baixar(b, arquivo('png')), 'image/png');
    };
    img.src = url;
  };

  /** Todas as ligações do mapa (mesmo as recuadas), na ordem do fluxo: quem vem antes > quem vem depois. */
  const exportarPlanilha = () => {
    if (!arvore) return;
    const csv = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const rotulo = (n: NoMapa) => (n.tipo === 'ORIGEM' ? `Origem (${n.subtipo})` : ROTULO_TIPO[n.tipo]);
    const linhas = new Set<string>();
    const percorrer = (pai: NoMapa, lado: 'dir' | 'esq') => {
      for (const f of pai.filhos) {
        const [de, para] = lado === 'dir' ? [pai, f] : [f, pai];
        linhas.add([rotulo(de), de.titulo, rotulo(para), para.titulo].map(csv).join(';'));
        percorrer(f, lado);
      }
    };
    const { centro, esquerda, direita } = arvore;
    for (const n of direita) {
      linhas.add([rotulo(centro), centro.titulo, rotulo(n), n.titulo].map(csv).join(';'));
      percorrer(n, 'dir');
    }
    for (const n of esquerda) {
      linhas.add([rotulo(n), n.titulo, rotulo(centro), centro.titulo].map(csv).join(';'));
      percorrer(n, 'esq');
    }
    const cab = ['Etapa de origem', 'Origem', 'Etapa de destino', 'Destino'].map(csv).join(';');
    baixar(new Blob([`﻿${[cab, ...linhas].join('\r\n')}`], { type: 'text/csv;charset=utf-8' }), arquivo('csv'));
  };

  const irPara = (t: Tipo, i?: string) => {
    window.location.hash = `#/mapa?tipo=${t}${i ? `&id=${encodeURIComponent(i)}` : ''}`;
  };
  const temFiltro = Boolean(id || reducao.area || reducao.categoria);
  // Zera os oito campos: o item que centraliza o mapa (endereço sem parâmetros) e os dois filtros que reduzem as listas.
  const limparFiltros = () => {
    setReducao(SEM_REDUCAO);
    if (id || tipoRota) window.location.hash = '#/mapa';
  };
  const expandirTudo = () => setEstado((e) => ({ ...e, abertos: new Set(arvore ? todosNos(arvore).map((n) => n.no.chave) : []) }));
  const recuarTudo = () => setEstado((e) => ({ ...e, abertos: new Set(), detalhes: new Set(), foco: null }));
  const naoAchou = grafo && id && !arvore;

  return (
    <>
      <div className="barra-filtros">
        {CAMPOS_CENTRO.map((c) => {
          // O campo ativo é o do tipo (e, na Origem, do tipo de fonte) do mapa aberto; os outros ficam vazios.
          const ativo = tipo === c.tipo && (!c.fonte || id.startsWith(`${c.fonte}:`));
          return (
            <ListaBusca
              key={c.rotulo}
              titulo={c.rotulo}
              opcoes={grafo ? opcoes(grafo, c.tipo, reducao, c.fonte) : []}
              valor={ativo ? id : ''}
              rotuloValor={arvore?.centro.titulo}
              onChange={(v) => irPara(c.tipo, v || undefined)}
            />
          );
        })}
        <ListaBusca
          titulo="Área responsável"
          vazio="Todas as áreas"
          opcoes={areas.map((a) => ({ id: a.id, rotulo: a.nome }))}
          valor={reducao.area}
          onChange={(v) => setReducao({ ...reducao, area: v })}
        />
        <ListaBusca
          titulo="Categoria da informação"
          vazio="Todas"
          opcoes={itens.filter((i) => i.lista === 'categoria_informacao').map((i) => ({ id: i.codigo, rotulo: i.rotulo }))}
          valor={reducao.categoria}
          onChange={(v) => setReducao({ ...reducao, categoria: v })}
        />
        <button type="button" className="neutro" disabled={!temFiltro} onClick={limparFiltros}>
          Limpar filtros
        </button>
      </div>
      {erro && (
        <p className="aviso erro" role="alert">
          {erro}
        </p>
      )}
      {naoAchou && (
        <p className="aviso erro" role="alert">
          Recurso não encontrado, inativo ou sem vínculos.
        </p>
      )}
      {!id && !erro && <p className="aviso info">Escolha um item em um dos campos (Informação, Dado, Planilha, Sistema, Dashboard ou Consumidor) para ver o fluxo: consumidor, informação, origem e dados.</p>}

      {arvore && (
        <section className="bloco mapa-quadro">
          <div className="mapa-ferramentas" role="toolbar" aria-label="Ferramentas do mapa">
            <div className="zoom">
              <button type="button" className="neutro" aria-label="Diminuir zoom" onClick={() => zoom((e) => Math.max(MIN, Math.round((e - 0.1) * 10) / 10))}>
                −
              </button>
              <span aria-live="polite">{Math.round(escala * 100)}%</span>
              <button type="button" className="neutro" aria-label="Aumentar zoom" onClick={() => zoom((e) => Math.min(MAX, Math.round((e + 0.1) * 10) / 10))}>
                +
              </button>
              <button
                type="button"
                className="neutro"
                onClick={() => {
                  manual.current = false;
                  ajustar();
                }}
              >
                Ajustar à tela
              </button>
            </div>
            <div className="zoom">
              <button type="button" className="neutro" onClick={expandirTudo}>
                Expandir tudo
              </button>
              <button type="button" className="neutro" onClick={recuarTudo}>
                Recuar tudo
              </button>
            </div>
            <span className="espaco" />
            <div className="exportar">
              <button type="button" className="neutro" onClick={exportarImagem}>
                Exportar imagem
              </button>
              <button type="button" className="neutro" onClick={exportarPlanilha}>
                Exportar planilha
              </button>
            </div>
          </div>
          <div className="mm-area" ref={area}>
            <div style={{ width: natural.w * escala, height: natural.h * escala }}>
              <div className="mm-raiz" ref={raiz} style={{ transform: `scale(${escala})`, transformOrigin: '0 0' }}>
                {arvore.esquerda.length > 0 && <Filhos nos={arvore.esquerda} lado="esq" pai={arvore.centro.chave} f={ferr} />}
                <Cartao no={arvore.centro} centro lado="dir" pai="" f={ferr} />
                {arvore.direita.length > 0 && <Filhos nos={arvore.direita} lado="dir" pai={arvore.centro.chave} f={ferr} />}
              </div>
            </div>
          </div>
          <p className="dica">
            Clique em um cartão para ver os detalhes; use o botão ao lado dele para expandir ou recuar o ramo.
            {arvore.esquerda.length === 0 && arvore.direita.length === 0 ? ' Este recurso ainda não tem vínculos.' : ''}
          </p>
        </section>
      )}
    </>
  );
}

function Filhos({ nos, lado, pai, f }: { nos: NoMapa[]; lado: 'esq' | 'dir'; pai: string; f: Ferramentas }) {
  const ativo = nos.some((n) => noCaminho(f.foco, n.chave));
  return (
    <ul className={`mm-filhos mm-${lado}${ativo ? ' mm-ativo' : ''}`}>
      {nos.map((n) => (
        <Ramo key={n.chave} no={n} lado={lado} pai={pai} f={f} />
      ))}
    </ul>
  );
}

function Ramo({ no, lado, pai, f }: { no: NoMapa; lado: 'esq' | 'dir'; pai: string; f: Ferramentas }) {
  const aberto = f.abertos.has(no.chave);
  return (
    <li className={noCaminho(f.foco, no.chave) ? 'mm-ativo' : undefined}>
      <Cartao no={no} lado={lado} pai={pai} f={f} />
      {no.filhos.length > 0 && (
        <button
          type="button"
          className="mm-toggle"
          aria-expanded={aberto}
          aria-label={`${aberto ? 'Recuar' : 'Expandir'} ${no.filhos.length} ${no.filhos.length === 1 ? 'item' : 'itens'} de ${no.titulo}`}
          onClick={() => f.alternar(no.chave)}
        >
          {aberto ? '−' : no.filhos.length}
        </button>
      )}
      {aberto && no.filhos.length > 0 && <Filhos nos={no.filhos} lado={lado} pai={no.chave} f={f} />}
    </li>
  );
}

function Cartao({ no, centro, lado, pai, f }: { no: NoMapa; centro?: boolean; lado: 'esq' | 'dir'; pai: string; f: Ferramentas }) {
  const aberto = f.detalhes.has(no.chave);
  const { linhas, link } = aberto ? f.campos(no) : { linhas: [], link: null };
  const tipoTxt = no.subtipo === ROTULO_TIPO[no.tipo] ? no.subtipo : `${ROTULO_TIPO[no.tipo]} · ${no.subtipo}`;
  return (
    <div className={`mm-cartao mm-t-${no.tipo.toLowerCase()}${centro ? ' mm-centro' : ''}${f.foco && !centro && !noCaminho(f.foco, no.chave) && !no.chave.startsWith(`${f.foco}/`) ? ' mm-esmaecido' : ''}${f.foco === no.chave ? ' mm-foco' : ''}`} data-chave={no.chave} data-pai={pai} data-lado={lado}>
      <button type="button" className="mm-cab" aria-expanded={aberto} onClick={() => f.alternarDetalhe(no.chave)}>
        <span className="mm-tipo">
          <Icone nome={ICONE_TIPO[no.tipo]} tamanho={13} /> {tipoTxt}
        </span>
        <span className="mm-titulo">{no.titulo}</span>
        <span className="mm-seta" aria-hidden="true" />
      </button>
      {aberto && (
        <div className="mm-detalhe">
          {linhas.map(([rot, val]) => (
            <div className="mm-linha" key={rot}>
              <span className="mm-rot">{rot}</span>
              <span className="mm-val">{val}</span>
            </div>
          ))}
          {link && (
            <a className="botao-detalhes" href={link[0]}>
              {link[1]} ›
            </a>
          )}
        </div>
      )}
    </div>
  );
}
