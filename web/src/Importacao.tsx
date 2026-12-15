import { useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { LIMITE_BYTES, gerarXlsx, lerXlsx } from './xlsx';

/**
 * Importação Excel (Etapa 12, #28). Duas etapas: o arquivo é lido aqui no navegador e as linhas vão para a pré-validação
 * (nada é gravado); só depois da confirmação tudo entra como Rascunho, de uma vez. O arquivo não é enviado nem guardado.
 */
const API = '/api/v1/importacao';

type Coluna = { chave: string; titulo: string; obrigatorio?: boolean; lista?: string; ajuda?: string };
type AbaModelo = { id: string; titulo: string; colunas: Coluna[] };
type Modelo = { abas: AbaModelo[]; listas: Record<string, { codigo: string; rotulo: string }[]>; areas: string[]; max_linhas: number };
type Resultado = { aba: string; linha: number; nome: string; situacao: 'OK' | 'ERRO'; erro?: string };
type Validacao = { resultados: Resultado[]; validos: Record<string, number>; erros: number; pode_confirmar: boolean };

const NOME_LISTA: Record<string, string> = {
  criticidade: 'Criticidade',
  frequencia: 'Frequência',
  freq_recertificacao: 'Frequência de revisão',
  lgpd: 'LGPD',
  confidencialidade: 'Confidencialidade',
  qualidade: 'Qualidade',
  confiabilidade: 'Confiabilidade',
  categoria_sistema: 'Categoria de sistema',
  ciclo_vida: 'Ciclo de vida',
  classificacao_informacao: 'Classificação da informação',
  categoria_informacao: 'Categoria da informação',
};

const ERROS: Record<string, string> = {
  nome_obrigatorio: 'Nome não preenchido.',
  area_obrigatorio: 'Área não preenchida.',
  area_invalida: 'Área não encontrada no catálogo (ou inativa).',
  nome_duplicado_na_area: 'Já existe no catálogo com este nome nesta área.',
  duplicado_no_arquivo: 'Repetido no próprio arquivo.',
  acesso_negado: 'Você não tem permissão de cadastro nesta área.',
  localizacao_invalida: 'Localização deve ser um link (https://...) ou caminho de rede.',
  plataforma_invalido: 'Plataforma (sistema) não encontrada.',
  plataforma_ambiguo: 'Há mais de um sistema com este nome; cadastre o vínculo pela tela.',
  classificacao_invalido: 'Classificação da informação fora da lista.',
  categoria_invalido: 'Categoria da informação fora da lista.',
  vinculo_nao_permitido: 'Esses dois tipos não podem ser vinculados.',
  vinculo_ja_existe: 'Vínculo já existe no catálogo.',
  papel_obrigatorio: 'Informe o papel do sistema (Origem, Destino ou Consumo).',
  papel_invalido: 'Papel deve ser Origem, Destino ou Consumo.',
  tipo_a_invalido: 'Tipo A inválido.',
  tipo_b_invalido: 'Tipo B inválido.',
  area_a_invalida: 'Área A não encontrada.',
  area_b_invalida: 'Área B não encontrada.',
  item_a_nao_encontrado: 'Item A não encontrado (nem no catálogo, nem no arquivo).',
  item_b_nao_encontrado: 'Item B não encontrado (nem no catálogo, nem no arquivo).',
};
const textoErro = (c?: string) => (c ? (ERROS[c] ?? (c.endsWith('_invalido') || c.endsWith('_invalida') ? `Valor inválido em "${c.replace(/_invalid[oa]$/, '')}".` : c)) : '');
const ERROS_GERAIS: Record<string, string> = {
  importacao_vazia: 'Nenhuma linha preenchida nas abas do modelo.',
  importacao_muito_grande: 'Arquivo com linhas demais; divida em partes.',
  importacao_com_erros: 'O arquivo mudou ou tem erros; valide de novo.',
  arquivo_grande: 'Arquivo grande demais (limite de 5 MB).',
  arquivo_invalido: 'Não foi possível ler o arquivo. Use o modelo em .xlsx.',
  acesso_negado: 'Seu perfil não permite importar (só Curador, Dono, Entrevistador ou Administrador).',
};
const mensagem = (e: unknown) => {
  const c = e instanceof ErroApi ? e.codigo : e instanceof Error ? e.message : '';
  return ERROS_GERAIS[c] ?? (e instanceof ErroApi ? `Erro (${c}).` : 'Não foi possível ler o arquivo ou falar com a API.');
};

const chave = (s: string) => s.replace(/\*/g, '').trim().toLocaleLowerCase('pt-BR');
const cabecalho = (c: Coluna) => (c.obrigatorio ? `${c.titulo} *` : c.titulo);

function baixarModelo(m: Modelo) {
  const listas = Object.entries(m.listas);
  const maior = Math.max(m.areas.length, ...listas.map(([, v]) => v.length));
  const instrucoes = [
    ['Modelo de importação do catálogo'],
    [''],
    ['1. Preencha uma linha por item, nas abas de cada tipo. Colunas com * são obrigatórias.'],
    ['2. Use os nomes exatos das áreas e os valores da aba Listas (o código ou o rótulo).'],
    ['3. Registre só metadados: nome, finalidade e localização. Nunca cole dados pessoais nem o conteúdo das planilhas.'],
    ['4. Na aba Vínculos, ligue itens do catálogo ou do próprio arquivo (Tipo, Nome e Área de cada lado).'],
    ['5. Na tela de importação, envie o arquivo: o sistema mostra os erros e as duplicidades antes de gravar.'],
    ['6. Tudo entra como Rascunho; responsáveis e submissão são feitos depois, pela tela.'],
    [`Limite: ${m.max_linhas} linhas por arquivo.`],
    [''],
    ['Aba', 'Coluna', 'Obrigatória', 'Observação'],
    ...m.abas.flatMap((a) => a.colunas.map((c) => [a.titulo, c.titulo, c.obrigatorio ? 'Sim' : '', c.ajuda ?? (c.lista ? `Lista: ${NOME_LISTA[c.lista] ?? c.lista}` : '')])),
  ];
  const blob = gerarXlsx([
    { nome: 'Instruções', linhas: instrucoes, larguras: [22, 30, 12, 70] },
    ...m.abas.map((a) => ({ nome: a.titulo, linhas: [a.colunas.map(cabecalho)], larguras: a.colunas.map((c) => Math.max(16, c.titulo.length + 4)) })),
    {
      nome: 'Listas',
      linhas: [
        ['Áreas', ...listas.map(([l]) => NOME_LISTA[l] ?? l)],
        ...Array.from({ length: maior }, (_, i) => [m.areas[i] ?? '', ...listas.map(([, v]) => v[i]?.rotulo ?? '')]),
      ],
      larguras: [24, ...listas.map(() => 24)],
    },
  ]);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'modelo-importacao-datamap.xlsx';
  a.click();
  URL.revokeObjectURL(url);
}

/** Converte as abas lidas nas linhas da API, pelo título das abas e colunas do modelo. */
function montarLinhas(m: Modelo, planilha: Record<string, string[][]>) {
  const abas: Record<string, Record<string, string | number>[]> = {};
  const avisos: string[] = [];
  const porTitulo = new Map(Object.entries(planilha).map(([n, l]) => [chave(n), l]));
  for (const a of m.abas) {
    const linhas = porTitulo.get(chave(a.titulo));
    if (!linhas?.length) continue;
    const titulos = (linhas[0] ?? []).map(chave);
    const ignoradas = (linhas[0] ?? []).filter((t, i) => t && !a.colunas.some((c) => chave(c.titulo) === titulos[i]));
    if (ignoradas.length) avisos.push(`Aba ${a.titulo}: colunas ignoradas (${ignoradas.join(', ')}).`);
    const pos = a.colunas.map((c) => [c.chave, titulos.indexOf(chave(c.titulo))] as const);
    const itens = linhas
      .slice(1)
      .map((l, i) => ({ l, n: i + 2 }))
      .filter(({ l }) => l.some((v) => v))
      .map(({ l, n }) => Object.fromEntries([['_linha', n], ...pos.filter(([, i]) => i >= 0).map(([k, i]) => [k, l[i] ?? ''])]));
    if (itens.length) abas[a.id] = itens;
  }
  return { abas, avisos };
}

export function Importacao({ podeImportar }: { podeImportar: boolean }) {
  const [modelo, setModelo] = useState<Modelo | null>(null);
  const [arquivo, setArquivo] = useState('');
  const [abas, setAbas] = useState<Record<string, unknown[]> | null>(null);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [validacao, setValidacao] = useState<Validacao | null>(null);
  const [incluidos, setIncluidos] = useState<Record<string, number> | null>(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    if (podeImportar) apiAutenticada<Modelo>(`${API}/modelo`).then(setModelo, (e) => setErro(mensagem(e)));
  }, [podeImportar]);

  if (!podeImportar) return <p className="aviso info">A importação é feita por Curador, Dono, Entrevistador ou Administrador.</p>;
  const tituloAba = (id: string) => modelo?.abas.find((a) => a.id === id)?.titulo ?? id;

  async function escolher(f: File | undefined) {
    if (!f || !modelo) return;
    setErro('');
    setValidacao(null);
    setIncluidos(null);
    setAbas(null);
    setArquivo(f.name);
    setOcupado(true);
    try {
      const { abas: linhas, avisos: av } = montarLinhas(modelo, await lerXlsx(f));
      setAvisos(av);
      setAbas(linhas);
      setValidacao(await apiAutenticada<Validacao>(`${API}/validar`, { metodo: 'POST', corpo: { abas: linhas } }));
    } catch (e) {
      setErro(mensagem(e));
    } finally {
      setOcupado(false);
    }
  }

  async function confirmar() {
    if (!abas) return;
    setOcupado(true);
    try {
      const r = await apiAutenticada<{ incluidos: Record<string, number> }>(`${API}/confirmar`, { metodo: 'POST', corpo: { abas } });
      setIncluidos(r.incluidos);
      setValidacao(null);
      setAbas(null);
    } catch (e) {
      setErro(mensagem(e));
    } finally {
      setOcupado(false);
    }
  }

  const total = validacao ? Object.values(validacao.validos).reduce((a, b) => a + b, 0) : 0;
  const comErro = validacao?.resultados.filter((r) => r.situacao === 'ERRO') ?? [];

  return (
    <>
      <p className="ajuda">
        Cadastre vários itens de uma vez a partir do modelo Excel. O arquivo é lido no seu navegador e não fica guardado. Primeiro o sistema confere tudo e mostra os
        problemas e as duplicidades; só depois da sua confirmação os itens entram, todos como Rascunho.
      </p>
      <p className="aviso info">Registre só metadados (nome, finalidade, localização). Nunca inclua dados pessoais nem o conteúdo de planilhas.</p>
      <div className="acoes">
        <button type="button" disabled={!modelo} onClick={() => modelo && baixarModelo(modelo)}>
          Baixar modelo Excel
        </button>
        <label className="botao-arquivo">
          {arquivo ? 'Escolher outro arquivo' : 'Enviar arquivo preenchido'}
          <input
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            disabled={!modelo || ocupado}
            onChange={(e) => {
              escolher(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
        <span className="ajuda">Até {LIMITE_BYTES / 1024 / 1024} MB.</span>
      </div>
      {ocupado && <p>Processando…</p>}
      {erro && (
        <p className="aviso erro" role="alert">
          {erro}
        </p>
      )}
      {avisos.map((a) => (
        <p key={a} className="aviso info">
          {a}
        </p>
      ))}
      {incluidos && (
        <output className="aviso ok">
          Importação concluída: {Object.entries(incluidos).map(([a, n]) => `${n} em ${tituloAba(a)}`).join(', ')}. Os itens estão em Rascunho; complete os responsáveis e
          submeta pela tela de cada um.
        </output>
      )}
      {validacao && (
        <section aria-label="Resultado da pré-validação">
          <h3>Pré-validação de {arquivo}</h3>
          <div className="tabela">
            <table>
              <thead>
                <tr>
                  <th>Aba</th>
                  <th>Prontas para importar</th>
                  <th>Com problema</th>
                </tr>
              </thead>
              <tbody>
                {[...new Set(validacao.resultados.map((r) => r.aba))].map((a) => (
                  <tr key={a}>
                    <td>{tituloAba(a)}</td>
                    <td>{validacao.validos[a] ?? 0}</td>
                    <td>{validacao.resultados.filter((r) => r.aba === a && r.situacao === 'ERRO').length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {comErro.length > 0 && (
            <>
              <p className="aviso erro" role="alert">
                {comErro.length} linha(s) com problema. Corrija no arquivo e envie de novo: a importação só é feita com o arquivo sem erros.
              </p>
              <div className="tabela">
                <table>
                  <thead>
                    <tr>
                      <th>Aba</th>
                      <th>Linha</th>
                      <th>Item</th>
                      <th>Problema</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comErro.map((r) => (
                      <tr key={`${r.aba}-${r.linha}`}>
                        <td>{tituloAba(r.aba)}</td>
                        <td>{r.linha}</td>
                        <td>{r.nome || '—'}</td>
                        <td>{textoErro(r.erro)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {validacao.pode_confirmar && (
            <div className="acoes">
              <button type="button" disabled={ocupado} onClick={confirmar}>
                Confirmar importação de {total} item(ns)
              </button>
              <button
                type="button"
                className="neutro"
                onClick={() => {
                  setValidacao(null);
                  setAbas(null);
                  setArquivo('');
                }}
              >
                Cancelar
              </button>
            </div>
          )}
        </section>
      )}
    </>
  );
}
