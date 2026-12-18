# Manual do usuário — J. Mendes DataMap

> **Versão 1.0 — MVP (09/12/2026, Etapa 13: Fechamento do MVP).** Cobre todas as funcionalidades do MVP. Itens das versões seguintes estão na seção 15.
> Para começar rápido, leia a seção **2.1 Primeiros passos**.
> As imagens estão indicadas por **[Imagem: …]** e serão capturadas depois, só com dados fictícios.

## 1. O que é o DataMap
O DataMap é o catálogo corporativo das informações da J. Mendes. Ele registra **informações** (indicadores), **dados**, **sistemas**, **planilhas** e **dashboards**. Também registra quem responde por cada um e como eles se ligam.
Todo registro nasce **Ativo**, sem etapa de aprovação; quem pode editar o registro pode **Inativá-lo** (seção 5).

> 🔒 **Proteção de dados (LGPD):** o DataMap guarda **descrições** das informações, nunca o conteúdo delas.
> Não escreva nomes de pessoas, CPF, salários ou qualquer dado pessoal em nomes, descrições ou comentários.

**Certo e errado no cadastro**
| ✅ Escreva assim | ❌ Nunca assim |
|---|---|
| Dado: *Salário base* — "Valor do salário contratual, por colaborador" | "Salário do João: R$ 8.500" |
| Planilha: localização `https://…/Controle de férias.xlsx` | Colar o conteúdo da planilha na descrição |
| Classificação LGPD: *Dados Pessoais* | Exemplos reais de CPF, matrícula ou endereço |
| Área consumidora: *Financeiro* | Lista de pessoas que recebem o relatório |

Se perceber um dado pessoal cadastrado por engano, edite o item (ou peça ao Curador) e avise a Segurança e Privacidade.

## 2. Acesso
1. Abra o endereço do DataMap informado pela equipe do projeto.
2. Clique em **Entrar** e use a sua conta corporativa Microsoft (a mesma do e-mail e do Teams).
3. No primeiro acesso você entra com o perfil **Consulta**: pode ver e pesquisar, mas não cadastrar. Para receber outro perfil, peça a um Administrador.
4. Para sair, clique em **Sair**.

**[Imagem: tela inicial com o botão Entrar]**

### 2.1 Primeiros passos (guia rápido)
Para quem vai cadastrar pela primeira vez (Curador, Dono ou Entrevistador). Não é preciso conhecimento técnico.
1. **Confira o seu perfil:** se você não vê botões como **Nova informação**, o seu perfil é só *Consulta*: peça ao Administrador o perfil da sua área.
2. **Pesquise antes de cadastrar:** use a caixa de pesquisa do topo. Se o item já existe, complete-o em vez de criar outro.
3. **Cadastre o mínimo:** nome e área bastam para criar o registro. Os demais campos podem ser completados depois.
4. **Ligue as peças:** a informação usa dados; o dado vem de um sistema ou de uma planilha (a fonte).
5. **Defina os responsáveis:** Dono e Curador.
7. **Acompanhe:** o **sino** no topo mostra o que espera por você (revisões a vencer).
8. **Muitos itens de uma vez?** Use a **Importação Excel** (seção 13.1).

| Para… | Vá em |
|---|---|
| Cadastrar um indicador ou resultado | Informações › Informações (seção 6) |
| Cadastrar um dado usado no cálculo | Informações › Dados (seção 7) |
| Cadastrar sistema, planilha ou dashboard | Fontes de dados (seções 7.1 a 7.3) |
| Ver de onde vem uma informação | Mapa de informações (seção 10.3) |

## 3. Perfis: o que cada um pode fazer
| Perfil | Vale para | Pode |
|---|---|---|
| **Consulta** | Todas as áreas | Ver, pesquisar, abrir fichas e exportar para Excel |
| **Curador** | Sua(s) área(s) | Cadastrar e editar informações, dados e sistemas |
| **Dono** | Sua(s) área(s) | Cadastrar e editar; confirmar a revisão periódica dos itens em que é Dono |
| **Entrevistador** | Sua(s) área(s) | Cadastrar e editar durante a coleta |
| **Segurança/Privacidade** | Todas as áreas | Consultar a auditoria detalhada dos itens |
| **Administrador** | Todas as áreas | Cadastrar áreas, pessoas, perfis e listas de opções |

