import { useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';

/**
 * Recertificação (Configurações, só Administrador): registros ativos sem edição há mais de 12 meses,
 * em três abas (Informações, Dados, Fontes de dados), com exportação em CSV. Editar o registro o tira da lista.
 */

type Linha = { tipo: string; id: string; nome: string; area_nome: string | null; atualizado_em: string };
const GRUPOS: [string, string][] = [
  ['informacoes', 'Informações'],
  ['dados', 'Dados'],
  ['fontes', 'Fontes de dados'],
];
const TIPO: Record<string, string> = { SISTEMA: 'Sistema', PLANILHA: 'Planilha', RELATORIO: 'Dashboard' };
const data = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');

/** CSV para Excel brasileiro: separador ponto e vírgula, BOM UTF-8 e aspas dobradas. */
export function gerarCsv(linhas: string[][]): Blob {
  const celula = (v: string) => `"${v.replace(/"/g, '""')}"`;
  return new Blob([`\uFEFF${linhas.map((l) => l.map(celula).join(';')).join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' });
}

export function Recertificacao({ secao }: { secao: string }) {
  const atual = GRUPOS.find(([id]) => id === secao) ?? GRUPOS[0];
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    setLinhas(null);
    setErro(null);
    apiAutenticada<Linha[]>(`/api/v1/recertificacao/${atual[0]}`)
      .then(setLinhas)
      .catch((e) => setErro(e instanceof ErroApi && e.codigo === 'acesso_negado' ? 'Acesso restrito aos administradores.' : 'Não foi possível carregar o relatório.'));
  }, [atual]);

  const fontes = atual[0] === 'fontes';
  const exportar = () => {
    if (!linhas) return;
    const cab = [...(fontes ? ['Tipo'] : []), 'Nome', 'Área responsável', 'Última atualização'];
    const corpo = linhas.map((l) => [...(fontes ? [TIPO[l.tipo] ?? l.tipo] : []), l.nome, l.area_nome ?? '', data(l.atualizado_em)]);
    const url = URL.createObjectURL(gerarCsv([cab, ...corpo]));
    const a = document.createElement('a');
    a.href = url;
    a.download = `recertificacao-${atual[0]}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div className="abas" role="tablist" aria-label="Recertificação">
        {GRUPOS.map(([id, titulo]) => (
          <a key={id} role="tab" aria-selected={id === atual[0]} href={`#/configuracoes?aba=recertificacao&secao=${id}`}>
            {titulo}
          </a>
        ))}
      </div>
      <section className="painel">
        <div className="titulo-painel">
          <h2>
            {atual[1]} sem edição há mais de 12 meses{linhas ? ` (${linhas.length})` : ''}
          </h2>
          <button type="button" className="neutro" onClick={exportar} disabled={!linhas?.length}>
            Exportar CSV
          </button>
        </div>
        <p className="ajuda">Só registros ativos. Ao editar o registro, a data de atualização é renovada e ele sai desta lista.</p>
        {erro && (
          <p className="aviso erro" role="alert">
            {erro}
          </p>
        )}
        {!linhas && !erro && <p>Carregando…</p>}
        {linhas && (
          <div className="tabela">
            <table>
              <thead>
                <tr>
                  {fontes && <th>Tipo</th>}
                  <th>Nome</th>
                  <th>Área responsável</th>
                  <th>Última atualização</th>
                </tr>
              </thead>
              <tbody>
                {linhas.length === 0 && (
                  <tr>
                    <td colSpan={fontes ? 4 : 3}>Nenhum registro sem edição há mais de 12 meses.</td>
                  </tr>
                )}
                {linhas.map((l) => (
                  <tr key={`${l.tipo}-${l.id}`}>
                    {fontes && <td>{TIPO[l.tipo] ?? l.tipo}</td>}
                    <td>{l.nome}</td>
                    <td>{l.area_nome ?? '—'}</td>
                    <td>{data(l.atualizado_em)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
