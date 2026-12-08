import { type ReactNode, useEffect, useState } from 'react';
import { Icone } from './Icone';

/** Padrão de lista da reformulação (Etapa 7): bloco com faixa de título e total, e paginação. */

export function BlocoLista({ icone, titulo, total, singular, plural, children }: { icone: string; titulo: string; total: number; singular: string; plural: string; children: ReactNode }) {
  return (
    <section className="bloco bloco-lista">
      <h2 className="bloco-titulo">
        <span className="titulo-com-icone">
          <Icone nome={icone} /> {titulo}
        </span>
        <span>
          {total} {total === 1 ? singular : plural}
        </span>
      </h2>
      {children}
    </section>
  );
}

/** Página atual de uma lista; volta à primeira quando a lista muda (novo filtro). */
export function usePaginacao<T>(lista: T[], porPagina = 10) {
  const [pagina, setPagina] = useState(1);
  // biome-ignore lint/correctness/useExhaustiveDependencies: reinicia a cada nova lista
  useEffect(() => setPagina(1), [lista]);
  const paginas = Math.max(1, Math.ceil(lista.length / porPagina));
  const atual = Math.min(pagina, paginas);
  return { itens: lista.slice((atual - 1) * porPagina, atual * porPagina), pagina: atual, paginas, porPagina, setPagina, total: lista.length };
}

export function Paginacao({ p, nome }: { p: ReturnType<typeof usePaginacao>; nome: string }) {
  if (p.total === 0) return null;
  const inicio = (p.pagina - 1) * p.porPagina + 1;
  const fim = Math.min(p.total, p.pagina * p.porPagina);
  const numeros = Array.from({ length: p.paginas }, (_, i) => i + 1).filter((n) => n === 1 || n === p.paginas || Math.abs(n - p.pagina) <= 2);
  return (
    <nav className="paginacao" aria-label={`Páginas de ${nome}`}>
      <span>
        Exibindo {inicio}–{fim} de {p.total} {nome}
      </span>
      <span className="paginas">
        <button type="button" className="neutro" aria-label="Página anterior" disabled={p.pagina === 1} onClick={() => p.setPagina(p.pagina - 1)}>
          ‹
        </button>
        {numeros.map((n, i) => (
          <span key={n}>
            {i > 0 && numeros[i - 1] !== n - 1 && <span aria-hidden="true"> … </span>}
            <button type="button" className={n === p.pagina ? '' : 'neutro'} aria-current={n === p.pagina ? 'page' : undefined} onClick={() => p.setPagina(n)}>
              {n}
            </button>
          </span>
        ))}
        <button type="button" className="neutro" aria-label="Próxima página" disabled={p.pagina === p.paginas} onClick={() => p.setPagina(p.pagina + 1)}>
          ›
        </button>
      </span>
    </nav>
  );
}