O **perfil** diz o que você pode fazer numa área. O **papel** (Dono, Curador ou Técnico) diz por quais itens você responde. Os papéis são definidos no próprio item (seção 6).

## 4. Menu
O menu fica na barra lateral preta. No topo, o caminho (ex.: **DataMap / Fontes de dados / Sistemas**) mostra onde você está; clique em uma parte dele para voltar.

| Menu | Para quê | Situação |
|---|---|---|
| Visão geral | Página inicial: números do catálogo, pontos de atenção | Disponível |
| Informações | Lista com filtros por área responsável, **Consumidor** e status | Disponível |
| Dados | Dados que compõem as informações (antes aba de Informações) | Disponível |
| Mapa de informações | Fluxo de responsável, consumidor, informação, origem e dados em mapa mental (seção 10.3) | Disponível |
| Fontes de dados | Abas **Sistemas**, **Planilhas** e **Dashboards** | Disponível |
| Configurações | Abas **Geral**, **Cadastros auxiliares**, **Importação Excel**, **Perfis e permissões**, **Notificações** e **Auditoria** (quem não é Administrador vê Cadastros auxiliares e Importação Excel) | Disponível |

Endereços e favoritos antigos (ex.: o antigo menu Dado ou Sistema) abrem automaticamente a aba equivalente.

### 4.1 Visão geral
- **Filtros:** escolha a **Área responsável** e o **Status da informação** e clique em **Aplicar filtros**.
- **Cartões:** total de informações (por status), fontes de dados (ativas e inativas), áreas responsáveis e áreas consumidoras.
- **Status das informações:** gráfico com o total e a quantidade de cada status.
- **Fontes por tipo:** quantos sistemas, planilhas e dashboards existem; clique no tipo para abrir a lista.
- **Pontos de atenção:** informações em validação, devolvidas ou em rascunho e fontes inativas, com exemplos.
- **Informações mapeadas:** as últimas alteradas; clique no nome para ver a ficha.

A **caixa de pesquisa** fica no topo de todas as telas (seção 11).

## 5. Status de um item
Todo registro é **Ativo** assim que é cadastrado ou importado: não há etapa de rascunho nem validação. O status que aparece nas listas e nas fichas é **Ativo** ou **Inativo**.

- Quem pode editar o registro (perfil de escrita na área, ou Administrador) vê o botão **Inativar**. Ao acioná-lo, o registro passa a **Inativo**.
- Registro inativo não pode ser editado; quem pode editar vê **Reativar** para voltar a **Ativo**.

## 6. Cadastrar uma informação
No DataMap, **informação** é o que antes chamávamos de indicador: um número ou resultado acompanhado pela área (por exemplo, turnover).
1. Menu **Informações** → **Nova informação**.
2. Preencha **Nome** e **Área**. Só eles são obrigatórios agora; os demais campos podem ser completados depois.
3. Se tiver as informações, preencha também: Classificação da informação, Categoria da informação, Descrição, Fórmula, Criticidade, Frequência de apuração, Recertificação e **Áreas consumidoras** (as áreas que usam ou recebem a informação; marque quantas precisar). As opções de Classificação e Categoria ficam em **Configurações > Cadastros auxiliares > Listas controladas**.

Na lista de Informações, as colunas **Classificação** e **Categoria** mostram esses campos; a **descrição** aparece em um balão ao passar o mouse sobre o registro (ou ao navegar pelo teclado).
4. Clique em **Cadastrar**. A informação nasce **Ativa**.

**[Imagem: formulário Nova informação]**

