import { useState } from 'react';
import { Icone } from './Icone';

export type OpcaoMais = { id: string; nome: string };

/** Escolhe um item da lista e o inclui com o botão +; os incluídos aparecem como etiquetas removíveis. */
export function MaisLista({
  titulo,
  vazio,
  opcoes,
  valor,
  onChange,
  aoCadastrar,
  rotuloCadastrar = 'Cadastrar novo dado',
}: {
  titulo: string;
  vazio: string;
  opcoes: OpcaoMais[];
  valor: string[];
  onChange: (v: string[]) => void;
  aoCadastrar?: () => void;
  rotuloCadastrar?: string;
}) {
  const [escolhido, setEscolhido] = useState('');
  const nome = (id: string) => opcoes.find((o) => o.id === id)?.nome ?? id;
  return (
    <div className="largo multi">
      <span className="rotulo">{titulo}</span>
      <div className="mais-lista">
        <select value={escolhido} onChange={(e) => setEscolhido(e.target.value)} aria-label={titulo}>
          <option value="">{vazio}</option>
          {opcoes
            .filter((o) => !valor.includes(o.id))
            .map((o) => (
              <option key={o.id} value={o.id}>
                {o.nome}
              </option>
            ))}
        </select>
        <button
          type="button"
          aria-label={`Adicionar ${titulo}`}
          onClick={() => {
            if (!escolhido) return;
            onChange([...valor, escolhido]);
            setEscolhido('');
          }}
        >
          <Icone nome="mais" tamanho={18} />
        </button>
        {aoCadastrar && (
          <button type="button" className="neutro" onClick={aoCadastrar}>
            {rotuloCadastrar}
          </button>
        )}
      </div>
      <ul className="etiquetas">
        {valor.map((id) => (
          <li key={id}>
            {nome(id)}
            <button type="button" className="neutro" aria-label={`Remover ${nome(id)}`} onClick={() => onChange(valor.filter((x) => x !== id))}>
              ×
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
