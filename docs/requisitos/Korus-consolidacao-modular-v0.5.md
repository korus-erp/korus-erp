# Korus — Consolidação da estratégia modular e requisitos da loja de móveis

**Minuta de trabalho:** v0.5 — 21/12/2026  
**Responsável pela deliberação:** Matheus Pereira da Silva  
**Estado:** levantamento consolidado (8 respostas definidas, M03 e M05 pendentes); revisão dos Documentos 01–03 e AGENTS a regenerar; aceite documental e especificações residuais pendentes.  
**Repositório oficial:** https://github.com/korus-erp/korus-erp

## 1. Finalidade e fontes

Esta minuta consolida as três rodadas de modelagem, a mudança de foco comercial e o levantamento informado pelo responsável a partir da conversa com a lojista. Não é uma substituição unilateral dos Documentos 01–03, não presume revisão da equipe nem autoriza implementação fora de issues aprovadas.

Fontes consultadas no ramo padrão do repositório, em modo somente leitura:

| Fonte | Revisão observada | Blob |
|---|---|---|
| docs/requisitos/01-visao-e-escopo.md | 1.0 | cff1aca8bc232b392ce356dff63d309999adcc22 |
| docs/requisitos/02-catalogo-de-requisitos.md | 1.6 | b77affa7d8c6541ab589560caf00b1dd196ff5c0 |
| docs/arquitetura/03-arquitetura-tecnica-v1.4.md | 1.9 | dc71c8144d663179daa914048d9d60e2fd6801cc |
| AGENTS.md | conteúdo observado | 8f371a7db843310db2c09590a422d56405bece7b |

A revisão 1.6/1.9 incorpora política de rate limit de login posterior às cópias de projeto 1.5/1.8. Preservar essas decisões, seus IDs e todas as demais normas não afetadas. O nome histórico do Documento 03 não determina sua revisão normativa.

## 2. Visão e objetivo comercial

O Korus evoluirá incrementalmente de um ERP voltado a telefonia para uma plataforma modular de gestão do varejo especializado. A nova prioridade é atender uma loja de móveis que utiliza Datacamp, está insatisfeita e tem Sólidus Smart como referência desejada. Os concorrentes são referências de necessidades, não especificações a reproduzir.

Objetivo de entrega: apoiar cadastro, atendimento/orçamento, PDV, frete, emissão fiscal, romaneio e identidade visual da loja, com estoque e caixa integrados conforme normas aprovadas. O software deverá preservar suas capacidades existentes e permitir futuras combinações de módulos sem duplicação desnecessária.

A Fluxo é a fornecedora exclusiva de websites integrados ao Korus nesta direção estratégica. O modelo comercial, cobrança por módulos, titularidade e relação jurídica Fluxo/Korus continuam separados desta especificação. Não se presume cessão dos direitos patrimoniais de contribuições acadêmicas.

## 3. Decisões consolidadas

