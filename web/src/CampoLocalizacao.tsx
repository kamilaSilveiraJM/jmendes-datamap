import { useEffect, useRef, useState } from 'react';

/** Mesma regra da API (api/src/planilhas.ts): link http(s), caminho de rede (\\servidor\...) ou de unidade (X:\...). */
export function erroLocalizacao(v: string): string {
  const loc = v.trim();
  if (!loc) return '';
  if (/[\r\n]/.test(loc)) return 'Informe só a referência, em uma linha.';
  if (loc.includes(' > ')) return 'Isto parece o caminho de navegação do SharePoint. Abra o arquivo, clique em Compartilhar > Copiar link e cole o link aqui.';
  if (/^https?:\/\//i.test(loc)) return /\s/.test(loc) ? 'O link não pode ter espaços. Copie-o com Compartilhar > Copiar link.' : '';
  if (/^\\\\[^\\\s]+\\.+$/.test(loc) || /^[A-Za-z]:\\.+$/.test(loc)) return '';
  return 'Fora do padrão. Use um link (https://…) ou um caminho de rede (\\\\servidor\\pasta\\arquivo ou G:\\pasta\\arquivo).';
}

/** Campo Localização com validação durante o preenchimento e orientação sobre o padrão aceito. */
export function CampoLocalizacao({ value, onChange, exemplo }: { value: string; onChange: (e: { target: { value: string } }) => void; exemplo: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [visitado, setVisitado] = useState(false);
  const erro = erroLocalizacao(value);
  useEffect(() => ref.current?.setCustomValidity(erro), [erro]);
  const mostrar = erro && (visitado || value.trim().length > 8);
  return (
    <label className="largo">
      Localização (link ou caminho)
      <input
        ref={ref}
        required
        maxLength={500}
        placeholder={`https://… ou ${exemplo}`}
        value={value}
        aria-invalid={Boolean(mostrar)}
        onChange={onChange}
        onBlur={() => setVisitado(true)}
      />
      {mostrar && (
        <span className="aviso erro" role="alert">
          {erro}
        </span>
      )}
      <span className="ajuda">
        Aceitos: link (https://empresa.sharepoint.com/…/arquivo.xlsx), caminho de rede (\\servidor\pasta\arquivo.xlsx) ou unidade (G:\pasta\arquivo.xlsx), em uma linha. No SharePoint, use Compartilhar &gt; Copiar link; não cole o caminho de navegação (pasta &gt; pasta).
      </span>
    </label>
  );
}