### Encontrar uma informação
A lista mostra nome e descrição curta, área responsável, quantidade de dados vinculados, consumidores e status. Filtre por **Nome da informação**, **Área responsável**, **Consumidor** e **Incluir inativas**. **Limpar filtros** volta à lista completa. A lista mostra 10 itens por página.

### Completar a informação
Clique em **Ver mais detalhes ›** (ou na quantidade de dados vinculados). O detalhe tem as seções:
- **Dados gerais:** ficha da informação (inclusive as **Áreas consumidoras**) e resumo dos relacionamentos. O botão **Editar informação** altera os campos; **Inativar** desativa a informação.
- **Dados vinculados:** relaciona os dados usados no cálculo. Escolha o dado e clique em **Relacionar**. Ao menos um dado é exigido na submissão.
- **Origem:** de onde a informação vem. Escolha o **Tipo** (Planilha, Sistema ou Dashboard) e, em **Nome**, um dos registros já cadastrados daquele tipo; clique em **Incluir**. **Remover** desfaz a ligação.
- **Histórico e auditoria:** histórico, versões e auditoria (seção 9).
 informação não tem responsáveis próprios: Dono, Curador e Técnico ficam nos **dados** que a compõem. Quem confirma a revisão periódica da informação é qualquer pessoa com perfil **Dono na área responsável** (seção 9). Ser área consumidora não dá permissão de edição nem responsabilidade.

**‹ Voltar para informações** retorna à lista.


## 7. Cadastrar um dado
1. Menu **Dados** → **Novo dado**. A lista de dados tem filtros por nome, área, criticidade e LGPD e mostra 10 itens por página.
2. Preencha **Nome** e **Área** e clique em **Cadastrar**. O dado nasce **Ativo**.
3. Com **Editar**, complete a classificação: Criticidade, LGPD, Confidencialidade, Qualidade percebida, Confiabilidade, Frequência de atualização e Recertificação.
4. O botão **Informações** mostra as informações que usam o dado.
5. O botão **Sistemas** mostra e mantém os sistemas do dado (veja a seção 7.1).


> O nome de uma informação, dado, sistema ou planilha não pode se repetir na mesma área. Maiúsculas e acentos de caixa não fazem diferença.

## 7.0 Consultar as fontes de dados
Menu **Fontes de dados**, aba **Todas as fontes**: sistemas, planilhas e dashboards numa lista só, com área responsável, quantidade de dados e de informações vinculadas e status. Filtre por **Tipo de fonte**, **Fonte**, **Dado**, **Informação**, **Área responsável** e **Status**; **Limpar filtros** volta à lista completa.
- **Nova fonte** escolhe o tipo (sistema, planilha ou dashboard) e abre o cadastro na aba do tipo.
- **Ver mais detalhes ›** abre o detalhe da fonte, com as seções:
  - **Dados gerais:** ficha da fonte (inclui Dono e Responsável técnico), relacionamentos e, para sistema, os **Módulos**.
  - **Vínculos:** cada dado ligado à fonte com o papel do sistema, o **módulo de origem**, o **responsável pela atualização** e as informações que usam o dado; abaixo, as informações vinculadas e os consumidores delas. **Incluir ou remover vínculos** abre a manutenção dos vínculos.
  - **Histórico:** histórico e auditoria (seção 9).
- **Editar** (no detalhe) abre o formulário do item na aba do tipo.

### Módulos do sistema
No detalhe do sistema, seção **Dados gerais**, bloco **Módulos**: digite o nome e clique em **Incluir módulo**. O nome não se repete no mesmo sistema. Um módulo em uso em algum vínculo não pode ser removido: troque antes o módulo desses dados. Os módulos só mudam com o sistema ativo.

### Módulo de origem e responsável pela atualização
Na seção **Vínculos** do sistema, escolha em cada dado o **Módulo de origem** (um dos módulos do sistema) e o **Responsável pela atualização** (uma pessoa ativa). Os dois são opcionais e ficam gravados no vínculo dado ↔ sistema.

