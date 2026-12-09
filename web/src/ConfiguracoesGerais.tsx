import { type FormEvent, type ReactNode, useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';

/** Configurações da Etapa 11: abas Geral, Notificações e Auditoria (só Admin; a API também valida). */
const API = '/api/v1/admin';

type Parametro = { chave: string; descricao: string; valor: string | null };
type Campo = { chave: string; rotulo: string; ajuda?: string } & (
  | { tipo: 'texto'; max?: number; padrao?: string }
  | { tipo: 'sim' }
  | { tipo: 'opcoes'; opcoes: [string, string][] }
);

const mensagem = (e: unknown) =>
  e instanceof ErroApi ? (e.codigo.endsWith('_invalido') || e.codigo.endsWith('_invalida') ? 'Valor inválido.' : `Erro (${e.codigo}).`) : 'Não foi possível falar com a API.';

/** Um grupo de parâmetros: grava só o que mudou, um parâmetro por vez (cada alteração é auditada). */
function FormParametros({ titulo, campos, antes }: { titulo: string; campos: Campo[]; antes?: ReactNode }) {
  const [salvos, setSalvos] = useState<Record<string, string>>({});
  const [valores, setValores] = useState<Record<string, string>>({});
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);

  const carregar = useCallback(async () => {
    const p = await apiAutenticada<Parametro[]>(`${API}/parametros`);
    const v = Object.fromEntries(p.map((x) => [x.chave, x.valor ?? '']));
    setSalvos(v);
    setValores(v);
  }, []);
  useEffect(() => {
    carregar().catch((e) => setAviso({ tipo: 'erro', texto: mensagem(e) }));
  }, [carregar]);

  const mudados = campos.filter((c) => (valores[c.chave] ?? '') !== (salvos[c.chave] ?? ''));
  const definir = (chave: string, v: string) => setValores({ ...valores, [chave]: v });
  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    try {
      for (const c of mudados) await apiAutenticada(`${API}/parametros/${c.chave}`, { metodo: 'PUT', corpo: { valor: valores[c.chave] } });
      setAviso({ tipo: 'ok', texto: 'Configurações salvas.' });
    } catch (erro) {
      setAviso({ tipo: 'erro', texto: mensagem(erro) });
    }
    await carregar().catch(() => {});
  };

  return (
    <form className="formulario painel" onSubmit={salvar}>
      <h2>{titulo}</h2>
      {antes}
      {campos.map((c) =>
        c.tipo === 'sim' ? (
          <label key={c.chave} className="marcar largo">
            <input type="checkbox" checked={valores[c.chave] === '1'} onChange={(e) => definir(c.chave, e.target.checked ? '1' : '0')} />
            {c.rotulo}
            {c.ajuda && <span className="ajuda"> {c.ajuda}</span>}
          </label>
        ) : c.tipo === 'opcoes' ? (
          <label key={c.chave}>
            {c.rotulo}
            <select value={valores[c.chave] ?? ''} onChange={(e) => definir(c.chave, e.target.value)}>
              {!c.opcoes.some(([v]) => v === valores[c.chave]) && <option value="">Selecione…</option>}
              {c.opcoes.map(([v, r]) => (
                <option key={v} value={v}>
                  {r}
                </option>
              ))}
            </select>
            {c.ajuda && <span className="ajuda">{c.ajuda}</span>}
          </label>
        ) : (
          <label key={c.chave}>
            {c.rotulo}
            <input required maxLength={c.max} value={valores[c.chave] ?? ''} placeholder={c.padrao} onChange={(e) => definir(c.chave, e.target.value)} />
            {c.ajuda && <span className="ajuda">{c.ajuda}</span>}
          </label>
        ),
      )}
      {aviso && (
        <p className={`aviso ${aviso.tipo} largo`} role={aviso.tipo === 'erro' ? 'alert' : 'status'}>
          {aviso.texto}
        </p>
      )}
      <div className="acoes">
        <button type="submit" disabled={mudados.length === 0}>
          Salvar
        </button>
      </div>
    </form>
  );
}