| ID | Decisão expressa | Estado/observação |
|---|---|---|
| D01 | Varejo especializado. | Aprovada |
| D02 | Plataforma; Negócio; Integrações. | Revisada por Q01 |
| D03 | Segmento não determina habilitação; cadastro opcional informativo. | Substituída por Q03 |
| D04 | Condições comerciais decididas posteriormente por Matheus. | Adiada |
| D04-A | Módulos de negócio habilitáveis por booleano true/false por tenant, independente de preço/plano. | Aprovada |
| D05 | Configuração por empresa, não por filial. | Aprovada |
| D06 | Módulos de negócio neutros quanto ao segmento; compartilhar mecanismos quando compatibilidade e necessidade forem comprovadas. | Aprovada |
| D07 | Fluxos próprios por módulo consumindo contratos internos. | Aprovada |
| D08 | Preservar dados e histórico na desativação. | Aprovada; acesso e conclusão revistos por D15/D25 |
| D09 | Integração com websites desenvolvidos pela Fluxo, exclusiva. | Aprovada |
| D10 | Evolução incremental desde agora. | Aprovada |
| D11 | Fundação obrigatória; módulos de negócio habilitáveis. | Aprovada |
| D12 | Somente Super Admin habilita/desabilita módulos. | Aprovada |
| D13 | Impedir configurações com dependências obrigatórias ausentes, sem cascata automática. | Aprovada |
| D14 | Controle no frontend e backend; não apenas ocultar menu. | Aprovada; D25 prevalece quanto a histórico |
| D15 | Permitir desativação com pendências; pode bloquear tudo no módulo. | Aprovada; complementada por D25 |
| D16 | Módulos essenciais habilitados por padrão; adicionais desabilitados, personalizáveis pelo Super Admin. | Aprovada; D23 detalha |
| D17 | Sem granularidade de habilitação interna por operação; Vendas e Caixa têm uma habilitação única; integrar módulos. | Aprovada; permissões existentes preservadas |
| D18 | Mudanças de habilitação aplicadas no próximo login. | Aprovada; D26 detalha |
| D19 | Não há clientes produtivos a migrar segundo o responsável; empresas de teste podem ser desativadas por soft delete. | Diretriz; nenhuma exclusão autorizada/executada nesta minuta |
| D20 | Dependências explícitas e acíclicas entre módulos; distinguir pré-requisitos obrigatórios de integrações opcionais. | Aprovada |
| D21 | Catálogo universal com extensões específicas quando necessárias. | Aprovada |
| D22 | Comunicação por serviços e contratos internos; módulos donos das próprias entidades. | Aprovada |
| D23 | Habilitar catálogo, estoque, Vendas e Caixa e clientes (quando disponíveis); adicionais desabilitados; fundação obrigatória. | Aprovada |
| D24 | Segmento é dado cadastral opcional, sem efeito na configuração inicial ou autorização. | Revisada por Q03 |
| D25 | Ocultar e bloquear integralmente o módulo desativado, inclusive consultas; preservar registros e reativação. | Aprovada; substitui acesso histórico e conclusão garantidos de D08/D14/D15 |
| D26 | Sessões ativas mantêm configuração anterior até o próximo login individual; não revogar sessões apenas pela mudança de módulos. | Aprovada; coerência de dependências e trabalhos internos exige especificação |
| D27 | Frontend único, componentes compartilhados e páginas por módulo. | Aprovada |
| D28 | Preservar organização existente e adequar incrementalmente quando justificado. | Aprovada |

D25 diz respeito ao módulo, não bloqueio geral da empresa. D26 delimita quando a configuração comercial se torna efetiva para cada sessão; não adia revogação de segurança, bloqueios pessoais/empresariais, estado de filial ou permissões que as normas atuais exigem revalidar. Não interpretar a suspensão comercial como autorização para deixar reservas, caixa, estoque ou transações inconsistentes.

### 3.1. Deliberação posterior Q01–Q06

Q01: três agrupamentos (Plataforma, Negócio, Integrações). Q02: essenciais ativos por padrão. Q03: segmento opcional e exclusivamente informativo. Q04: granularidade por módulo; Vendas e Caixa agrupados em uma única habilitação. Q05: distinguir dependências obrigatórias e integrações opcionais, preservando D13. Q06: preservar D25/D26 e demais regras de autorização. Estas decisões prevalecem sobre a minuta v0.4. M01–M10 continuam requisitos da cliente piloto, não regras exclusivas de um segmento. A composição exata de dependências e a coexistência de sessões antigas permanecem pendentes de desenho técnico.

## 4. Catálogo preliminar dos três agrupamentos

Plataforma: fundação obrigatória (autenticação, tenancy, empresas, filiais, usuários, permissões, auditoria, Super Admin e gestão de módulos). Negócio: capacidades habilitáveis independentemente do segmento. Integrações: comunicação externa, incluindo websites exclusivos da Fluxo. White-label é capacidade transversal habilitável da plataforma. Agrupamentos são organizacionais, não pacotes comerciais.

