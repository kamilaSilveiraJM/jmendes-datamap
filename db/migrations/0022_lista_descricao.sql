-- Descrição dos itens das listas controladas (15/12/2026): aparece como dica ao passar o mouse sobre o valor
-- nos detalhes do dado e da informação. Editável em Configurações > Cadastros auxiliares.
ALTER TABLE config_lista ADD COLUMN descricao TEXT;

UPDATE config_lista SET descricao = 'Mede desempenho, resultado ou tendência. Possui fórmula, periodicidade e normalmente uma meta.' WHERE lista = 'classificacao_informacao' AND codigo = 'INDICADOR';
UPDATE config_lista SET descricao = 'Utilizado para acompanhamento e execução de atividades operacionais.' WHERE lista = 'classificacao_informacao' AND codigo = 'CONTROLE_OPERACIONAL';
UPDATE config_lista SET descricao = 'Característica utilizada para segmentar ou analisar informações.' WHERE lista = 'classificacao_informacao' AND codigo = 'DIMENSAO_ANALISE';
UPDATE config_lista SET descricao = 'Informações mestras ou de referência utilizadas por processos e sistemas.' WHERE lista = 'classificacao_informacao' AND codigo = 'CADASTRO';
UPDATE config_lista SET descricao = 'Informações registradas em políticas, procedimentos, normas ou documentos formais.' WHERE lista = 'classificacao_informacao' AND codigo = 'DOCUMENTO';
UPDATE config_lista SET descricao = 'Consolidação de informações para consulta e acompanhamento.' WHERE lista = 'classificacao_informacao' AND codigo = 'RELATORIO';
UPDATE config_lista SET descricao = 'Informações relacionadas à composição da força de trabalho, organograma, quadro de pessoal, posições, lotações e estrutura hierárquica da empresa.' WHERE lista = 'categoria_informacao' AND codigo = 'ESTRUTURA_ORGANIZACIONAL';
UPDATE config_lista SET descricao = 'Informações sobre atração, seleção, admissão e contratação de novos colaboradores, incluindo entrevistas e processos seletivos.' WHERE lista = 'categoria_informacao' AND codigo = 'RECRUTAMENTO_SELECAO';
UPDATE config_lista SET descricao = 'Informações relacionadas à capacitação, treinamentos, desenvolvimento profissional, levantamento de necessidades de treinamento (LNT) e programas de aprendizagem.' WHERE lista = 'categoria_informacao' AND codigo = 'DESENVOLVIMENTO_TREINAMENTO';
UPDATE config_lista SET descricao = 'Informações referentes a salários, cargos, promoções, enquadramentos, estruturas salariais e políticas de remuneração.' WHERE lista = 'categoria_informacao' AND codigo = 'REMUNERACAO';
UPDATE config_lista SET descricao = 'Informações relacionadas aos benefícios oferecidos aos colaboradores, como plano de saúde, odontológico, auxílio-creche, Kit Baby e outros programas corporativos.' WHERE lista = 'categoria_informacao' AND codigo = 'BENEFICIOS';
UPDATE config_lista SET descricao = 'Informações sobre jornada de trabalho, controle de ponto, banco de horas, horas extras, escalas e presença dos colaboradores.' WHERE lista = 'categoria_informacao' AND codigo = 'FREQUENCIA_JORNADA';
UPDATE config_lista SET descricao = 'Informações relacionadas a férias, afastamentos, licenças e ausências dos colaboradores.' WHERE lista = 'categoria_informacao' AND codigo = 'FERIAS_AUSENCIAS';
UPDATE config_lista SET descricao = 'Informações sobre desligamentos, turnover, retenção de talentos, transferências e movimentações internas.' WHERE lista = 'categoria_informacao' AND codigo = 'RETENCAO_MOVIMENTACAO';
UPDATE config_lista SET descricao = 'Informações relacionadas à saúde ocupacional, sinistralidade, exames periódicos, acidentes de trabalho e indicadores de segurança.' WHERE lista = 'categoria_informacao' AND codigo = 'SAUDE_SEGURANCA';
UPDATE config_lista SET descricao = 'Informações referentes a programas e indicadores de diversidade, inclusão, pessoas com deficiência (PCD), aprendizes e demais iniciativas de equidade.' WHERE lista = 'categoria_informacao' AND codigo = 'DIVERSIDADE_INCLUSAO';
UPDATE config_lista SET descricao = 'Informações relacionadas ao orçamento de RH, custos de pessoal, provisões, rateios e controle financeiro da área.' WHERE lista = 'categoria_informacao' AND codigo = 'FINANCEIRO_RH';
UPDATE config_lista SET descricao = 'Informações relacionadas à conformidade legal, auditorias, processos trabalhistas, audiências, LGPD, não conformidades e controles regulatórios.' WHERE lista = 'categoria_informacao' AND codigo = 'GOVERNANCA_COMPLIANCE';
UPDATE config_lista SET descricao = 'Informações relacionadas aos serviços de apoio aos colaboradores, como transporte, refeições, reservas, veículos, infraestrutura e facilidades corporativas.' WHERE lista = 'categoria_informacao' AND codigo = 'SERVICOS_FACILITIES';
UPDATE config_lista SET descricao = 'Não contém dados pessoais' WHERE lista = 'lgpd' AND codigo = 'NAO_PESSOAL';
UPDATE config_lista SET descricao = 'Contém nome, matrícula, e-mail, telefone etc.' WHERE lista = 'lgpd' AND codigo = 'PESSOAL';
UPDATE config_lista SET descricao = 'Contém informações de saúde, biometria, deficiência, dados sindicais, entre outros' WHERE lista = 'lgpd' AND codigo = 'PESSOAL_SENSIVEL';
UPDATE config_lista SET descricao = 'A indisponibilidade impacta diretamente a operação, decisões ou obrigações legais' WHERE lista = 'criticidade' AND codigo = 'ALTA';
UPDATE config_lista SET descricao = 'A indisponibilidade dificulta atividades importantes, mas existem alternativas temporárias' WHERE lista = 'criticidade' AND codigo = 'MEDIA';
UPDATE config_lista SET descricao = 'A indisponibilidade gera baixo impacto ou pode ser facilmente contornada' WHERE lista = 'criticidade' AND codigo = 'BAIXA';

-- Rótulos da LGPD conforme a lista definida pela área (os códigos não mudam: há dados já classificados).
UPDATE config_lista SET rotulo = 'Não se Aplica' WHERE lista = 'lgpd' AND codigo = 'NAO_PESSOAL';
UPDATE config_lista SET rotulo = 'Dados Pessoais' WHERE lista = 'lgpd' AND codigo = 'PESSOAL';
UPDATE config_lista SET rotulo = 'Dados Sensíveis' WHERE lista = 'lgpd' AND codigo = 'PESSOAL_SENSIVEL';