const PAGINAS: [string, string][] = [
  ['visao-geral', 'Visão geral'],
  ['informacoes', 'Informações'],
  ['mapa', 'Mapa de informações'],
  ['fontes', 'Fontes de dados'],
  ['responsaveis', 'Responsáveis'],
  ['consumidores', 'Consumidores'],
];
const PERIODICIDADE: [string, string][] = [
  ['TRIMESTRAL', 'Trimestral'],
  ['SEMESTRAL', 'Semestral'],
  ['ANUAL', 'Anual'],
];

export function ConfigGeral() {
  return (
    <>
      <FormParametros titulo="Identificação do catálogo" campos={[{ chave: 'produto_nome', rotulo: 'Nome do produto', tipo: 'texto', max: 60, padrao: 'J. Mendes DataMap' }]} />
      <FormParametros
        titulo="Padrões de cadastro"
        antes={
          <p className="ajuda largo">
            Status inicial: <strong>Rascunho</strong> (fixo). As exigências abaixo são conferidas quando o Curador submete o item para aprovação, não no rascunho.
          </p>
        }
        campos={[
          { chave: 'exigir_lgpd_na_submissao', rotulo: 'Exigir classificação LGPD (dados)', tipo: 'sim' },
          { chave: 'exigir_vinculo_na_submissao', rotulo: 'Exigir ao menos 1 vínculo (informação com dado; dado com fonte)', tipo: 'sim' },
          { chave: 'exigir_tecnico_na_submissao', rotulo: 'Exigir Responsável técnico', tipo: 'sim', ajuda: 'Sistemas sempre exigem.' },
        ]}
      />
      <FormParametros
        titulo="Revisão e validação"
        campos={[
          {
            chave: 'revisao_padrao',
            rotulo: 'Periodicidade padrão de revisão',
            tipo: 'opcoes',
            opcoes: PERIODICIDADE,
            ajuda: 'Usada quando o item não define a sua. A próxima revisão é calculada a cada publicação ou confirmação.',
          },
          { chave: 'alertas_dias', rotulo: 'Lembrete (dias antes do vencimento)', tipo: 'texto', max: 40, padrao: '30,15,5', ajuda: 'Separados por vírgula. O sino avisa a partir do maior valor.' },
        ]}
      />
      <FormParametros titulo="Preferências de visualização" campos={[{ chave: 'pagina_inicial', rotulo: 'Página inicial (para todos os usuários)', tipo: 'opcoes', opcoes: PAGINAS }]} />
    </>
  );
}

export function ConfigNotificacoes() {
  return (
    <FormParametros
      titulo="Avisos no sino do topo"
      antes={<p className="ajuda largo">Os avisos aparecem só dentro do DataMap. Envio por e-mail ou Teams depende de definição com TI e LGPD (AV-14).</p>}
      campos={[
        { chave: 'notificar_revisao', rotulo: 'Revisões a vencer e vencidas (para o Dono e o Curador do item)', tipo: 'sim' },
        { chave: 'notificar_fila', rotulo: 'Itens aguardando aprovação (Dono) e devolvidos para ajuste (Curador)', tipo: 'sim' },
      ]}
    />
  );
}

type Registro = { em: string; acao: string; objeto: string | null; pessoa_nome: string | null; mudancas: { campo: string; antes: unknown; depois: unknown }[] };
const ACOES: [string, string][] = [
  ['', 'Todas'],
  ['INCLUSAO', 'Inclusão'],
  ['ALTERACAO', 'Alteração'],
  ['EXCLUSAO', 'Exclusão'],
  ['SUBMISSAO', 'Submissão'],
  ['DEVOLUCAO', 'Devolução'],
  ['APROVACAO', 'Aprovação'],
  ['PUBLICACAO', 'Publicação'],
  ['IMPORTACAO', 'Importação'],
];
const valorTexto = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