| Módulo | Responsabilidade | Padrão proposto conforme D23/Q02 |
|---|---|---|
| Catálogo | Produtos, categorias e atributos | Ativo |
| Estoque | Unidades, locais, reservas, movimentações e transferências | Ativo |
| Clientes | Cadastro e endereço | Ativo |
| Vendas e Caixa | PDV, pagamentos, vendas e caixa; uma habilitação, serviços internos distintos | Ativo |
| Orçamentos | PDF e conversão em venda | Inativo |
| Encomendas | Registro e acompanhamento | Inativo |
| Entregas | Frete, agendamento, status e romaneio | Inativo |
| Ordens de serviço | Atendimento, diagnóstico e execução | Inativo |
| Fiscal | NF-e e NFC-e | Inativo |
| White-label | Identidade visual e documentos não fiscais | Inativo; habilitar para a cliente piloto |

Somente módulos disponíveis podem ser habilitados. A classificação não atesta implementação. Segmento cadastral opcional não define defaults, autorização, navegação ou regras de negócio. Não criar pacotes por segmento. Permissões internas permanecem independentes. Vendas e Caixa compartilham um booleano por tenant, sem obrigação de fundir serviços ou tabelas.

IMEI continua identificador opcional da unidade física. Preservar escopo de produto por filial e categoria por empresa. Extensões de catálogo dependem de requisitos concretos, não de segmento cadastral.

Dependências obrigatórias devem ser satisfeitas sem cascata automática; integrações opcionais não tornam o módulo de origem dependente do destino. Exemplos candidatos: Vendas e Caixa → Catálogo, Estoque e Clientes conforme VND; integração opcional de Vendas e Caixa com Entregas. Matriz definitiva pendente de especificação. Não antecipar plugins, filas externas, microsserviços ou abstrações genéricas.

## 5. Requisitos colhidos da cliente e do responsável

Origem: relato de Matheus nesta rodada. IDs MOV e WL abaixo são **provisórios** para rastreabilidade desta minuta; não substituem RF/RN/CA existentes. A coluna de critérios apresenta propostas verificáveis a validar; não inventa regras já aprovadas.

| ID | Necessidade | Domínio e reaproveitamento | Critério de aceite preliminar |
|---|---|---|---|
| MOV-01 | PDV | Vendas/caixa/estoque; Domínio 08, VND-01–09, DC-05; #84/MVP-15 e dependências conforme escopo vigente. | Registrar venda de produto genérico no PDV com totais, caixa, estoque e histórico coerentes e autorizados; respeitar reservas e regras da venda vigente. |
| MOV-02 | Cadastro do cliente com bairro para entrega | Clientes compartilhado; VND-04; examinar cadastro existente inclusive OS antes de introduzir nova entidade. | Cadastrar e recuperar cliente autorizado e bairro de entrega; manter isolamento por tenant e proteção de dados pessoais. Um endereço completo por cliente, incluindo bairro (M08); campos e obrigatoriedade ficam a validar. |
| MOV-03 | Cadastro de produto | Domínio 06 RF-084–097, modalidades QUANTIDADE e UNIDADES; sem duplicar catálogo. | Cadastrar produto genérico de móveis sem IMEI obrigatório, respeitando filial, categoria, preço e estoque conforme normas existentes. Atributos adicionais só mediante levantamento. |
| MOV-04 | Frete por entrega, com valor definível | Entregas, integração com PDV/orçamento; não confundir frete com ajuste comercial VND-02. | Definir valor monetário por entrega; refletir valores nos documentos e manter coerência com total quando formalizada a regra de cobrança. |
| MOV-05 | Nota fiscal por venda | Fiscal compartilhável; novo escopo em relação à exclusão documental original. | Suportar NF-e e NFC-e vinculadas à venda (M09), conforme documento apropriado a cada operação e integração válida e confirmação real da autorização; definir consulta, falhas, cancelamento e reemissão na especificação fiscal. Não tratar PDF não fiscal como nota fiscal. |
| MOV-06 | PDF com produtos de interesse, frete, total e observações | Orçamentos; white-label; não confundir comprovante de venda já previsto RF-143. | Produzir PDF legível com produtos de interesse, valores necessários ao cálculo, valor do frete, total e observações; Orçamento convertível em venda (M01); especificar ciclo de vida e efeitos da conversão. |
| MOV-07 | Papel de romaneio para quem recebe | Entregas; documento operacional não fiscal a validar. | Gerar documento imprimível relacionando os itens e informações de recebimento solicitadas; controle de carga e conferência do cliente (M06), com agendamento e status de entrega (M07); validar conteúdo, assinatura/vias e agrupamento. |
| MOV-08 | Comercialização sob encomenda | Encomendas; M02; coordenação com o núcleo VND. | Registrar compromisso comercial e posterior atendimento sem saldo negativo, reserva fictícia ou conclusão sem as pré-condições aprovadas; ciclo a especificar. |
| WL-01 | Entregar white-label | Domínio 05 RF-068–083, RN-084–100, RNF-045–056, CA-36–44; reaproveitar requisitos existentes. | Super Admin configura, pré-visualiza e publica tema por empresa; tema publicado aparece nas interfaces/documentos previstos, com isolamento, fallback padrão e acessibilidade. Aplicar identidade visual no orçamento e romaneio não fiscais (M10), preservando Domínio 05. |

