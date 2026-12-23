import { useEffect, useId, useRef, useState } from 'react';

export type OpcaoBusca = { id: string; rotulo: string };

const norm = (s: string) => s.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{Diacritic}/gu, '');

/**
 * Lista de escolha única com campo de busca dentro da própria lista (substitui o select quando são muitos registros).
 * Teclado: Enter escolhe o primeiro resultado; Esc fecha. Clicar fora também fecha.
 */
export function ListaBusca({
  titulo,
  opcoes,
  valor,
  onChange,
  vazio = 'Todos',
  rotuloValor,
}: {
  titulo: string;
  opcoes: OpcaoBusca[];
  valor: string;
  onChange: (id: string) => void;
  /** Texto da opção que limpa a escolha. */
  vazio?: string;
  /** Rótulo a mostrar quando o valor escolhido não está nas opções (ex.: reduzido por outro filtro). */
  rotuloValor?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState('');
  const raiz = useRef<HTMLDivElement>(null);
  const idLista = useId();

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => {
      if (raiz.current && !raiz.current.contains(e.target as Node)) setAberto(false);
    };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [aberto]);

  const atual = opcoes.find((o) => o.id === valor)?.rotulo ?? (valor ? rotuloValor : undefined);
  const achadas = opcoes.filter((o) => !busca.trim() || norm(o.rotulo).includes(norm(busca)));
  const escolher = (id: string) => {
    onChange(id);
    setAberto(false);
    setBusca('');
  };

  return (
    <div className="lista-busca" ref={raiz}>
      <span className="rotulo">{titulo}</span>
      <button
        type="button"
        className="lista-busca-botao"
        aria-expanded={aberto}
        aria-controls={idLista}
        onClick={() => setAberto(!aberto)}
      >
        <span className={atual ? '' : 'placeholder'}>{atual ?? vazio}</span>
        <span aria-hidden="true">▾</span>
      </button>
      {aberto && (
        <div
          className="lista-busca-painel"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setAberto(false);
          }}
        >
          {/* biome-ignore lint/a11y/noAutofocus: o foco vai para a busca ao abrir a lista */}
          <input type="search" autoFocus aria-label={`Buscar em ${titulo}`} placeholder="Buscar…" value={busca} onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              if (achadas[0]) escolher(achadas[0].id);
            }} />
          <ul id={idLista} aria-label={titulo}>
            <li>
              <button type="button" onClick={() => escolher('')}>
                {vazio}
              </button>
            </li>
            {achadas.length === 0 && <li className="sem-resultado">Nenhum resultado.</li>}
            {achadas.map((o) => (
              <li key={o.id}>
                <button type="button" className={o.id === valor ? 'marcado' : ''} aria-current={o.id === valor ? 'true' : undefined} onClick={() => escolher(o.id)}>
                  {o.rotulo}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
