/** Ícones de linha simples (traço na cor do texto), sem dependência externa. Decorativos: o texto ao lado dá o sentido. */
const CAMINHOS: Record<string, string> = {
  inicio: 'M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10',
  documento: 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7',
  mapa: 'M12 5a2 2 0 1 0 0 .1M5 19a2 2 0 1 0 0 .1M19 19a2 2 0 1 0 0 .1M12 7l-6 10M12 7l6 10M7 19h10',
  banco: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  pessoa: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.6-6 8-6s8 2 8 6',
  tabela: 'M4 4h16v16H4zM4 10h16M4 15h16M10 10v10',
  camadas:'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5M3 17l9 5 9-5',
  engrenagem: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1',
  busca: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5',
  alerta: 'M12 3l10 18H2zM12 10v5M12 18v.1',
  filtro: 'M3 4h18l-7 9v6l-4 2v-8z',
  mais: 'M12 5v14M5 12h14',
  lampada: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z',
  sino: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
};

export function Icone({ nome, tamanho = 20 }: { nome: string; tamanho?: number }) {
  return (
    <svg className="icone" width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={CAMINHOS[nome] ?? ''} />
    </svg>
  );
}