### 5.1 Distinções necessárias

- PDV: venda conforme VND vigente; não introduzir venda a prazo sem pagamento integral, crediário, entrega futura ou estoque negativo por inferência.
- Orçamento: documento convertível em venda (M01); persistência, validade, contrato de conversão e efeitos em reserva/estoque ainda precisam de aprovação. Não presumir que interesse de compra é venda.
- Entrega: registro de frete por entrega; sem presumir tarifa por bairro, roteirização, entregas terceirizadas ou montagem.
- Romaneio: documento de conferência/entrega a validar. Não presume nota fiscal, comprovante fiscal nem assinatura digital.
- Fiscal: prioridade nova de produto; suporte aos dois tipos NF-e/NFC-e aprovado (M09); tipo aplicável a cada operação, regras, integração, certificado, dados fiscais e contingência necessitam levantamento com a empresa e contador. Não afirmar requisitos tributários específicos antes disso.
- White-label: capacidade existente no escopo normativo, não implementação atestada; não personalizar o conteúdo fiscal obrigatório por regras de tema.

## 6. Jornada candidata (a validar)

1. Identificar/cadastrar cliente e bairro de entrega.
2. Selecionar produtos e elaborar documento de interesse/orçamento, com frete e observações; emitir PDF quando necessário.
3. Confirmar venda pelo PDV se atendidas as regras aprovadas.
4. Efetivar estoque e caixa por contratos transacionais existentes; capturar histórico.
5. Solicitar emissão fiscal pelo fluxo especificado, sem esconder falhas nem duplicar documentos ou cobranças.
6. Criar entrega e romaneio conforme fluxo de Entregas, caso aplicável.

A ordem 3–6 é ilustrativa. Devem ser validados o instante de conclusão da venda, saída física, emissão fiscal e criação da entrega. Os módulos coordenam seus fluxos por contratos internos; VendasModule não incorpora regras de entrega/montagem.

## 7. Diretrizes técnicas para incorporação ao Documento 03/AGENTS.md