## 7.1 Cadastrar um sistema
1. Menu **Fontes de dados**, aba **Sistemas** → **Novo sistema**.
2. Preencha **Nome** e **Área proprietária** e clique em **Cadastrar**. O sistema nasce **Ativo**.
3. Com **Editar**, complete: Fabricante, Categoria (ERP, ALFRESCO, HCM), Criticidade, Ciclo de vida, Recertificação e Finalidade.
4. Registre só metadados: não informe senhas, endereços de acesso ou dados pessoais.


### Dados do sistema (origem, destino, consumo e fonte oficial)
- Na tela **Sistema**, botão **Dados**; ou na tela **Dado**, botão **Sistemas**. Os dois mostram o mesmo vínculo.
- Escolha o item, o **papel do sistema** (Origem, Destino ou Consumo) e, se for o caso, marque **Fonte oficial**. Um mesmo sistema pode ter mais de um papel para o mesmo dado.
- Se mais de um sistema for **fonte oficial** do mesmo dado, aparece o aviso **Conflito de fonte oficial**: combine com o Dono qual é a fonte e desmarque as demais. O aviso não impede o fluxo.
- Os vínculos só mudam com o item do lado em que você está ativo.

## 7.2 Cadastrar uma planilha crítica
1. Menu **Fontes de dados**, aba **Planilhas** → **Nova planilha**.
2. Preencha **Nome** e **Área** e clique em **Cadastrar**. A planilha nasce **Ativa**.
3. Em **Localização**, informe **só onde a planilha está**: um link (`https://…`, por exemplo do SharePoint) ou um caminho de rede ou de unidade (`G:\RH\Controle.xlsx`). O DataMap **nunca guarda o conteúdo** da planilha e não aceita anexos.
4. Complete Criticidade, Frequência de uso, Recertificação, Finalidade e **Risco** (ex.: cálculo manual, sem cópia de segurança).


### Ligações da planilha
- Na linha da planilha, os botões **Dados**, **Informações** e **Sistemas** mostram e mantêm as ligações.
- O botão **Planilhas** nas telas Dado, Informação e Sistema mostra a mesma ligação pelo outro lado.
- As ligações só mudam com o item do lado em que você está ativo.

## 7.3 Cadastrar um dashboard
1. Menu **Fontes de dados**, aba **Dashboards** → **Novo dashboard**.
2. Preencha **Nome** e **Área** e clique em **Cadastrar**. O dashboard nasce **Ativo**. O nome não pode se repetir na mesma área.
3. Em **Plataforma**, escolha o sistema onde o dashboard roda (ex.: Power BI). Cadastre a plataforma antes no menu **Sistema**, se ela não aparecer na lista.
4. Complete Criticidade, Frequência de uso, Recertificação, Finalidade e **Audiência** (quem usa o dashboard).


### Ligações do dashboard
- Na linha do dashboard, os botões **Informações** e **Dados** mostram e mantêm as ligações.
- O botão **Dashboards** nas telas Informação e Dado mostra a mesma ligação pelo outro lado.
- Na informação, a aba **Origem** (tipo Dashboard) registra em qual dashboard ela é apresentada.

## 7.4 Consultar uma área
1. Menu **Configurações**, aba **Cadastros auxiliares**, seção **Áreas**. À esquerda aparecem as **Gerências** com as áreas ligadas a elas e, em seguida, as áreas sem gerência.
2. Clique em uma gerência ou área. À direita aparecem:
   - os totais por tipo (Informação, Dado, Sistema, Planilha, Dashboard). Clique em um total para filtrar a lista;
   - os **ativos**. Ao abrir uma gerência, entram também os ativos das áreas ligadas a ela. Clique no nome para ver a ficha na Pesquisa;
   - os **responsáveis**: quem é Dono, Curador ou Técnico dos ativos e quem tem perfil na área.
3. A tela é só de consulta. Para incluir, renomear ou inativar áreas, o Administrador usa a seção **Cadastro de áreas e gerências**.