export function ConfigAuditoria() {
  const [filtro, setFiltro] = useState({ acao: '', objeto: '', de: '', ate: '' });
  const [registros, setRegistros] = useState<Registro[] | null>(null);
  const [erro, setErro] = useState('');

  const buscar = useCallback(async (f: Record<string, string>) => {
    try {
      setRegistros(await apiAutenticada<Registro[]>(`${API}/auditoria?${new URLSearchParams(Object.entries(f).filter(([, v]) => v))}`));
      setErro('');
    } catch (e) {
      setErro(mensagem(e));
    }
  }, []);
  useEffect(() => {
    buscar({});
  }, [buscar]);

  const campo = (k: keyof typeof filtro) => ({ value: filtro[k], onChange: (e: { target: { value: string } }) => setFiltro({ ...filtro, [k]: e.target.value }) });

  return (
    <>
      <p className="ajuda">Registro somente leitura de inclusões, alterações e etapas do fluxo (os 200 mais recentes do filtro). Não pode ser alterado nem apagado.</p>
      <form
        className="formulario"
        onSubmit={(e) => {
          e.preventDefault();
          buscar(filtro);
        }}
      >
        <label>
          Ação
          <select {...campo('acao')}>
            {ACOES.map(([v, r]) => (
              <option key={v} value={v}>
                {r}
              </option>
            ))}
          </select>
        </label>
        <label>
          Objeto
          <input maxLength={40} placeholder="Ex.: INDICADOR, CONFIG_PARAMETRO" {...campo('objeto')} />
        </label>
        <label>
          De
          <input type="date" {...campo('de')} />
        </label>
        <label>
          Até
          <input type="date" {...campo('ate')} />
        </label>
        <div className="acoes">
          <button type="submit">Filtrar</button>
        </div>
      </form>
      {erro && (
        <p className="aviso erro" role="alert">
          {erro}
        </p>
      )}
      {registros && (
        <div className="tabela">
          <table>
            <thead>
              <tr>
                <th>Quando</th>
                <th>Quem</th>
                <th>Ação</th>
                <th>Objeto</th>
                <th>Mudanças</th>
              </tr>
            </thead>
            <tbody>
              {registros.length === 0 && (
                <tr>
                  <td colSpan={5}>Nenhum registro no filtro.</td>
                </tr>
              )}
              {registros.map((r, i) => (
                <tr key={`${r.em}-${i}`}>
                  <td>{new Date(r.em).toLocaleString('pt-BR')}</td>
                  <td>{r.pessoa_nome ?? '—'}</td>
                  <td>{ACOES.find(([v]) => v === r.acao)?.[1] ?? r.acao}</td>
                  <td>{r.objeto ?? '—'}</td>
                  <td>
                    {r.mudancas.length === 0
                      ? '—'
                      : r.mudancas.map((m) => (
                          <div key={m.campo}>
                            {m.campo}: {valorTexto(m.antes)} → {valorTexto(m.depois)}
                          </div>
                        ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** Cadastros auxiliares: Áreas (consulta), Equipes e, para o Admin, cadastro de áreas e listas controladas. */
export function CadastrosAuxiliares({ admin, secoes, secao }: { admin: boolean; secoes: [string, string, ReactNode][]; secao: string }) {
  const visiveis = admin ? secoes : secoes.filter(([id]) => id === 'areas' || id === 'equipes');
  const atual = visiveis.find(([id]) => id === secao) ?? visiveis[0];
  return (
    <>
      <div className="abas" role="tablist" aria-label="Cadastros auxiliares">
        {visiveis.map(([id, titulo]) => (
          <a key={id} role="tab" aria-selected={id === atual[0]} href={`#/configuracoes?aba=cadastros&secao=${id}`}>
            {titulo}
          </a>
        ))}
      </div>
      {atual[2]}
    </>
  );
}