- Preservar NestJS/Fastify, Next.js, PostgreSQL 18 compartilhado, Prisma, sessões opacas, RLS ENABLE/FORCE e grants mínimos; sem alterar DA-01–04.
- Fonte de autorização comercial no backend e navegação derivada de configuração autorizada. Habilitação não substitui perfil, tenant, filial, sessão e estado operacional.
- Modelagem relacional por empresa e código de módulo estável, unicidade por tenant/módulo, valor booleano, auditoria e validação das dependências no servidor. É desenho candidato, não schema aprovado; não exigir novas tabelas antes de inspeção.
- D26: especificar fotografia/versionamento de configuração na sessão e revalidação de permissões/estados atuais. Mudanças concorrentes, dependências e reativação exigem testes; preservar rate limit e política de sessões vigentes. Não usar configuração antiga para contornar revogação de segurança.
- D25: preservar dados, histórico e FKs, ocultando consultas e bloqueando comandos para sessões às quais a nova configuração já se aplica. Definir como proteger obrigações internas (expiração de reservas, pagamentos, estoque, fechamento do caixa, efeitos fiscais) e como reativar com segurança; não apagar ou duplicar efeitos.
- Módulos compartilham mecanismos via contratos explícitos; o dono da entidade efetua suas mutações. Operações críticas na mesma TransactionClient autorizada e transação; auditoria atômica. Integração externa fiscal requer estratégia recuperável própria, não fingir atomicidade com serviço externo.
- Dinheiro decimal exato conforme padrão vigente; frete, tributação e total comercial precisarão de regras específicas aprovadas. Proteger CPF, telefone, endereço e identificadores em logs, documentos e APIs.
- Testar isolamento, autorização, integridade referencial, idempotência/concorrência, regressões de funcionalidades existentes, configuração de módulos, mudanças de sessão, tema e documentos. Provar PostgreSQL real com runtime restrito e HTTP sobre Fastify nas etapas pertinentes.
- Sem alteração massiva de pastas, refatoração preventiva ou implementação das futuras capacidades na #84. Adequar somente a responsabilidade necessária na issue.

## 8. Plano preliminar de entregas

| Etapa | Escopo | Dependências/condições |
|---|---|---|
| A — Deliberação | Formalizar revisão dos Documentos 01–03; decidir lacunas do atendimento e da entrega; validar fiscal com responsável/contador. | Não criar regras não confirmadas. |
| B — Base reutilizável | Catálogo, clientes, estoque, PDV e caixa, concluindo MVP-15 e as issues dependentes necessárias. | VND/DC-05 preservados; auditar estado real do código. |
| C — Módulos e white-label | Habilitação no Super Admin, configuração por tenant, navegação, autorização e white-label normativo. | Especificar D25/D26, configuração inicial e dependências; priorizar tema em paralelo quando viável. |
| D — Orçamentos, encomendas e entregas | Orçamento/PDF, encomendas, frete, entrega e romaneio. | Validar o fluxo, dados, cálculos, vínculo com venda e papel do romaneio. |
| E — Fiscal e homologação | Emissão fiscal integrada, teste de cenários de falhas, operação piloto com lojista e white-label. | Levantamento fiscal pode começar imediatamente; não prometer substituição do ERP antes da homologação. |

Etapas representam dependências indicativas, não sprints, prazos, status de implementação ou compromisso de implantação. A emissão fiscal é risco importante e deve ser investigada desde o início, mesmo que sua implementação seja posterior.

## 9. Respostas M01–M10 consolidadas

As seguintes respostas são aprovadas no nível indicado pelo responsável, sem inferir implementação nem parâmetros não definidos.

| ID | Resposta do levantamento | Estado |
|---|---|---|
| M01 | Orçamento convertível em venda. | Definido |
| M02 | Produtos também comercializados sob encomenda. | Definido; ciclo operacional pendente |
| M03 | Condições e formas de pagamento da loja. | Confirmar com a cliente |
| M04 | Frete manual por entrega. | Definido; cobrança/rateio pendentes |
| M05 | Uma ou várias entregas por venda. | Pendente |
| M06 | Romaneio para controle de carga e conferência de recebimento pelo cliente. | Definido; campos/vias pendentes |
| M07 | Entrega com agendamento e acompanhamento por status. | Definido; estados e transições pendentes |
| M08 | Um endereço completo por cliente, incluindo bairro. | Definido; campos/obrigatoriedade pendentes |
| M09 | Suporte a NF-e e NFC-e vinculadas à venda. | Definido como necessidade; especificação fiscal pendente |
| M10 | White-label no login, sistema e documentos não fiscais, incluindo orçamento e romaneio. | Definido; preservar Domínio 05 |

### 9.1 Pendências novas e condições de entrada

