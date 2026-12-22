# Korus — Visão e Escopo do Produto

**Versão:** 1.2 — Recorte de White-label (#76)
**Revisão 1.2:** incorpora as decisões da #76 ao marco zero da #140.
**Revisão 1.1 (21/12/2026):** MOD-01 aprovado funcionalmente por Matheus Pereira da Silva para a #137, com revisão técnica de Pedro Hayashida pendente.
**Data:** 17/09/2026
**Projeto:** Korus
**Equipe:** LTD.2026.2-031
**Integrantes:** 6
**Status:** Visão e escopo definidos; requisitos detalhados no Documento 02, com pendências normativas explícitas
**Prazo acadêmico registrado na v1.0:** Antes de 19/11/2026, sujeito à confirmação com a faculdade.

---

# 1. Objetivo do documento

Este documento estabelece a visão do produto Korus, seu público-alvo, o modelo organizacional, os atores, o escopo do Produto Mínimo Viável (MVP), as funcionalidades previstas para entregas posteriores e as decisões aprovadas pela equipe.

O documento servirá como referência para:

* Levantamento dos requisitos funcionais (RF).
* Levantamento dos requisitos não funcionais (RNF).
* Definição das regras de negócio (RN).
* Elaboração das especificações orientadas por SDD.
* Planejamento da arquitetura e do banco de dados.
* Organização do backlog.
* Criação das GitHub Issues.
* Planejamento das sprints.

A aprovação da equipe refere-se ao escopo acadêmico da revisão 1.0. A evolução comercial da revisão 1.1 tem o alcance e o estado de aprovação registrados no cabeçalho e no [MOD-01 do Documento 02](02-catalogo-de-requisitos.md#adendo-mod-01--contrato-prioritário-da-issue-138).

Detalhes de implementação, cálculos, fluxos excepcionais e critérios de aceite serão tratados nas especificações posteriores.

---

# 2. Visão do produto

O **Korus** é um ERP modular multi-tenant para o varejo especializado. O núcleo usa as mesmas regras para empresas de diferentes segmentos e preserva as capacidades de telefonia, acessórios e assistência técnica.

O sistema permitirá que empresas administrem uma ou mais filiais, gerenciem usuários, personalizem sua identidade visual e realizem operações comerciais.

A plataforma conta com o Super Admin, ambiente global responsável pela administração de empresas, acessos e habilitação técnica de capacidades.

## 2.1 Objetivos

* Centralizar a administração de empresas e filiais.
* Gerenciar produtos e categorias.
* Controlar estoques, locais e movimentações.
* Registrar vendas e movimentações financeiras do caixa.
* Gerenciar ordens de serviço.
* Controlar usuários, permissões e sessões.
* Disponibilizar informações individuais e consolidadas das filiais.
* Permitir personalização visual por empresa.
* Garantir isolamento entre empresas e filiais.
* Registrar operações relevantes para auditoria.

## 2.2 Público-alvo

Empresas do varejo especializado com uma ou mais filiais, incluindo lojas de celulares, acessórios e assistências técnicas. A loja de móveis é cliente piloto e fonte de requisitos. Segmento cadastral é opcional e informativo, sem efeito sobre módulos, permissões ou regras do núcleo.

O catálogo e os fluxos compartilhados atendem à piloto conforme os requisitos aprovados e a disponibilidade efetiva de cada capacidade.

---

# 3. Modelo organizacional

## 3.1 Hierarquia

A estrutura oficial do Korus será:

```text
KORUS
│
├── Super Admin
│
├── Empresa A
│   ├── Filial A1
│   ├── Filial A2
│   └── Filial A3
│
└── Empresa B
    ├── Filial B1
    └── Filial B2
```

Regras aprovadas:

1. Cada empresa será independente das demais.
2. Uma empresa poderá possuir uma ou mais filiais.
3. A primeira filial será criada automaticamente durante o cadastro da empresa.
4. Uma empresa poderá possuir múltiplos administradores.
5. Cada filial possuirá seu próprio contexto operacional.
6. O administrador da empresa poderá acessar todas as suas filiais.
7. O administrador da empresa poderá consultar informações individuais e consolidadas.

A hierarquia anterior de empresas principais, franquias e empresas independentes foi substituída por esse modelo.

## 3.2 Seleção de filial

Ao realizar login, o administrador da empresa poderá escolher qual filial deseja acessar.

Dentro da filial selecionada, poderá executar operações autorizadas pelo perfil, pelos estados operacionais e pelas capacidades da sessão.

Para acessar outra filial, utilizará um botão para encerrar o contexto da filial atual e selecionar outra.

Essa troca de contexto não deverá ser confundida com o encerramento da sessão de autenticação.

O administrador da empresa continuará autenticado, respeitando as regras de segurança.

## 3.3 Isolamento de dados

Os dados de empresas diferentes deverão permanecer isolados.

Os dados operacionais das filiais também deverão respeitar o contexto selecionado e as permissões dos usuários.

O isolamento deverá ser aplicado pelo backend, não apenas pela interface.

---

# 4. Atores e perfis

O MVP possuirá três perfis.

## 4.1 Super Admin

Responsável pela administração global do Korus.

Funcionalidades previstas:

* Gerenciar empresas.
* Gerenciar usuários clientes.
* Consultar indicadores administrativos.
* Administrar bloqueios e acessos.
* Consultar logs administrativos.
* Consultar e gerir a habilitação técnica de módulos por empresa, com justificativa, validação de dependências e auditoria.
* Gerenciar informações comerciais do SaaS no recorte administrativo previsto no Domínio 11 do Documento 02.

**Restrição obrigatória:** o Super Admin não poderá consultar vendas, estoque, clientes finais ou outros dados operacionais das empresas.

O Super Admin não terá acesso irrestrito às operações dos clientes.

## 4.2 Administrador da empresa

Responsável pela administração de uma empresa contratante.

Poderá:

* Criar e gerenciar filiais.
* Criar usuários e vinculá-los às filiais.
* Gerenciar usuários da empresa.
* Administrar sessões de usuários.
* Consultar logs de auditoria.
* Filtrar logs por filial.
* Criar e gerenciar categorias de produtos.
* Selecionar qualquer filial de sua empresa.
* Executar operações autorizadas na filial selecionada, conforme as capacidades da sessão.
* Consultar informações individuais e consolidadas.

O administrador da empresa não poderá acessar outra empresa.

## 4.3 Usuário operacional

Responsável pelas atividades cotidianas da loja.

Cada usuário operacional pertencerá a uma única filial.

Suas atividades incluirão, conforme as permissões definidas e as capacidades da sessão:

* Cadastrar e remover produtos.
* Operar o estoque.
* Registrar vendas.
* Operar o caixa.
* Criar e gerenciar ordens de serviço.
* Executar outras operações da filial.

O usuário operacional não poderá acessar outra filial.

A matriz detalhada de permissões será definida no Documento 02.

## 4.4 Perfis não previstos no MVP

Não haverá um perfil separado de administrador da filial.

Também não haverá um perfil denominado operador da filial.

As necessidades administrativas serão atendidas pelo administrador da empresa, enquanto as atividades cotidianas serão realizadas pelo usuário operacional.

A arquitetura deverá permitir evolução futura dos perfis e permissões.

---

# 5. Escopo do MVP

O escopo acadêmico original da revisão 1.0 previa:

1. Super Admin.
2. Administração de empresas e filiais.
3. Autenticação, autorização e sessões.
4. White-label.
5. Produtos e categorias.
6. Estoque.
7. Vendas e caixa.
8. Ordem de Serviço.
9. Auditoria.

A evolução organiza o produto nos seguintes agrupamentos:

| Agrupamento | Escopo |
|---|---|
| Plataforma | Fundação obrigatória com autenticação, sessões, multi-tenancy, empresas, filiais, usuários, permissões, auditoria, Super Admin e gestão de módulos. White-label é capacidade transversal habilitável. |
| Negócio | Catálogo, Estoque, Clientes, Vendas e Caixa, Ordens de Serviço, Orçamentos, Encomendas, Entregas e Fiscal. |
| Integrações | Comunicação externa, incluindo websites desenvolvidos exclusivamente pela Fluxo. Esta integração fica fora da implementação da sprint. |

Os agrupamentos organizam responsabilidades. A habilitação é por módulo e empresa e independe de plano, preço ou segmento. Vendas e Caixa compartilham uma única habilitação. O Documento 02 define disponibilidade, defaults, dependências e autorização. Só se habilitam capacidades efetivamente disponíveis.

## 5.1 Cliente piloto

A entrega piloto prioriza o catálogo genérico e o PDV integrados a estoque e caixa já previstos, o cadastro compartilhado de clientes com endereço e bairro, a identidade visual e o orçamento com PDF não fiscal. O levantamento registra orçamento convertível em venda, encomendas, frete manual por entrega, agendamento, acompanhamento, romaneio e NF-e/NFC-e vinculadas à venda. Esses objetivos dependem dos contratos e da homologação aplicáveis. O Documento 02 mantém as decisões em aberto, inclusive as condições de pagamento da loja e a quantidade de entregas por venda.

---

# 6. Super Admin

O ambiente Super Admin deverá permitir:

* Consultar o dashboard administrativo.
* Cadastrar empresas.
* Gerenciar empresas.
* Gerenciar usuários clientes.
* Administrar convites de acesso.
* Bloquear e desbloquear acessos.
* Consultar logs de auditoria administrativos.
* Gerenciar a configuração de módulos por empresa conforme MOD-01-R04, preservando o escopo administrativo.

O registro inicial do dashboard descrevia dados simulados. A disponibilidade atual de indicadores depende dos contratos e da integração efetivamente verificada.

O módulo deverá ser adaptado à hierarquia empresa–filial.

A emissão de boletos e o faturamento completo do SaaS não fazem parte do MVP.

---

# 7. Administração de empresas e filiais

O administrador da empresa poderá:

* Gerenciar as filiais.
* Criar usuários por filial.
* Gerenciar os usuários existentes.
* Selecionar a filial de trabalho.
* Trocar o contexto da filial.
* Consultar métricas individuais.
* Consultar métricas consolidadas.
* Consultar logs de auditoria.
* Gerenciar sessões.
* Criar categorias de produtos.

A primeira filial será criada automaticamente durante o cadastro da empresa.

Os detalhes de criação automática, os dados obrigatórios e o fluxo de ativação serão especificados posteriormente.

---

# 8. White-label

A personalização visual é uma capacidade transversal e opcional, habilitada por empresa e compartilhada por suas filiais. O Super Admin configura e publica o tema da empresa. A tela de login e o ambiente administrativo do Super Admin usam a marca Korus.

A marca publicada pode aparecer a partir da primeira tela autenticada, nos documentos não fiscais autorizados, incluindo orçamento e romaneio quando disponíveis, e na página externa de autorização de OS após a validação do link da proposta. Impressões e reimpressões usam a marca publicada vigente, quando aplicável, e preservam as regras de conteúdo do documento. A marca Korus é o padrão na ausência de tema aplicável. A apresentação preserva contraste, acessibilidade e as autorizações próprias de cada superfície.

O [contrato da #76](https://github.com/korus-erp/korus-erp/issues/76) fundamenta o [marco zero da #140](https://github.com/korus-erp/korus-erp/issues/140), com requisitos no Domínio 05 do Documento 02 e garantias no Documento 03.

A personalização incluirá:

* Logotipo.
* Cores.
* Componentes visuais principais.

Haverá uma interface de personalização.

As configurações de uma empresa não poderão alterar a identidade visual de outra empresa.

A lista definitiva de componentes personalizáveis e suas propriedades será definida na especificação do módulo.

---

# 9. Produtos e categorias

O Korus tem um catálogo universal de produtos e categorias.

Não haverá módulos independentes de produtos e aparelhos.

Celulares, smartwatches, acessórios, móveis e outros itens usam o mesmo catálogo. Extensões de atributos exigem requisitos próprios. IMEI permanece opcional na identificação da unidade física.

## 9.1 Categorias

As categorias serão cadastradas pelo administrador da empresa.

Não haverá uma lista fixa de categorias inserida diretamente no banco de dados como catálogo obrigatório.

Exemplos:

* Celular.
* Smartwatch.
* Capinha.
* Película.
* Cabo.
* Fonte.
* Fone.

Esses nomes são apenas exemplos, não categorias obrigatórias.

O administrador da empresa poderá criar as categorias necessárias.

**Regra obrigatória:** um produto deverá possuir uma categoria previamente cadastrada.

O usuário operacional poderá selecionar categorias existentes ao cadastrar produtos, mas não poderá criá-las.

## 9.2 Cadastro de produtos

Informações inicialmente levantadas:

* Nome.
* Marca.
* Modelo, quando aplicável.
* Cor.
* Categoria.
* Preço de custo.
* Preço de venda.
* Características específicas do produto.

Para celulares, também foram levantadas:

* Condição: novo/lacrado ou usado/seminovo.
* Capacidade de armazenamento.
* Informações de bateria.
* IMEI.
* Garantia.

Os atributos obrigatórios por tipo de produto serão definidos no Documento 02.

## 9.3 Identificação

O sistema deverá permitir:

* Leitura de códigos de barras.
* Geração de códigos para produtos sem identificação.
* Impressão dos códigos gerados.

Aparelhos identificados por IMEI deverão possuir identificação individual.

As regras de unicidade e identificação serão detalhadas posteriormente.

## 9.4 Custos e preços

O MVP registrará os preços de custo e de venda.

Cálculos de lucro, margem e comissão ficarão para entregas posteriores.

Não será exigido um módulo completo de comissões na primeira entrega.

---

# 10. Estoque

O módulo deverá controlar quantidades, localizações e movimentações dos produtos.

## 10.1 Operações

Funcionalidades previstas:

* Entrada de produtos.
* Saída de produtos.
* Movimentações decorrentes de vendas.
* Movimentações decorrentes de devoluções.
* Movimentações decorrentes de cancelamentos e estornos.
* Consulta de quantidades.
* Identificação por código de barras.

As operações que alteram o estoque deverão gerar registros de movimentação.

## 10.2 Classificações

O MVP contemplará as três classificações:

1. Estoque próprio.
2. Estoque próprio em poder de terceiros.
3. Estoque de terceiros em nosso poder.

As classificações deverão ser consideradas nos registros e nas movimentações.

## 10.3 Locais de estoque

O sistema permitirá cadastrar e utilizar locais de estoque.

Será possível movimentar produtos entre locais.

As regras de saldo e identificação dos locais serão especificadas posteriormente.

## 10.4 Transferências entre filiais

O sistema permitirá transferir produtos entre filiais da mesma empresa.

Fluxo aprovado:

1. Um usuário da filial de origem solicita a transferência.
2. A transferência é encaminhada à filial de destino.
3. Um usuário da filial de destino confirma o recebimento.
4. O estoque é atualizado conforme as regras da transferência.

Os estados intermediários e o momento exato de atualização dos saldos serão definidos no Documento 02.

## 10.5 Integração com outros módulos

O estoque deverá estar integrado a:

* Produtos.
* Vendas.
* Ordem de Serviço.

A utilização de produtos em vendas ou ordens de serviço deverá respeitar as regras de movimentação.

---

# 11. Vendas e caixa

Vendas e Caixa compartilham uma habilitação e mantêm responsabilidades técnicas próprias. Os fluxos vigentes preservam pagamento integral na conclusão e permitem concluir a venda sem identificar o cliente.

## 11.1 Vendas

Funcionalidades previstas:

* Registro de vendas.
* Identificação do vendedor.
* Seleção de produtos.
* Descontos.
* Acréscimos.
* Cálculo de troco.
* Registro das formas de pagamento.

Formas de pagamento levantadas:

* Dinheiro.
* PIX.
* Cartão de débito.
* Cartão de crédito.

O sistema deverá permitir:

* Parcelamento.
* Pagamentos mistos.
* Divisão de pagamentos entre dois cartões.

As regras de autorização de descontos e acréscimos serão detalhadas posteriormente.

## 11.2 Caixa

Funcionalidades obrigatórias:

* Abertura.
* Fundo de caixa.
* Sangria.
* Fechamento diário.
* Identificação do colaborador responsável.

O fechamento deverá apresentar:

* Itens vendidos.
* Valores por forma de pagamento.
* Total líquido diário.
* Valores de abertura e fechamento.

As regras de cálculo e conferência serão especificadas no Documento 02.

## 11.3 Movimentações de estoque

Vendas, cancelamentos, devoluções e estornos deverão gerar as movimentações de estoque correspondentes, conforme suas regras de negócio.

Os fluxos específicos serão definidos posteriormente.

## 11.4 Emissão fiscal

A emissão fiscal ficou fora do MVP acadêmico original. O suporte a NF-e e NFC-e vinculadas à venda passa a objetivo da evolução do produto. Tipo aplicável, integração, regras de emissão e homologação dependem de levantamento com a loja e o contador. Os comprovantes existentes e o PDF de orçamento conservam caráter não fiscal.

---

# 12. Ordem de Serviço

O módulo de manutenção será denominado **Ordem de Serviço (OS)**.

A capacidade habilitável preserva o fluxo completo de atendimento, inclusive serviços terceirizados, identificação própria do cliente, peças, recebimentos e garantia.

## 12.1 Informações levantadas

* Dados do cliente.
* Marca do aparelho.
* Modelo.
* Cor.
* IMEI.
* Defeito relatado.
* Diagnóstico inicial.
* Checklist.
* Orçamento.
* Custos.
* Preço final.
* Garantia.

Os campos obrigatórios serão definidos na especificação.

## 12.2 Fluxo aprovado

1. O cliente apresenta o aparelho.
2. O atendente registra os dados e o problema relatado.
3. É realizada uma avaliação inicial.
4. O aparelho passa por checklist.
5. Uma ordem de serviço é registrada.
6. O estabelecimento entrega um comprovante de recebimento do aparelho ao cliente.
7. É preparado um orçamento.
8. Quando necessário, são realizadas cotações externas.
9. O cliente recebe o orçamento.
10. O cliente autoriza a execução.
11. O serviço é executado internamente ou por terceiro.
12. O cliente retira o aparelho.
13. O pagamento é realizado na retirada.
14. O estabelecimento entrega o recibo de garantia.

O comprovante de recebimento deverá registrar que o aparelho ficou sob responsabilidade do estabelecimento.

## 12.3 Integração com estoque

A Ordem de Serviço deverá permitir selecionar produtos cadastrados no estoque.

Exemplo: selecionar uma tela disponível para realizar a substituição em um celular.

Quando uma peça não estiver cadastrada ou disponível, será necessário cadastrá-la e registrar sua entrada no estoque antes de utilizá-la na OS.

A gestão completa de compras não será exigida no MVP.

## 12.4 Terceirização

O escopo original já previa serviços executados por terceiros, preservados na capacidade de OS.

Os registros, estados, responsabilidades e movimentações envolvidos serão especificados posteriormente.

## 12.5 Garantia

A entrega do recibo de garantia será obrigatória.

As regras de prazo, cobertura e atendimento em garantia serão detalhadas no Documento 02.

---

# 13. Autenticação e sessões

## 13.1 Sessão individual

Cada usuário terá direito a uma sessão simultânea.

Se realizar login em outro aparelho, a sessão anterior será encerrada automaticamente.

Não haverá limite total de sessões por empresa no MVP.

A regra anterior de limites configuráveis por empresa e usuário foi substituída.

## 13.2 Inatividade

O sistema deverá encerrar automaticamente sessões após um período de inatividade.

O tempo de inatividade será definido na especificação de segurança.

## 13.3 Administração de sessões

Somente o administrador da empresa poderá encerrar sessões de outros usuários da sua empresa.

A regra vigente de sessão única também se aplica ao Super Admin, conforme CA-18 do Documento 02.

As regras de revogação e validação de sessões deverão ser implementadas no backend.

A configuração modular é capturada no login individual conforme MOD-01-R05. Alterações aplicam-se a novos logins. Os controles de segurança vigentes continuam efetivos durante toda a sessão.

---

# 14. Auditoria

## 14.1 Auditoria administrativa

O Super Admin poderá consultar registros administrativos da plataforma.

Esses registros não poderão expor dados operacionais das empresas.

## 14.2 Auditoria das empresas

O administrador da empresa poderá:

* Consultar os registros da própria empresa.
* Filtrar os registros por filial.

O acesso aos logs da empresa ficará restrito ao administrador da empresa.

Os eventos auditáveis, dados registrados e política de retenção serão especificados posteriormente.

---

# 15. Modelo comercial

O Korus será comercializado como SaaS.

O planejamento acadêmico original contemplava:

* Mensalidade do software.
* Valores associados a usuários e acessos.
* Cobrança por boleto.

A emissão de boletos e a implementação completa do faturamento serão realizadas em entregas posteriores.

A habilitação técnica prevista no MOD-01 é independente de contratação, planos, preços, mensalidades e cobrança. As regras comerciais da evolução e a política de inadimplência seguem pendentes nos marcos próprios.

O sistema não deverá presumir inadimplência nem realizar bloqueios automáticos por cobrança sem regras específicas.

---

# 16. Funcionalidades fora do MVP

| Funcionalidade                            | Situação             |
| ----------------------------------------- | -------------------- |
| Emissão de boletos                        | Implementação futura |
| Faturamento completo do SaaS              | Implementação futura |
| Emissão fiscal                            | Fora do MVP original. Evolução a especificar e homologar conforme §11.4 |
| Gestão completa de fornecedores e compras | Implementação futura |
| Relatórios gerenciais avançados           | Implementação futura |
| Fechamento mensal completo                | Implementação futura |
| Exportação gerencial em PDF e Excel       | Implementação futura |
| Cálculos de lucro e margem                | Implementação futura |
| Gestão de comissões                       | Implementação futura |

A exclusão do módulo de compras não impede o cadastro e a entrada de peças no estoque para utilização em ordens de serviço.

Os relatórios individuais e consolidados básicos previstos na administração das empresas permanecem no MVP.

---

# 17. Arquitetura e tecnologias

## 17.1 Tecnologias definidas

| Camada         | Tecnologia                  |
| -------------- | --------------------------- |
| Frontend       | Next.js, React e TypeScript |
| Backend        | NestJS 12 com Fastify       |
| Banco de dados | PostgreSQL 18               |
| Contêineres    | Docker                      |
| Versionamento  | Git e GitHub                |

A arquitetura será organizada por funcionalidades e domínios.

## 17.2 Banco de dados

O PostgreSQL 18 será executado em Docker.

O ambiente deverá contemplar:

* Persistência de dados.
* Inicialização controlada.
* Migrations versionadas.
* Separação entre ambientes.
* Banco descartável para testes.

## 17.3 Revisão da modelagem existente

A modelagem de persistência deverá contemplar:

* Hierarquia empresa–filial.
* Três perfis do MVP.
* Vínculo do usuário operacional a uma filial.
* Seleção de contexto pelo administrador.
* Controle de sessões.
* Restrição do Super Admin aos dados administrativos.

As migrations, os testes de persistência e a integração com PostgreSQL 18 real foram validados na fundação técnica da Sprint 01. Modelos e módulos posteriores requerem evidência própria antes de serem considerados validados.

Não será presumida compatibilidade automática com a nova estrutura.

## 17.4 Segurança

O sistema deverá garantir:

* Autenticação.
* Autorização por perfil.
* Autorização por empresa e filial.
* Isolamento multi-tenant.
* Controle de sessões.
* Proteção de credenciais.
* Auditoria.

A implementação técnica segue a revisão vigente do [Documento 03](../arquitetura/03-arquitetura-tecnica-v1.4.md), cujo caminho histórico mantém o sufixo v1.4.

---

# 18. Estado observado do projeto (revisão editorial de 05/11/2026)

O frontend possui rotas e componentes para sessão, Super Admin, categorias, produtos, unidades físicas, locais e estoque. Alguns componentes podem conservar fixtures; a existência de rotas, contratos e testes não comprova integração integral validada.

O backend possui a fundação técnica da Sprint 01 implementada e validada: NestJS 12 com FastifyAdapter, PostgreSQL 18, Prisma e migrations versionadas, isolamento multi-tenant com RLS, persistência de empresas e filiais, identidades, autenticação e sessões opacas, autorização por perfil/empresa/filial e infraestrutura de auditoria transacional. A validação utilizou PostgreSQL real e credenciais restritas de runtime.

A fundação foi validada por testes de persistência, HTTP/E2E e unitários, mas isso não representa a implementação de todos os módulos funcionais do MVP.

Após a fundação, o backend recebeu código, migrações e testes de Super Admin, convites, catálogo, unidades físicas, locais, estoque e SMTP. Esta revisão documental não executou testes e não valida esses avanços em produção. Vendas, reservas, caixa, OS e assinaturas não têm módulos de negócio identificados. A S04-01 aprovada por Matheus em 04/11/2026 é minuta de referência; OS-D01–OS-D10, revisão de Moretto/Hayashida e deliberação coletiva seguem pendentes.

O parágrafo anterior registra a inspeção de 05/11/2026. Em 21/12/2026, a base documental da #137 inclui código de Vendas, reservas, Caixa e OS. A presença de código e contratos não atesta a disponibilidade de toda capacidade nem o aceite do MOD-01.

---

# 19. Equipe

A equipe possui seis integrantes.

| Integrante               | Responsabilidade inicial                              |
| ------------------------ | ----------------------------------------------------- |
| Matheus Pereira da Silva | Arquitetura, gestão, documentação e regras de negócio |
| Moretto                  | Backend, arquitetura e hospedagem da API              |
| Giovanni Albino Marinho  | Frontend e UI/UX                                      |
| Pedro Hayashida          | Fullstack, banco de dados e regras de negócio         |
| Davi Samuel Fontanini    | Fullstack, integrações e segurança                    |
| Arthur Felipe Rodrigues  | Apoio aos demais integrantes                          |

As atribuições poderão ser ajustadas durante o planejamento das sprints.

A disponibilidade informada é flexível, principalmente após as 18h.

A capacidade semanal em horas não foi definida.

---

# 20. Metodologia de desenvolvimento

O Korus seguirá uma abordagem orientada por especificações (SDD).

SDD orienta o processo de definição e validação; a implementação do backend adotará Programação Orientada a Objetos (POO) conforme o Documento 03. As duas diretrizes são distintas e coexistem.

Sequência de trabalho:

1. Aprovar a visão e o escopo.
2. Elaborar o catálogo de requisitos.
3. Definir regras de negócio.
4. Produzir especificações por funcionalidade.
5. Revisar a arquitetura.
6. Criar o backlog e as GitHub Issues.
7. Planejar as sprints.
8. Implementar.
9. Testar e validar as entregas.

Cada funcionalidade deverá possuir critérios de aceite verificáveis antes de sua implementação.

## 20.1 Sprints

A duração aprovada será de **uma semana**.

A etapa de preparação será denominada Sprint 0.

A Sprint 1 foi executada. A minuta S04-01 registra a Sprint 04 unificada planejada para 05–18/11/2026; confirmar o cronograma vigente com a equipe.

---

# 21. Prazo

A data de referência acadêmica da revisão 1.0 é 17/09/2026.

A equipe acredita que a entrega deverá ocorrer antes de 19/11/2026.

O prazo oficial ainda precisa ser confirmado com a faculdade.

Até essa confirmação, 19/11/2026 será utilizado apenas como referência de planejamento, não como data oficial de entrega.

Na sprint comercial de 21–25/12/2026, 23/12 é o marco de demonstração local e 25/12 é o encerramento da sprint. A operação da piloto depende de homologação e das condições de release vigentes.

---

# 22. Pontos reservados ao Documento 02

A visão e o escopo modular ficam delimitados pelo MOD-01. As pendências da piloto e dos módulos futuros têm marcos próprios no Documento 02.

Os itens abaixo representam detalhamentos necessários para transformar as funcionalidades em especificações implementáveis, sem reabrir o escopo aprovado.

## 22.1 Multi-tenancy e permissões

* Matriz detalhada de operações por perfil.
* Regras de autorização por empresa e filial.
* Fluxo de criação automática da primeira filial.
* Regras de troca de contexto.

## 22.2 Autenticação

* Tempo de inatividade.
* Expiração e revogação.
* Tratamento de sessões simultâneas.
* Política interna do Super Admin.

## 22.3 Produtos

* Campos obrigatórios.
* Atributos específicos.
* Identificação individual e IMEI.
* Regras de categorias.
* Regras de códigos de barras.

## 22.4 Estoque

* Estados das transferências.
* Confirmação de recebimento.
* Momento de atualização dos saldos.
* Movimentações entre locais.
* Movimentações envolvendo terceiros.
* Cancelamentos e estornos.

## 22.5 Vendas e caixa

* Regras de desconto.
* Regras de pagamento.
* Cancelamentos e devoluções.
* Sangria.
* Fundo de caixa.
* Conferência e fechamento.

## 22.6 Ordem de Serviço

* Estados da OS.
* Checklist.
* Orçamento e autorização.
* Utilização de peças.
* Terceirização.
* Retirada.
* Pagamento.
* Garantia.

## 22.7 Requisitos não funcionais

* Segurança.
* Desempenho.
* Integridade.
* Disponibilidade.
* Recuperação de dados.
* Usabilidade.
* Acessibilidade.
* Manutenibilidade.

Esses pontos deverão receber requisitos, regras e critérios de aceite específicos.

---

# 23. Critério de encerramento da visão e escopo

Para a revisão 1.0, a equipe aprovou:

* A visão do Korus.
* O público-alvo.
* A hierarquia organizacional.
* Os três perfis.
* A composição do MVP.
* Os módulos operacionais obrigatórios.
* O white-label.
* O controle de sessões.
* As funcionalidades adiadas.
* A metodologia SDD.
* As sprints semanais.

A data acadêmica permanece pendente de confirmação, sem impedir o encerramento da definição do produto.

A revisão 1.1 registra a aprovação funcional de Matheus Pereira da Silva para a consolidação MOD-01. A revisão técnica permanece pendente.

---

# 24. Próxima etapa

O Documento 02 reúne o contrato prioritário da #138 e os requisitos compartilhados com as #139–141. Cada issue implementa o recorte aprovado para suas capacidades e comprova o aceite correspondente.

---

**Fim do Documento 01 — Visão e Escopo do Korus.**