## 8. Responsáveis
Na lista de Dado, Sistema, Planilha ou Dashboard, clique em **Responsáveis** na linha do item. O botão funciona com o item ativo ou inativo. A mesma seção também aparece em **Editar**.
1. Escolha o papel (**Dono**, **Curador**, **Responsável técnico** ou, nos dados, **Atualização do dado**) e quem o assume, e clique em **Atribuir**.
   - Responsável técnico e Atualização do dado podem ser uma **pessoa** ou uma **equipe/grupo** (campo **Responsável é**).
   - Dono e Curador são sempre pessoas: o Dono responde pelo item e o Curador o mantém.
2. Cada item tem **um único Dono**. Para trocar, escolha a nova pessoa com o papel Dono e clique em **Substituir Dono**.
3. Para tirar alguém, clique em **Remover**.

Só quem pode cadastrar na área do item vê os botões de alteração; os demais veem apenas a lista. Toda troca fica registrada na auditoria.
A pessoa precisa ter o perfil correspondente na área do item. Por exemplo, para ser Dono, precisa do perfil Dono naquela área. Se a lista vier vazia, peça o perfil a um Administrador.

## 9. Histórico e auditoria
Abra o item e clique em **Histórico** (ou na aba **Histórico e auditoria**). Ali ficam o histórico do fluxo de aprovação anterior (registros antigos), as versões publicadas e a auditoria de alterações. A aprovação por etapas (submeter, aprovar, devolver) deixou de existir: os registros que estavam em Rascunho, em validação ou Devolvidos passaram a **Ativos**.

### Revisão periódica
- Ao publicar, o DataMap calcula a **próxima revisão**: data da publicação + periodicidade do item (trimestral, semestral ou anual) ou, se o item não tiver uma, a periodicidade padrão de Configurações.
- O **sino** do topo avisa o Dono e o Curador quando a revisão está perto de vencer ou vencida. Revisões vencidas também aparecem nos **Pontos de atenção** da Visão geral.
- Se nada mudou, o **Dono** clica em **Confirmar revisão sem alterações** em **Histórico**: o item continua ativo e a próxima revisão é recalculada. Se algo mudou, basta editar o registro.

### Sino de avisos
O sino no topo mostra, para você: revisões vencidas ou a vencer dos itens em que é Dono ou Curador. Clique no aviso para abrir o item. Os avisos ficam só dentro do DataMap; não há envio por e-mail nesta versão.

### Histórico e auditoria
- **Histórico do fluxo:** registros antigos de submissão, devolução e aprovação (feitos antes de 18/12/2026). Todos veem.
- **Auditoria de alterações:** mostra cada inclusão, alteração ou exclusão, com o valor antes e depois. Só os **responsáveis do item**, o **Administrador** e **Segurança/Privacidade** veem.
- O histórico e a auditoria **não podem ser alterados nem apagados** por ninguém.

## 10. Responsáveis e consumidores
Desde 14/12/2026 não há mais menus próprios de Responsáveis e Consumidores.
- **Por área ou consumidor:** na lista de **Informações**, use os filtros **Área responsável** e **Consumidor** (área). Para alterar as áreas consumidoras, edite a informação (seção 6). Os responsáveis ficam nos dados (seção 8).
- **Ativos sem Dono** (na **Visão geral**): lista os itens que ainda não têm Dono, com filtros por tipo e área.
- **Visão por pessoa** (na **Visão geral**): escolha uma pessoa (ou **Eu**) para ver os itens pelos quais ela responde e o papel em cada um.

## 10.1 Consumidores
Consumir uma informação não dá permissão de edição nem responsabilidade sobre ela. Filtre na lista de Informações (seção 10).

## 10.2 Equipes e grupos
Menu **Configurações**, aba **Cadastros auxiliares**, seção **Equipes e grupos**: lista as equipes e grupos com área, membros e quantos vínculos de responsabilidade e de consumo têm. Só o **Administrador** cadastra, edita, inativa e mantém os membros (botão **Membros**). Os membros não ganham permissão de edição no DataMap.

