import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { ErroApi, apiAutenticada } from './auth';
import { Listas } from './Configuracoes';
import { ROTULO_PERFIL } from './perfis';

type Area = { id: string; nome: string; sigla: string | null; tipo: 'GERENCIA' | 'AREA'; parent_id: string | null; ativo: number };
type Vinculo = { perfil: string; area_id: string | null };
type Pessoa = {
  id: string;
  nome: string;
  email: string | null;
  cargo: string | null;
  area_id: string | null;
  ativo: number;
  acessou: boolean;
  tem_senha?: boolean;
  perfis: Vinculo[];
};

const MENSAGEM: Record<string, string> = {
  nome_obrigatorio: 'Informe o nome.',
  nome_duplicado: 'Já existe uma área ou gerência com esse nome.',
  tipo_invalido: 'Escolha o tipo.',
  gerencia_sem_pai: 'Gerência não fica abaixo de outra.',
  pai_deve_ser_gerencia_ativa: 'A área só pode ficar abaixo de uma gerência ativa.',
  gerencia_com_areas: 'Essa gerência tem áreas abaixo dela.',
  gerencia_com_areas_ativas: 'Inative antes as áreas dessa gerência.',
  email_obrigatorio: 'Informe o e-mail corporativo.',
  email_invalido: 'E-mail inválido.',
  email_duplicado: 'Já existe uma pessoa com esse e-mail.',
  area_invalida: 'Escolha uma área ativa.',
  nao_pode_inativar_a_si_mesmo: 'Você não pode inativar o seu próprio cadastro.',
  perfil_ja_atribuido: 'Essa pessoa já tem esse perfil nesse escopo.',
  admin_e_sempre_global: 'Administrador vale para todas as áreas.',
  nao_pode_remover_proprio_admin: 'Você não pode remover o seu próprio perfil de Administrador.',
  acesso_negado: 'Acesso restrito a administradores.',
  codigo_obrigatorio: 'Informe o código.',
  codigo_invalido: 'Código só aceita letras sem acento, números e _.',
  codigo_duplicado: 'Já existe um item com esse código nessa lista.',
  rotulo_obrigatorio: 'Informe o rótulo.',
  ordem_invalida: 'Ordem deve ser um número de 0 a 9999.',
  lista_sem_itens_ativos: 'A lista precisa de pelo menos um item ativo.',
  valor_obrigatorio: 'Informe o valor.',
  valor_invalido: 'Valor inválido.',
  login_por_senha_desligado: 'O login por senha não está ligado neste ambiente.',
  pessoa_sem_email: 'Cadastre o e-mail da pessoa antes de gerar a senha.',
  pessoa_inativa: 'Reative a pessoa antes de gerar a senha.',
  alertas_dias_invalido: 'Use até 5 números de 1 a 365, separados por vírgula.',
};
const mensagem = (e: unknown) =>
  e instanceof ErroApi ? (MENSAGEM[e.codigo] ?? `Erro ao salvar (${e.codigo}).`) : 'Não foi possível falar com a API.';

const API = '/api/v1/admin';

type Secao = 'areas' | 'pessoas' | 'listas';

/** Cadastros do Admin. Configurações mostra uma seção por vez (Cadastros auxiliares ou Perfis e permissões). */
export function Administracao({ meuId, secao, lista }: { meuId: string; secao: Secao; lista?: string }) {
  const aba = secao;
  const [areas, setAreas] = useState<Area[]>([]);
  const [pessoas, setPessoas] = useState<Pessoa[]>([]);
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);

  const carregar = useCallback(async () => {
    try {
      const [a, p] = await Promise.all([apiAutenticada<Area[]>(`${API}/areas`), apiAutenticada<Pessoa[]>(`${API}/pessoas`)]);
      setAreas(a);
      setPessoas(p);
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagem(e) });
    }
  }, []);
  useEffect(() => {
    carregar();
  }, [carregar]);

  /** Executa uma alteração, mostra o resultado e recarrega as listas. */
  const executar = async (acao: () => Promise<unknown>, sucesso: string) => {
    try {
      await acao();
      setAviso({ tipo: 'ok', texto: sucesso });
      await carregar();
      return true;
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagem(e) });
      return false;
    }
  };

  const nomeArea = (id: string | null) => (id ? (areas.find((a) => a.id === id)?.nome ?? '—') : '—');
  const props = { areas, executar, nomeArea };

  return (
    <>
      {aviso && (
        <p className={`aviso ${aviso.tipo}`} role={aviso.tipo === 'erro' ? 'alert' : 'status'}>
          {aviso.texto}
        </p>
      )}
      {aba === 'areas' && <Areas {...props} />}
      {aba === 'pessoas' && <Pessoas {...props} pessoas={pessoas} meuId={meuId} />}
      {aba === 'listas' && <Listas executar={executar} lista={lista ?? 'criticidade'} />}
    </>
  );
}