| ID | Questão em aberto | Marco |
|---|---|---|
| MOV-P01 | M03: formas de pagamento, integral ou sinal/saldo, parcelamento próprio e momento de cobrança; compatibilidade com VND-03. | Antes de desenhar pagamento e conclusão de encomenda |
| MOV-P02 | M05: uma ou várias entregas por venda; divisão de itens, valores, frete e estornos; cobrança e total do frete. | Antes do contrato de entrega/frete e cálculo de total |
| MOV-P03 | Ciclo de orçamento/encomenda: estados, validade, preços, conversão, disponibilidade, reserva/baixa/atendimento, cancelamento e auditoria. | Antes dos comandos que afetem venda/estoque |
| MOV-P04 | Fiscal: regras por operação e dados/infraestrutura confirmados com loja e contador; emissão, reconsulta, falha, cancelamento, contingência e homologação. | Antes de emitir ou prometer substituição de ERP |
| MOV-P05 | Campos obrigatórios de cliente/endereço, dados históricos, estados/perfis de entrega, romaneio (exemplo anonimizado, campos, vias, assinatura, agrupamento e reimpressão). | Antes dos contratos cadastrais, de entrega e PDF |
| MOV-P06 | Catálogo efetivo de módulos, dependências, snapshot na sessão, coexistência de configurações, preservação de obrigações internas, desativação/reativação e auditoria. | Antes da issue de habilitação de módulos |
| MOV-P07 | Política comercial de pacotes/preço permanece adiada; titularidade não decidida aqui. | Em deliberação própria, sem bloquear especificações independentes |

A priorização comercial é: concluir base reutilizável e PDV; habilitação modular e white-label; orçamento/encomenda e entrega/frete/romaneio; fiscal (descoberta em paralelo desde o início) e homologação. São dependências de planejamento, não prazos nem status. Não antecipar escopo nas issues existentes. Compras completas, montagem, comissões, integração website, crediário e demais recursos não solicitados continuam fora do novo recorte até aprovação própria.

## 10. Atualizações requeridas nos documentos oficiais

| Destino | Alteração planejada |
|---|---|
| Documento 01 §§2, 5, 8, 9, 15–16 | Visão modular independente de segmento; nova entrega priorizada para móveis; distinguir escopo original e novo recorte; preservar white-label; marcar fiscal e documentos novos como requisitos coletados a especificar; não presumir regras de cobrança. |
| Documento 02 §§1–2, Domínios 05–08 e novos adendos | Substituir exclusão genérica incompatível com habilitação técnica, sem reviver contratação comercial antiga. Registrar decisões D01–D28/D04-A, requisitos MOV/WL, dependências, autorização, ciclo de vida e CA após deliberação; manter IDs VND e demais normas vigentes. Introduzir emissão fiscal como novo objetivo a especificar, em conflito com a exclusão anterior. |
| Documento 03 §§2–4, 8, 12–14 | Incorporar fronteiras modulares, gestão de habilitação, contratos, sessões e segurança; registrar as pendências fiscais e de desativação, preservar rate limit aprovado, DA-01–04 e DC-05. |
| AGENTS.md e instruções locais pertinentes | Trocar declaração histórica de público exclusivo de telefonia por varejo especializado; conservar protocolo, regras de segurança, escopo da issue e vedação a refatorações amplas; exigir neutralidade no núcleo e isolamento dos fluxos por módulo. |

## 11. Situação

Consolidação de requisitos e decisões, não implementação. Revisão proposta: Documento 01 v1.1, Documento 02 v1.7 (MOD-01), Documento 03 v2.0 (nome histórico mantido), AGENTS.md e orientações locais de backend/frontend. O patch MOD-MOV-01 anterior está superado e não deve ser aplicado. A revisão MOD-01 dos seis arquivos normativos deverá ser regenerada sobre a base vigente e validada antes de publicação. O alcance atual é preparar, não publicar nem aprovar o diff. Não houve alteração do GitHub, commits, PR, execução de migrations, exclusão de empresas ou testes de código. A revisão normativa deve distinguir decisões já manifestadas pelo responsável das questões ainda abertas, registrar aprovação sem presumir consenso da equipe e reconciliar exclusões históricas antes de criar issues para o novo recorte.

