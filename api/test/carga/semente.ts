// Catálogo fictício para os testes de desempenho (#44). Nenhum dado real: nomes gerados a partir de palavras genéricas.
// Mesma distribuição da POC do D1 (docs/poc_d1.md): indicador 20%, dado 35%, sistema 3%; áreas = máx(20, N/250);
// pessoas = máx(50, N/20); 3 dados por indicador; 1 a 2 áreas consumidoras; origem oficial + 50% de consumo por dado;
// Dono e Curador por ativo. Poucos sistemas concentram as ligações, como acontece com um ERP.

type Sql = { exec(sql: string): void; prepare(sql: string): { run(...p: unknown[]): unknown } };

const PALAVRAS = ['receita', 'custo', 'folha', 'turnover', 'estoque', 'vendas', 'margem', 'absenteismo', 'headcount', 'prazo', 'contrato', 'frota', 'obra', 'compras', 'caixa'];
const CRITICIDADE = ['BAIXA', 'MEDIA', 'ALTA', 'CRITICA'];
const LGPD = ['NAO_PESSOAL', 'PESSOAL', 'PESSOAL_SENSIVEL', 'ANONIMIZADO'];
const STATUS = ['RASCUNHO', 'SUBMETIDO', 'PUBLICADO', 'PUBLICADO', 'PUBLICADO'];

/** Gerador determinístico (mulberry32): a mesma semente gera o mesmo catálogo em toda execução. */
function aleatorio(semente: number) {
  let s = semente;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Catalogo = { indicadores: string[]; dados: string[]; sistemas: string[]; areas: string[]; sistemaMaisUsado: string };

export function semearCatalogo(sql: Sql, ativos: number): Catalogo {
  const rnd = aleatorio(44);
  const pick = <T>(l: T[]) => l[Math.floor(rnd() * l.length)];
  // Viés: o quadrado concentra as escolhas nos primeiros itens (sistemas muito usados).
  const enviesado = <T>(l: T[]) => l[Math.floor(rnd() * rnd() * l.length)];
  const nome = (prefixo: string, i: number) => `${prefixo} ${pick(PALAVRAS)} ${pick(PALAVRAS)} ${String(i).padStart(5, '0')}`;

  const nAreas = Math.max(20, Math.floor(ativos / 250));
  const nPessoas = Math.max(50, Math.floor(ativos / 20));
  const nInd = Math.floor(ativos * 0.2);
  const nDado = Math.floor(ativos * 0.35);
  const nSis = Math.max(3, Math.floor(ativos * 0.03));

  const areas = Array.from({ length: nAreas }, (_, i) => `ca${i}`);
  const pessoas = Array.from({ length: nPessoas }, (_, i) => `cp${i}`);
  const sistemas = Array.from({ length: nSis }, (_, i) => `cs${i}`);
  const dados = Array.from({ length: nDado }, (_, i) => `cd${i}`);
  const indicadores = Array.from({ length: nInd }, (_, i) => `ci${i}`);

  sql.exec('BEGIN');
  try {
    const area = sql.prepare('INSERT INTO area (id, nome) VALUES (?, ?)');
    areas.forEach((id, i) => area.run(id, `Área fictícia ${String(i).padStart(3, '0')}`));
    const pessoa = sql.prepare('INSERT INTO pessoa (id, nome, area_id) VALUES (?, ?, ?)');
    pessoas.forEach((id, i) => pessoa.run(id, `Pessoa fictícia ${i}`, pick(areas)));

    const responsavel = sql.prepare('INSERT INTO ativo_responsavel (tipo_ativo, ativo_id, pessoa_id, papel) VALUES (?, ?, ?, ?)');
    const responsaveis = (tipo: string, id: string) => {
      const dono = pick(pessoas);
      let curador = pick(pessoas);
      if (curador === dono) curador = pessoas[(pessoas.indexOf(dono) + 1) % pessoas.length];
      responsavel.run(tipo, id, dono, 'DONO');
      responsavel.run(tipo, id, curador, 'CURADOR');
    };

    const sistema = sql.prepare('INSERT INTO sistema (id, nome, area_id, criticidade, status) VALUES (?, ?, ?, ?, ?)');
    sistemas.forEach((id, i) => {
      sistema.run(id, nome('Sistema', i), pick(areas), pick(CRITICIDADE), 'PUBLICADO');
      responsaveis('SISTEMA', id);
    });

    const dado = sql.prepare('INSERT INTO dado (id, nome, descricao, area_id, criticidade, lgpd, status) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const dadoSistema = sql.prepare('INSERT OR IGNORE INTO dado_sistema (dado_id, sistema_id, papel, fonte_oficial) VALUES (?, ?, ?, ?)');
    dados.forEach((id, i) => {
      dado.run(id, nome('Dado', i), `Descrição fictícia de ${pick(PALAVRAS)}`, pick(areas), pick(CRITICIDADE), pick(LGPD), pick(STATUS));
      responsaveis('DADO', id);
      dadoSistema.run(id, enviesado(sistemas), 'ORIGEM', 1);
      if (rnd() < 0.5) dadoSistema.run(id, enviesado(sistemas), 'CONSUMO', 0);
    });

    const indicador = sql.prepare('INSERT INTO indicador (id, nome, descricao, area_id, criticidade, status) VALUES (?, ?, ?, ?, ?, ?)');
    const indDado = sql.prepare('INSERT OR IGNORE INTO indicador_dado (indicador_id, dado_id) VALUES (?, ?)');
    const consumidor = sql.prepare('INSERT OR IGNORE INTO indicador_consumidor (indicador_id, area_id) VALUES (?, ?)');
    indicadores.forEach((id, i) => {
      indicador.run(id, nome('Indicador', i), `Indicador fictício de ${pick(PALAVRAS)}`, pick(areas), pick(CRITICIDADE), pick(STATUS));
      responsaveis('INDICADOR', id);
      for (let k = 0; k < 3; k++) indDado.run(id, pick(dados));
      consumidor.run(id, pick(areas));
      if (rnd() < 0.5) consumidor.run(id, pick(areas));
    });
    sql.exec('COMMIT');
  } catch (e) {
    sql.exec('ROLLBACK');
    throw e;
  }
  return { indicadores, dados, sistemas, areas, sistemaMaisUsado: sistemas[0] };
}