type Props = {
  areas: Area[];
  executar: (acao: () => Promise<unknown>, sucesso: string) => Promise<boolean>;
  nomeArea: (id: string | null) => string;
};

const VAZIO_AREA = { id: '', nome: '', sigla: '', tipo: 'AREA' as Area['tipo'], parent_id: '', ativo: true };

function Areas({ areas, executar, nomeArea }: Props) {
  const [form, setForm] = useState(VAZIO_AREA);
  const gerencias = areas.filter((a) => a.tipo === 'GERENCIA' && a.ativo && a.id !== form.id);

  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    const corpo = {
      nome: form.nome,
      sigla: form.sigla,
      tipo: form.tipo,
      parent_id: form.tipo === 'AREA' ? form.parent_id || null : null,
      ativo: form.ativo,
    };
    const ok = form.id
      ? await executar(() => apiAutenticada(`${API}/areas/${form.id}`, { metodo: 'PUT', corpo }), 'Alteração salva.')
      : await executar(() => apiAutenticada(`${API}/areas`, { metodo: 'POST', corpo }), 'Cadastro incluído.');
    if (ok) setForm(VAZIO_AREA);
  };

  return (
    <>
      <form className="formulario" onSubmit={salvar}>
        <h2>{form.id ? 'Editar' : 'Nova área ou gerência'}</h2>
        <label>
          Tipo
          <select value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value as Area['tipo'] })}>
            <option value="GERENCIA">Gerência</option>
            <option value="AREA">Área</option>
          </select>
        </label>
        <label>
          Nome
          <input required maxLength={120} value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
        </label>
        <label>
          Sigla
          <input maxLength={20} value={form.sigla} onChange={(e) => setForm({ ...form, sigla: e.target.value })} />
        </label>
        {form.tipo === 'AREA' && (
          <label>
            Gerência
            <select value={form.parent_id} onChange={(e) => setForm({ ...form, parent_id: e.target.value })}>
              <option value="">Sem gerência</option>
              {gerencias.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.nome}
                </option>
              ))}
            </select>
          </label>
        )}
        {form.id && (
          <label className="marcar">
            <input type="checkbox" checked={form.ativo} onChange={(e) => setForm({ ...form, ativo: e.target.checked })} />
            Ativa
          </label>
        )}
        <div className="acoes">
          <button type="submit">{form.id ? 'Salvar' : 'Incluir'}</button>
          {form.id && (
            <button type="button" className="neutro" onClick={() => setForm(VAZIO_AREA)}>
              Cancelar
            </button>
          )}
        </div>
      </form>

      <div className="tabela">
        <table>
          <thead>
            <tr>
              <th>Nome</th>
              <th>Tipo</th>
              <th>Gerência</th>
              <th>Situação</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {areas.length === 0 && (
              <tr>
                <td colSpan={5}>Nenhuma área cadastrada.</td>
              </tr>
            )}
            {areas.map((a) => (
              <tr key={a.id} className={a.ativo ? undefined : 'inativo'}>
                <td>
                  {a.nome}
                  {a.sigla ? ` (${a.sigla})` : ''}
                </td>
                <td>{a.tipo === 'GERENCIA' ? 'Gerência' : 'Área'}</td>
                <td>{nomeArea(a.parent_id)}</td>
                <td>{a.ativo ? 'Ativa' : 'Inativa'}</td>
                <td>
                  <button
                    type="button"
                    className="neutro"
                    onClick={() =>
                      setForm({ id: a.id, nome: a.nome, sigla: a.sigla ?? '', tipo: a.tipo, parent_id: a.parent_id ?? '', ativo: Boolean(a.ativo) })
                    }
                  >
                    Editar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

const VAZIO_PESSOA = { nome: '', email: '', cargo: '', area_id: '' };

function Pessoas({ areas, executar, nomeArea, pessoas, meuId }: Props & { pessoas: Pessoa[]; meuId: string }) {
  const [form, setForm] = useState(VAZIO_PESSOA);
  const [selecionada, setSelecionada] = useState<string | null>(null);
  const ativas = areas.filter((a) => a.ativo);
  const pessoa = pessoas.find((p) => p.id === selecionada);

  const incluir = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await executar(
      () => apiAutenticada(`${API}/pessoas`, { metodo: 'POST', corpo: { ...form, area_id: form.area_id || null } }),
      'Pessoa pré-cadastrada. O vínculo com a conta corporativa acontece no primeiro login.',
    );
    if (ok) setForm(VAZIO_PESSOA);
  };

  return (
    <>
      <form className="formulario" onSubmit={incluir}>
        <h2>Pré-cadastro</h2>
        <p className="ajuda">
          Com login por senha, só entra quem foi pré-cadastrado e recebeu senha provisória (botão Gerenciar). Com a conta
          corporativa, quem entra pela primeira vez vira Consulta; o pré-cadastro serve para já atribuir perfis.
        </p>
        <label>
          Nome
          <input required maxLength={120} value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
        </label>
        <label>
          E-mail corporativo
          <input required type="email" maxLength={254} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </label>
        <label>
          Cargo
          <input maxLength={120} value={form.cargo} onChange={(e) => setForm({ ...form, cargo: e.target.value })} />
        </label>
        <label>
          Área
          <select value={form.area_id} onChange={(e) => setForm({ ...form, area_id: e.target.value })}>
            <option value="">Sem área</option>
            {ativas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nome}
              </option>
            ))}
          </select>
        </label>
        <div className="acoes">
          <button type="submit">Pré-cadastrar</button>
        </div>
      </form>

      <div className="tabela">
        <table>
          <thead>
            <tr>
              <th>Nome</th>
              <th>E-mail</th>
              <th>Área</th>
              <th>Perfis</th>
              <th>Situação</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {pessoas.map((p) => (
              <tr key={p.id} className={p.ativo ? undefined : 'inativo'}>
                <td>{p.nome}</td>
                <td>{p.email ?? '—'}</td>
                <td>{nomeArea(p.area_id)}</td>
                <td>{p.perfis.map((v) => ROTULO_PERFIL[v.perfil] + (v.area_id ? ` (${nomeArea(v.area_id)})` : '')).join(', ')}</td>
                <td>{!p.ativo ? 'Inativa' : p.acessou ? 'Ativa' : 'Aguardando 1º login'}</td>
                <td>
                  <button type="button" className="neutro" onClick={() => setSelecionada(p.id)}>
                    Gerenciar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pessoa && (
        <GerenciarPessoa
          key={pessoa.id}
          pessoa={pessoa}
          ehVoce={pessoa.id === meuId}
          areas={ativas}
          executar={executar}
          nomeArea={nomeArea}
          fechar={() => setSelecionada(null)}
        />
      )}
    </>
  );
}

function GerenciarPessoa({
  pessoa,
  ehVoce,
  areas,
  executar,
  nomeArea,
  fechar,
}: Props & { pessoa: Pessoa; ehVoce: boolean; fechar: () => void }) {
  const [dados, setDados] = useState({ nome: pessoa.nome, cargo: pessoa.cargo ?? '', area_id: pessoa.area_id ?? '', ativo: Boolean(pessoa.ativo) });
  const [novo, setNovo] = useState({ perfil: 'CURADOR', area_id: '' });
  const base = `${API}/pessoas/${pessoa.id}`;
  const [provisoria, setProvisoria] = useState<string | null>(null);

  // A senha provisória só existe nesta resposta: não é gravada em claro nem pode ser vista de novo.
  const gerarSenha = async () => {
    const texto = pessoa.tem_senha
      ? `Gerar nova senha provisória para ${pessoa.nome}? A senha atual deixa de valer e as sessões abertas são encerradas.`
      : `Gerar senha provisória para ${pessoa.nome}?`;
    if (!window.confirm(texto)) return;
    let senha: string | null = null;
    const ok = await executar(async () => {
      senha = (await apiAutenticada<{ senha_provisoria: string }>(`${base}/senha`, { metodo: 'POST' })).senha_provisoria;
    }, 'Senha provisória gerada.');
    if (ok) setProvisoria(senha);
  };

  const salvar = (e: FormEvent) => {
    e.preventDefault();
    executar(() => apiAutenticada(base, { metodo: 'PUT', corpo: { ...dados, area_id: dados.area_id || null } }), 'Alteração salva.');
  };
  const atribuir = (e: FormEvent) => {
    e.preventDefault();
    executar(
      () => apiAutenticada(`${base}/perfis`, { metodo: 'POST', corpo: { perfil: novo.perfil, area_id: novo.area_id || null } }),
      'Perfil atribuído.',
    );
  };
  const remover = (v: Vinculo) => {
    const q = new URLSearchParams({ perfil: v.perfil, ...(v.area_id ? { area_id: v.area_id } : {}) });
    executar(() => apiAutenticada(`${base}/perfis?${q}`, { metodo: 'DELETE' }), 'Perfil removido.');
  };

  return (
    <section className="painel gerenciar" aria-label={`Gerenciar ${pessoa.nome}`}>
      <div className="titulo-painel">
        <h2>
          {pessoa.nome}
          {ehVoce ? ' (você)' : ''}
        </h2>
        <button type="button" className="neutro" onClick={fechar}>
          Fechar
        </button>
      </div>
      <p className="ajuda">E-mail: {pessoa.email ?? '—'} (é o login da pessoa e não é editável).</p>

      <form className="formulario" onSubmit={salvar}>
        <label>
          Nome
          <input required maxLength={120} value={dados.nome} onChange={(e) => setDados({ ...dados, nome: e.target.value })} />
        </label>
        <label>
          Cargo
          <input maxLength={120} value={dados.cargo} onChange={(e) => setDados({ ...dados, cargo: e.target.value })} />
        </label>
        <label>
          Área
          <select value={dados.area_id} onChange={(e) => setDados({ ...dados, area_id: e.target.value })}>
            <option value="">Sem área</option>
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nome}
              </option>
            ))}
          </select>
        </label>
        <label className="marcar">
          <input type="checkbox" checked={dados.ativo} disabled={ehVoce} onChange={(e) => setDados({ ...dados, ativo: e.target.checked })} />
          Ativa
        </label>
        <div className="acoes">
          <button type="submit">Salvar</button>
        </div>
      </form>

      <h3>Acesso por senha</h3>
      <p className="ajuda">
        {pessoa.tem_senha ? 'Tem senha cadastrada.' : 'Ainda sem senha.'} A senha provisória aparece uma única vez; entregue-a à pessoa por um canal
        seguro. Ela será obrigada a trocá-la no primeiro acesso.
      </p>
      {provisoria && (
        <output className="aviso ok">
          Senha provisória: <code>{provisoria}</code>
        </output>
      )}
      <div className="acoes">
        <button type="button" onClick={gerarSenha} disabled={!pessoa.ativo || !pessoa.email}>
          {pessoa.tem_senha ? 'Gerar nova senha provisória' : 'Gerar senha provisória'}
        </button>
      </div>

      <h3>Perfis</h3>
      <ul className="vinculos">
        {pessoa.perfis.map((v) => (
          <li key={`${v.perfil}-${v.area_id ?? ''}`}>
            {ROTULO_PERFIL[v.perfil]} — {v.area_id ? nomeArea(v.area_id) : 'todas as áreas'}
            <button
              type="button"
              className="neutro"
              disabled={ehVoce && v.perfil === 'ADMIN'}
              onClick={() => remover(v)}
              aria-label={`Remover ${ROTULO_PERFIL[v.perfil]}`}
            >
              Remover
            </button>
          </li>
        ))}
      </ul>
      <form className="formulario" onSubmit={atribuir}>
        <label>
          Perfil
          <select value={novo.perfil} onChange={(e) => setNovo({ perfil: e.target.value, area_id: e.target.value === 'ADMIN' ? '' : novo.area_id })}>
            {Object.entries(ROTULO_PERFIL).map(([id, rotulo]) => (
              <option key={id} value={id}>
                {rotulo}
              </option>
            ))}
          </select>
        </label>
        <label>
          Escopo
          <select value={novo.area_id} disabled={novo.perfil === 'ADMIN'} onChange={(e) => setNovo({ ...novo, area_id: e.target.value })}>
            <option value="">Todas as áreas</option>
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nome}
              </option>
            ))}
          </select>
        </label>
        <div className="acoes">
          <button type="submit">Atribuir perfil</button>
        </div>
      </form>
    </section>
  );
}
