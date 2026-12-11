import { type FormEvent, useState } from 'react';
import { ErroApi, entrarSenha, sair, trocarSenha } from './auth';

const MENSAGEM: Record<string, string> = {
  credenciais_invalidas: 'E-mail ou senha incorretos.',
  conta_bloqueada: 'Conta bloqueada por 15 minutos após várias tentativas. Tente mais tarde ou peça ao Administrador uma nova senha.',
  senha_atual_incorreta: 'A senha atual está incorreta.',
  senha_curta: 'A nova senha precisa ter pelo menos 10 caracteres.',
  senha_longa: 'A nova senha pode ter no máximo 128 caracteres.',
  senha_fraca: 'A nova senha precisa ter letras e números.',
  senha_igual_a_atual: 'A nova senha precisa ser diferente da atual.',
};
const mensagem = (e: unknown) => (e instanceof ErroApi ? (MENSAGEM[e.codigo] ?? `Não foi possível concluir (${e.codigo}).`) : 'Não foi possível falar com a API.');

/** Tela de entrada com e-mail e senha (modo senha da API). */
export function LoginSenha() {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setEnviando(true);
    setErro(null);
    try {
      await entrarSenha(email, senha);
    } catch (falha) {
      setErro(mensagem(falha));
      setSenha('');
      setEnviando(false);
    }
  };

  return (
    <section className="bloco login" aria-label="Entrar">
      <h2>Entrar</h2>
      <p className="ajuda">Use seu e-mail corporativo e a senha recebida do Administrador do DataMap.</p>
      {erro && (
        <p className="aviso erro" role="alert">
          {erro}
        </p>
      )}
      <form className="formulario" onSubmit={enviar}>
        <label className="largo">
          E-mail
          <input type="email" required autoComplete="username" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="largo">
          Senha
          <input type="password" required autoComplete="current-password" maxLength={128} value={senha} onChange={(e) => setSenha(e.target.value)} />
        </label>
        <div className="acoes">
          <button type="submit" disabled={enviando}>
            {enviando ? 'Entrando…' : 'Entrar'}
          </button>
        </div>
      </form>
    </section>
  );
}

/** Troca da própria senha. `obrigatoria`: senha provisória, sem opção de cancelar. */
export function TrocarSenha({ obrigatoria, fechar }: { obrigatoria: boolean; fechar?: () => void }) {
  const [form, setForm] = useState({ atual: '', nova: '', confirmar: '' });
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (form.nova !== form.confirmar) return setAviso({ tipo: 'erro', texto: 'A confirmação não confere com a nova senha.' });
    try {
      await trocarSenha(form.atual, form.nova);
      if (obrigatoria) return window.location.reload();
      setForm({ atual: '', nova: '', confirmar: '' });
      setAviso({ tipo: 'ok', texto: 'Senha alterada. As outras sessões abertas foram encerradas.' });
    } catch (falha) {
      setAviso({ tipo: 'erro', texto: mensagem(falha) });
    }
  };

  return (
    <section className="bloco login" aria-label="Trocar senha">
      <h2>Trocar senha</h2>
      <p className="ajuda">
        {obrigatoria ? 'Sua senha é provisória. Defina uma senha pessoal para continuar. ' : ''}
        Mínimo de 10 caracteres, com letras e números. Não reutilize senhas de outros sistemas.
      </p>
      {aviso && (
        <p className={`aviso ${aviso.tipo}`} role={aviso.tipo === 'erro' ? 'alert' : 'status'}>
          {aviso.texto}
        </p>
      )}
      <form className="formulario" onSubmit={enviar}>
        <label className="largo">
          Senha atual
          <input type="password" required autoComplete="current-password" maxLength={128} value={form.atual} onChange={(e) => setForm({ ...form, atual: e.target.value })} />
        </label>
        <label className="largo">
          Nova senha
          <input type="password" required minLength={10} maxLength={128} autoComplete="new-password" value={form.nova} onChange={(e) => setForm({ ...form, nova: e.target.value })} />
        </label>
        <label className="largo">
          Confirmar nova senha
          <input type="password" required minLength={10} maxLength={128} autoComplete="new-password" value={form.confirmar} onChange={(e) => setForm({ ...form, confirmar: e.target.value })} />
        </label>
        <div className="acoes">
          <button type="submit">Salvar nova senha</button>
          {obrigatoria ? (
            <button type="button" className="neutro" onClick={() => sair()}>
              Sair
            </button>
          ) : (
            <button type="button" className="neutro" onClick={fechar}>
              Fechar
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
