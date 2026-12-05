# Korus — Visão e Escopo do Produto

**Versão:** 1.0 — Escopo aprovado pela equipe
**Data:** 17/09/2026
**Projeto:** Korus
**Equipe:** LTD.2026.2-031
**Integrantes:** 6
**Status:** Visão e escopo definidos; requisitos detalhados no Documento 02, com pendências normativas explícitas
**Prazo de referência:** Antes de 19/11/2026, sujeito à confirmação com a faculdade.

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

As decisões de escopo aqui registradas estão aprovadas pela equipe.

Detalhes de implementação, cálculos, fluxos excepcionais e critérios de aceite serão tratados nas especificações posteriores.

---

# 2. Visão do produto

O **Korus** será uma plataforma SaaS multi-tenant destinada ao gerenciamento de empresas que comercializam celulares, acessórios e outros produtos, além de prestarem serviços de manutenção.

O sistema permitirá que empresas administrem uma ou mais filiais, gerenciem usuários, personalizem sua identidade visual e realizem operações comerciais.

A plataforma contará com um ambiente administrativo global, denominado Super Admin, responsável pela administração dos clientes contratantes e do próprio SaaS.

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

Empresas que comercializam celulares, acessórios e outros produtos do segmento de telefonia e que podem oferecer serviços de manutenção.

O sistema atenderá empresas com uma ou múltiplas filiais.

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

Dentro da filial selecionada, poderá executar todas as operações disponíveis.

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
* Gerenciar informações comerciais do SaaS, conforme as funcionalidades disponíveis.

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
* Executar todas as operações da filial selecionada.
* Consultar informações individuais e consolidadas.

O administrador da empresa não poderá acessar outra empresa.

## 4.3 Usuário operacional

Responsável pelas atividades cotidianas da loja.

Cada usuário operacional pertencerá a uma única filial.

Suas atividades incluirão, conforme as permissões definidas:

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

A primeira entrega incluirá:

1. Super Admin.
2. Administração de empresas e filiais.
3. Autenticação, autorização e sessões.
4. White-label.
5. Produtos e categorias.
6. Estoque.
7. Vendas e caixa.
8. Ordem de Serviço.
9. Auditoria.

Esses módulos representam o escopo funcional aprovado.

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

O dashboard já implementado no frontend utiliza dados mockados.

A integração com backend e banco de dados deverá ser realizada durante o desenvolvimento.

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

O MVP deverá permitir personalização visual por empresa.

A personalização incluirá:

* Logotipo.
* Cores.
* Componentes visuais principais.

Haverá uma interface de personalização.

As configurações de uma empresa não poderão alterar a identidade visual de outra empresa.

A lista definitiva de componentes personalizáveis e suas propriedades será definida na especificação do módulo.

---

# 9. Produtos e categorias

O Korus terá um único módulo de produtos.

Não haverá módulos independentes de produtos e aparelhos.

Celulares, smartwatches, acessórios e outros itens serão cadastrados como produtos, respeitando as características aplicáveis a cada um.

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

O módulo deverá permitir registrar vendas e controlar as operações diárias do caixa.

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

A emissão de cupom fiscal não fará parte do MVP.

Será tratada como implementação futura.

---

# 12. Ordem de Serviço

O módulo de manutenção será denominado **Ordem de Serviço (OS)**.

O MVP contemplará o fluxo completo de atendimento, incluindo serviços terceirizados.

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

A primeira entrega contemplará serviços executados por terceiros.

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

O Super Admin poderá manter múltiplas sessões, conforme a política interna que será especificada.

As regras de revogação e validação de sessões deverão ser implementadas no backend.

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

O modelo inicialmente previsto contempla:

* Mensalidade do software.
* Valores associados a usuários e acessos.
* Cobrança por boleto.

A emissão de boletos e a implementação completa do faturamento serão realizadas em entregas posteriores.

As regras comerciais e a política de inadimplência ainda não estão aprovadas.

O sistema não deverá presumir inadimplência nem realizar bloqueios automáticos por cobrança sem regras específicas.

---

# 16. Funcionalidades fora do MVP

| Funcionalidade                            | Situação             |
| ----------------------------------------- | -------------------- |
| Emissão de boletos                        | Implementação futura |
| Faturamento completo do SaaS              | Implementação futura |
| Emissão de cupom fiscal                   | Implementação futura |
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

A implementação técnica segue o Documento 03 — Arquitetura Técnica, cujo cabeçalho atual declara v1.9 no caminho histórico com sufixo v1.4, sem alterar o escopo funcional deste documento.

---

# 18. Estado observado do projeto (revisão editorial de 05/11/2026)

O frontend possui rotas e componentes para sessão, Super Admin, categorias, produtos, unidades físicas, locais e estoque. Alguns componentes podem conservar fixtures; a existência de rotas, contratos e testes não comprova integração integral validada.

O backend possui a fundação técnica da Sprint 01 implementada e validada: NestJS 12 com FastifyAdapter, PostgreSQL 18, Prisma e migrations versionadas, isolamento multi-tenant com RLS, persistência de empresas e filiais, identidades, autenticação e sessões opacas, autorização por perfil/empresa/filial e infraestrutura de auditoria transacional. A validação utilizou PostgreSQL real e credenciais restritas de runtime.

A fundação foi validada por testes de persistência, HTTP/E2E e unitários, mas isso não representa a implementação de todos os módulos funcionais do MVP.

Após a fundação, o backend recebeu código, migrações e testes de Super Admin, convites, catálogo, unidades físicas, locais, estoque e SMTP. Esta revisão documental não executou testes e não valida esses avanços em produção. Vendas, reservas, caixa, OS e assinaturas não têm módulos de negócio identificados. A S04-01 aprovada por Matheus em 04/11/2026 é minuta de referência; OS-D01–OS-D10, revisão de Moretto/Hayashida e deliberação coletiva seguem pendentes.

O estado real do repositório deverá ser verificado antes de novas alterações.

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

A data de referência é 17/09/2026.

A equipe acredita que a entrega deverá ocorrer antes de 19/11/2026.

O prazo oficial ainda precisa ser confirmado com a faculdade.

Até essa confirmação, 19/11/2026 será utilizado apenas como referência de planejamento, não como data oficial de entrega.

---

# 22. Pontos reservados ao Documento 02

A visão e o escopo estão definidos.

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

A equipe aprovou:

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

**O Documento 01 está concluído em termos de visão e escopo.**

---

# 24. Próxima etapa

O próximo documento será:

**Documento 02 — Catálogo de Requisitos do Korus**

O levantamento começará por:

1. Multi-tenancy e hierarquia.
2. Perfis e permissões.
3. Autenticação e sessões.

Depois serão especificados os demais módulos do MVP.

As GitHub Issues serão criadas após a especificação das funcionalidades correspondentes.

---

**Fim do Documento 01 — Visão e Escopo do Korus.**