## 10.3 Mapa de informações
Mostra o fluxo de um recurso em formato de mapa mental. O recurso escolhido fica **no centro** e o fluxo se abre para os dois lados, sempre na ordem **Responsável ou Consumidor → Informação → Origem → Dados**: à esquerda ficam os itens que levam até o recurso; à direita, os que vêm depois dele.

1. Abra **Mapa de informações** no menu, escolha o **Tipo de recurso** (Informação, Responsável, Consumidor, Origem ou Dado) e o item. Também é possível clicar em **Abrir mapa** na lista ou no detalhe da informação.
2. Clique em um cartão (ou use Tab e Enter) para **ver os detalhes** dele dentro do próprio cartão; clique de novo para recolher. Os detalhes só aparecem por esse clique.
3. O botão redondo ao lado do cartão **expande ou recua** o ramo (mostra a quantidade de itens quando está recuado). **Expandir tudo** e **Recuar tudo** valem para o mapa inteiro.
4. Use **−** e **+** para o zoom e **Ajustar à tela** para caber o mapa na largura disponível.
5. **Exportar imagem** baixa o que está visível em PNG; **Exportar planilha** baixa todas as ligações do mapa em CSV (abre no Excel).

O mapa mostra apenas itens ativos e somente metadados; nenhum dado de negócio é exibido.

## 11. Pesquisa
1. Na **caixa de pesquisa do topo**, digite parte do nome ou da descrição e tecle Enter (ou clique em **Pesquisar**). Os acentos são opcionais.
2. Se quiser, filtre por tipo, área, criticidade e situação.
3. Clique no nome para abrir a **ficha**, com os campos, os responsáveis e as ligações com outros itens.
4. **Exportar Excel** gera uma planilha com o resultado da pesquisa.

> A planilha exportada é de uso interno: não a compartilhe fora da empresa.

## 12. Inativar um item
Na lista ou na ficha do item, clique em **Inativar** e confirme. Só vê o botão quem pode editar o registro.
O item some das listas, mas continua no histórico; a inativação fica registrada na auditoria como **exclusão**. Para vê-lo de novo, marque **Incluir inativos** na lista; para voltar a usá-lo, clique em **Reativar**.

## 13. Configurações (Administrador)
- **Geral:** nome do produto; padrões de cadastro (todo registro nasce Ativo); periodicidade padrão de revisão e dias do lembrete; página inicial que abre para todos.
- **Cadastros auxiliares:** Áreas (consulta, para todos), Equipes e grupos, **Cadastro de áreas e gerências** (dois níveis; uma Área pode ficar abaixo de uma Gerência ativa) e **Listas controladas** (criticidade, LGPD, frequências e demais listas).
- **Perfis e permissões:** use **Pré-cadastrar** com nome e e-mail corporativo; o vínculo com a conta acontece no primeiro login. Para dar acesso, use **Atribuir perfil** (por área ou para todas as áreas). As permissões do catálogo não alteram o acesso aos sistemas, planilhas e dashboards de origem.
- **Notificações:** liga ou desliga os avisos do sino (revisões).
- **Auditoria:** consulta de todas as inclusões, alterações e etapas do fluxo, com filtros por ação, objeto e período. Somente leitura.

