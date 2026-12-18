import { strToU8, unzipSync, zipSync } from 'fflate';

/**
 * Leitura e geração mínimas de .xlsx (Etapa 12, #28), só com texto: o suficiente para o modelo de importação.
 * Sem biblioteca de planilha (menos dependências; fflate com versão fixa). O arquivo é lido no navegador e não é enviado.
 */

/** `listas`: colunas (0, 1, ...) com lista suspensa, cada uma apontando para um intervalo (ex.: Listas!$B$2:$B$14), nas linhas 2 a 501. */
export type Aba = { nome: string; linhas: string[][]; larguras?: number[]; listas?: { coluna: number; ref: string }[] };

export const LIMITE_BYTES = 5 * 1024 * 1024;
const LIMITE_DESCOMPACTADO = 40 * 1024 * 1024;
/** Limites de leitura: o modelo tem até ~20 colunas e a importação aceita 500 linhas. */
const MAX_LINHA = 2000;
const MAX_COLUNA = 60;

const esc = (s: string) =>
  s
    // Remove caracteres de controle que o XML não aceita.
    // biome-ignore lint/suspicious/noControlCharactersInRegex: filtro intencional
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export const letra = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : letra(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)));
const indice = (ref: string) => [...ref.replace(/\d+$/, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** Gera um .xlsx; a primeira linha de cada aba sai em negrito e fixa. */
export function gerarXlsx(abas: Aba[]): Blob {
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const arquivos: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${abas
        .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
        .join('')}</Types>`,
    ),
    '_rels/.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${NS_R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    'xl/workbook.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="${NS}" xmlns:r="${NS_R}"><sheets>${abas
        .map((a, i) => `<sheet name="${esc(a.nome.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join('')}</sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${abas
        .map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS_R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
        .join('')}<Relationship Id="rId${abas.length + 1}" Type="${NS_R}/styles" Target="styles.xml"/></Relationships>`,
    ),
    // Estilo 1: cabeçalho em negrito, texto branco sobre Azul Turquesa (#006579).
    'xl/styles.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="${NS}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF006579"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    ),
  };
  abas.forEach((a, i) => {
    const cols = a.larguras?.length ? `<cols>${a.larguras.map((w, j) => `<col min="${j + 1}" max="${j + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
    const linhas = a.linhas
      .map(
        (l, r) =>
          `<row r="${r + 1}">${l
            .map((v, c) => (v === '' ? '' : `<c r="${letra(c)}${r + 1}" t="inlineStr"${r === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${esc(v)}</t></is></c>`))
            .join('')}</row>`,
      )
      .join('');
    const validacoes = a.listas?.length
      ? `<dataValidations count="${a.listas.length}">${a.listas
          .map((v) => `<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="${letra(v.coluna)}2:${letra(v.coluna)}501"><formula1>${esc(v.ref)}</formula1></dataValidation>`)
          .join('')}</dataValidations>`
      : '';
    arquivos[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="${NS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols}<sheetData>${linhas}</sheetData>${validacoes}</worksheet>`,
    );
  });
  return new Blob([zipSync(arquivos) as Uint8Array<ArrayBuffer>], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/** Lê o texto de todas as abas: nome da aba → linhas (a linha 1 é o cabeçalho). Células vazias viram ''. */
export async function lerXlsx(arquivo: File): Promise<Record<string, string[][]>> {
  if (arquivo.size > LIMITE_BYTES) throw new Error('arquivo_grande');
  let total = 0;
  let partes: Record<string, Uint8Array>;
  try {
    partes = unzipSync(new Uint8Array(await arquivo.arrayBuffer()), {
      // Só as partes de texto da planilha, com teto de tamanho (proteção contra arquivo compactado malicioso).
      filter: (f) => {
        total += f.originalSize;
        if (total > LIMITE_DESCOMPACTADO) throw new Error('arquivo_grande');
        return /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(f.name);
      },
    });
  } catch (e) {
    throw e instanceof Error && e.message === 'arquivo_grande' ? e : new Error('arquivo_invalido');
  }
  // O tamanho declarado no zip pode mentir: confere o tamanho real depois de descompactar.
  if (Object.values(partes).reduce((n, p) => n + p.length, 0) > LIMITE_DESCOMPACTADO) throw new Error('arquivo_grande');
  const xml = (nome: string) => (partes[nome] ? new DOMParser().parseFromString(new TextDecoder().decode(partes[nome]), 'application/xml') : null);
  const livro = xml('xl/workbook.xml');
  const rels = xml('xl/_rels/workbook.xml.rels');
  if (!livro || !rels) throw new Error('arquivo_invalido');
  const textoDe = (el: Element) =>
    [...el.getElementsByTagName('t')]
      .filter((t) => t.parentElement?.localName !== 'rPh') // ignora guias fonéticas
      .map((t) => t.textContent ?? '')
      .join('');
  const ss = xml('xl/sharedStrings.xml');
  const compartilhadas = ss ? [...ss.getElementsByTagName('si')].map(textoDe) : [];
  const alvo = new Map([...rels.getElementsByTagName('Relationship')].map((r) => [r.getAttribute('Id'), r.getAttribute('Target') ?? '']));

  const resultado: Record<string, string[][]> = {};
  for (const s of livro.getElementsByTagName('sheet')) {
    const id = s.getAttribute('r:id') ?? s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const caminho = (alvo.get(id) ?? '').replace(/^\/?(xl\/)?/, 'xl/');
    const doc = xml(caminho);
    if (!doc) continue;
    const linhas: string[][] = [];
    for (const row of doc.getElementsByTagName('row')) {
      const r = Number(row.getAttribute('r') ?? linhas.length + 1) - 1;
      if (!Number.isInteger(r) || r < 0) continue;
      if (r >= MAX_LINHA) throw new Error('arquivo_grande');
      const linha: string[] = [];
      let proxima = 0;
      for (const c of row.getElementsByTagName('c')) {
        const ref = c.getAttribute('r');
        const col = ref ? indice(ref) : proxima;
        if (col < 0 || col >= MAX_COLUNA) continue; // colunas além do modelo são ignoradas
        proxima = col + 1;
        const t = c.getAttribute('t');
        const v = c.getElementsByTagName('v')[0]?.textContent ?? '';
        const texto = t === 's' ? (compartilhadas[Number(v)] ?? '') : t === 'inlineStr' ? textoDe(c) : t === 'b' ? (v === '1' ? 'Sim' : 'Não') : v;
        linha[col] = texto.trim();
      }
      linhas[r] = Array.from(linha, (x) => x ?? '');
    }
    resultado[s.getAttribute('name') ?? ''] = Array.from(linhas, (l) => l ?? []);
  }
  return resultado;
}