### 13.1 Importação Excel (Curador, Dono, Entrevistador e Administrador)
1. Em **Configurações > Importação Excel**, clique em **Baixar modelo Excel**. O modelo tem as abas **Informações**, **Dados** e **Fonte de Dados** (Sistema, Planilha ou Dashboard), a aba **Listas** (áreas, pessoas e valores aceitos, com lista suspensa nas colunas de escolha única) e as **Instruções**.
2. Preencha uma linha por item. Colunas com * são obrigatórias. Use o nome exato da área e os valores da aba Listas (rótulo ou código). Os vínculos vão na própria linha: nas colunas de várias opções (Áreas Consumidoras, Dados vinculados, Origem da Informação, Origem do dado, Informações vinculadas) separe os nomes por ponto e vírgula (;). Registre só metadados: nunca dados pessoais nem o conteúdo das planilhas.
3. Clique em **Enviar arquivo preenchido** (.xlsx, até 5 MB e 500 linhas). O arquivo é lido no navegador e não fica guardado.
4. **Pré-validação:** o sistema mostra, por aba, quantas linhas estão prontas e lista cada problema com aba e linha: campo obrigatório, área ou valor de lista inválido, falta de permissão na área, **duplicidade** (já existe no catálogo ou repetido no arquivo), vínculo inválido ou já existente. Nada é gravado nesta etapa.
5. Com o arquivo sem erros, clique em **Confirmar importação**. Tudo entra de uma vez, como **Ativo** (se algo falhar, nada entra). Depois, complete os responsáveis pela tela.
- Dados vinculados, origens e informações vinculadas podem ser itens do catálogo ou de outra aba do próprio arquivo. Se uma fonte tiver o mesmo nome de outro tipo, escreva **Tipo: Nome** (ex.: Planilha: Folha).
- A coluna **Status** só aceita vazio ou Ativo. Dono e Curador do dado precisam ter o perfil na área do dado (um só de cada); o cargo é só conferência. Localização vale só para Planilha; Origem dos dados brutos, só para Planilha e Dashboard. **Consumidores** da Fonte de Dados não é importado (vem das informações vinculadas). Fonte do tipo Sistema ligada a dados entra como Origem, sem fonte oficial; ajuste papel e fonte oficial pela tela.
- Cada inclusão fica na auditoria, além de um registro **Importação** com o total por aba.

## 14. Mensagens comuns
| Mensagem | O que fazer |
|---|---|
| *Você não tem permissão para alterar … dessa área* | Peça o perfil Curador, Dono ou Entrevistador da área a um Administrador |
| *Já existe … com esse nome nessa área* | Use outro nome ou procure o item existente na Pesquisa |
| *Essa pessoa não tem o perfil exigido para o papel nessa área* | Peça ao Administrador o perfil para a pessoa |
| *Você não tem permissão de cadastro nesta área* (importação) | Corrija a área na linha ou peça o perfil da área ao Administrador |
| *Já existe no catálogo com este nome nesta área* (importação) | Remova a linha do arquivo ou complete o item existente pela tela |
| *Não foi possível falar com a API* | Verifique a conexão e tente de novo; se continuar, avise o suporte do projeto |

## 15. Próximas versões
O MVP termina aqui. Previstos para as versões seguintes (sujeitos às decisões do workshop de validação):
- **V1:** classificação e riscos com regras de bloqueio; recertificação com alertas por **e-mail**; exportação da Visão geral (Excel/PDF); consulta de auditoria e exportação completa (backup); filtros, linhagem e análise de impacto no Mapa.
- **V2:** oportunidades de melhoria (cadastro, prioridade e painel).

## 15.1 Glossário
| Termo | Significado |
|---|---|
| **Informação** | Indicador ou resultado acompanhado pela área (ex.: turnover) |
| **Dado** | Elemento usado para calcular a informação (ex.: data de desligamento) |
| **Fonte** | Onde o dado nasce ou fica: sistema, planilha ou dashboard |
| **Fonte oficial** | O sistema reconhecido como origem confiável de um dado |
| **Dono** | Quem responde pelo item e confirma a revisão periódica |
| **Curador** | Quem mantém o cadastro |
| **Responsável técnico** | Quem conhece a fonte e ajuda na parte técnica |
| **Consumidor** | Área que usa ou recebe a informação |
| **Ativo / Inativo** | Registro em uso / registro desativado (sem edição) |
| **Revisão periódica** | Confirmação, de tempos em tempos, de que o cadastro publicado continua correto |
| **Metadado** | Descrição de uma informação (nome, finalidade, onde está), nunca o conteúdo dela |

## 16. Suporte
Dúvidas sobre o uso: responsável pelo produto. Problemas de acesso: Administrador do DataMap.
