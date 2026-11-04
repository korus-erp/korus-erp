# Toasts para feedback de ações

Status: especificação sintetizada em 29/10/2026; estratégia de testes confirmada pelo responsável nesta conversa. Sem implementação ou escolha de biblioteca nesta tarefa.

### Revisão autorizada para implementação — 29/10/2026

A solicitação posterior de implementação da Issue #80 autoriza executar esta especificação. O design de referência é o componente Toast no [Korus Design](https://www.figma.com/design/RKBxL8k1x26qEXaMhYStkY/Korus-Design?node-id=5-24), com quatro tipos e adaptações para desktop e celular.

Foi autorizada uma barra inferior de tempo restante: começa cheia, diminui até o encerramento do aviso e acompanha as mesmas pausas por mouse ou foco. Ela indica a duração do toast, não o processamento da operação. Essa decisão substitui a exclusão anterior de barras de progresso; a autorização de implementação substitui os trechos históricos que limitavam a tarefa à especificação. As demais regras permanecem aplicáveis.

A implementação utiliza React e as primitives existentes, sem dependências adicionais. Os ícones SVG do Figma são mantidos localmente e as cores continuam vinculadas aos tokens semânticos do Korus.

### Correções da revisão — 29/10/2026

Os formulários de configuração SMTP e de destinatário de teste mantêm os erros de validação nativa em português junto aos campos, associados por `aria-describedby` e sinalizados por `aria-invalid`. Fechar o resumo não remove esses detalhes nem os valores preenchidos; corrigir o campo atualiza sua mensagem.

A cobertura de composição utiliza o `RootLayout` real e uma fronteira de roteador que substitui a página. Um aviso prévio de teste permite verificar a continuidade e o tempo restante durante as navegações de login e logout, sem que essas ações emitam novos avisos. Verifica também a limpeza ao remontar o documento completo. O transporte e o cache do roteador Next.js não são exercitados nesse teste de DOM. A verificação pelo navegador foi dispensada pelo responsável nesta revisão.

### Ajustes de apresentação solicitados pelo responsável

Estas decisões substituem a abrangência geral de feedback nas ações abaixo:

- Login, saída e alteração de filial não emitem toasts, inclusive para validação ou falha. Os erros continuam explicados no próprio formulário ou controle.
- Categorias, produtos (incluindo importação CSV), locais de estoque, movimentações entre locais e movimentações de estoque usam somente toast para confirmar sucesso, sem repetir o aviso na tela. Os detalhes persistentes de erros continuam nos formulários e diálogos.
- O cadastro de empresa usa apenas o toast já emitido após a confirmação do serviço. A lista não recria uma mensagem de sucesso por `sessionStorage`.
- Salvar configuração SMTP e testar envio de e-mail usam somente toast para confirmar sucesso. O teste continua distinguindo aceite SMTP de entrega final.

### Revisão completa dos consumidores — 04/11/2026

Toda confirmação temporária de sucesso usa somente o toast, incluindo ativação
de conta, registro de unidade, edição e bloqueio de empresa, cadastro e bloqueio
de administrador e solicitação de convite. A navegação não recria banners de
sucesso a partir de marcadores em `sessionStorage`. As exceções de login, saída
e alteração de filial continuam sem toast.

Estados atuais de contas e convites, resultados de consultas, instruções,
prévia de importação, carregamento e detalhes persistentes de erros permanecem
na tela: são informações necessárias para usar o fluxo, sem uma segunda
confirmação da ação. Após ativação, a orientação e o link para entrar continuam
disponíveis mesmo depois de fechar o toast.

## Problem Statement

O Korus apresenta resultados de ações de maneiras diferentes entre telas. O usuário precisa receber feedback consistente e acessível ao cadastrar, salvar ou executar outras operações, inclusive quando a ação leva a uma nova página.

## Solution

Introduzir um componente compartilhado de toast para feedback temporário de ações existentes em todo o sistema: autenticação, Super Admin e ambiente das empresas. Preservar explicações persistentes de erros nos formulários, campos e diálogos. Estados de carregamento de página, acesso negado e listas vazias continuam na própria tela.

## User Stories

1. Como usuário, quero receber confirmação de uma ação concluída para saber seu resultado.
2. Como usuário, quero receber um resumo quando uma ação falhar para perceber que ela não foi concluída.
3. Como usuário de um formulário, quero um único toast resumindo problemas de validação para identificar a necessidade de revisar os dados.
4. Como usuário de um formulário, quero detalhes junto aos campos inválidos para saber o que corrigir após o toast desaparecer.
5. Como usuário de um diálogo, quero que a falha permaneça explicada dentro dele para poder corrigir ou repetir a operação.
6. Como usuário, quero manter os dados preenchidos após erros recuperáveis para não refazer meu trabalho.
7. Como usuário, quero distinguir sucesso, erro, informação e alerta por texto e ícone para compreender o aviso sem depender de cor.
8. Como usuário de desktop, quero encontrar os avisos no canto superior direito para localizar o feedback consistentemente.
9. Como usuário de celular, quero avisos no topo com margens adequadas para ler o conteúdo na tela disponível.
10. Como usuário, quero fechar um aviso manualmente para liberar espaço.
11. Como usuário, quero que os avisos desapareçam após um período previsível para continuar trabalhando.
12. Como usuário, quero pausar o tempo com mouse ou foco sobre o aviso para terminar a leitura.
13. Como usuário de teclado, quero alcançar e acionar o fechamento, inclusive com diálogo aberto, para controlar os avisos.
14. Como usuário de tecnologia assistiva, quero perceber novos avisos sem perder o foco da tarefa para acompanhar o resultado da ação.
15. Como usuário, quero no máximo três avisos visíveis para evitar excesso de mensagens simultâneas.
16. Como usuário, quero que avisos excedentes aguardem na fila para que seu tempo de leitura não seja consumido antes de aparecerem.
17. Como usuário, quero mensagens idênticas simultâneas agrupadas para não receber avisos repetidos.
18. Como usuário, quero que o feedback continue após uma navegação interna para acompanhar ações que redirecionam.
19. Como usuário, quero feedback consistente nos ambientes de autenticação, Super Admin e empresas para não reaprender sua apresentação.
20. Como usuário, quero que confirmações representem apenas resultados confirmados pelo serviço responsável para não confundir uma solicitação com uma operação concluída.

## Implementation Decisions

- Criar uma primitive compartilhada sem conhecimento de regras de domínio e integrar os resultados de ações existentes em todo o sistema. Não criar funcionalidades de negócio para demonstrar o componente.
- A abrangência aos ambientes existentes foi explicitamente autorizada nesta solicitação, incluindo os fluxos operacionais já implementados.
- Manter o RootLayout como Server Component neutro; infraestrutura global de apresentação pode ser composta nele com o limite cliente necessário. Não converter toda a aplicação em código cliente.
- Tipos: sucesso, erro, informação e alerta. Sucesso e informação duram 5 segundos; erro e alerta duram 8 segundos.
- Todos os tipos possuem fechamento manual. Pausar enquanto houver mouse ou foco sobre o aviso e retomar pelo tempo restante quando nenhuma dessas condições persistir.
- Exibir no máximo três avisos simultâneos. Os excedentes aguardam por ordem de chegada; seu tempo começa ao aparecer.
- Agrupar mensagens idênticas simultâneas sem reiniciar seu tempo. Não juntar resultados distintos apenas por pertencerem ao mesmo tipo.
- Uma tentativa de envio inválida gera um resumo, não um aviso por campo. Os detalhes permanecem associados aos campos.
- Falhas de operação também permanecem no formulário ou diálogo correspondente. Preservar os dados preenchidos e a prevenção existente de envios duplicados.
- O toast não move o foco nem bloqueia a interação. Fechamento operável por teclado, com nome acessível e foco perceptível, inclusive durante diálogos modais. Preservar o gerenciamento de foco da primitive de diálogo existente.
- Usar posição superior direita no desktop e topo no celular, respeitando margens e conteúdo legível.
- Preservar avisos e tempo restante durante navegação interna. Recarregar a página encerra os avisos; não há persistência entre recarregamentos.
- Utilizar tokens semânticos existentes, texto e ícones; não depender somente de cor. Manter português brasileiro e anúncios acessíveis sem roubar foco.
- A única ação dentro do toast é fechar. O processamento continua indicado pelo controle que iniciou a ação.
- Não apresentar falhas de carregamento, acesso negado ou listas vazias exclusivamente como toast; esses estados continuam na tela.
- Exibir sucesso somente após confirmação da implementação responsável. Preservar a distinção entre cadastro, solicitação de convite, aceite pelo serviço de e-mail e entrega. Não apresentar mocks como integração real.
- Não exibir senhas, tokens, credenciais, stack traces ou detalhes internos nos avisos.
- A adição de uma biblioteca específica está autorizada se a avaliação técnica demonstrar necessidade e compatibilidade. Nenhuma biblioteca foi escolhida ou instalada no levantamento.
- Não há alteração de schema, contrato de API, regras de autorização, multi-tenancy ou auditoria nesta especificação.

## Testing Decisions

Estratégia confirmada pelo responsável:

- Priorizar testes de comportamento público com o Vitest, Testing Library e user-event já adotados. Não testar estrutura interna de estado ou detalhes da biblioteca escolhida.
- Usar como fronteira principal a composição pública do componente compartilhado com ações consumidoras: disparar uma ação e observar avisos, nomes acessíveis, fechamento e foco.
- Cobrir quatro tipos, durações com relógio controlado, pausa e retomada pelo tempo restante, limite de três, ordem da fila, início do tempo somente ao exibir, agrupamento sem reinício e fechamento manual.
- Exercitar resultados confirmados, falhas e validações representativos dos três ambientes. Verificar resumo único, detalhes persistentes e preservação dos dados após falha.
- Cobrir o fechamento por teclado com diálogo modal aberto e ausência de mudança involuntária de foco. Não considerar uma simulação de DOM prova suficiente de anúncio correto em leitor de tela.
- Verificar continuidade em navegação interna e encerramento no recarregamento na composição global. Testes isolados do componente não comprovam esse comportamento.
- Seguir os testes de interação existentes de primitives, formulários e telas como referência; revisar os consumidores integrados para evitar ações sem feedback ou mensagens de sucesso antecipadas.
- Complementar com verificação em navegador de responsividade, sobreposição com diálogos, contraste, teclado e tecnologia assistiva.
- Na implementação, executar os scripts existentes de teste, lint, typecheck e build do frontend e revisar o diff com git diff --check. Relatar cada verificação como aprovada, reprovada, não executada ou inconclusiva por limitação do ambiente.

## Out of Scope

- Central de notificações, contador, histórico, push ou eventos recebidos posteriormente.
- Persistência dos avisos após recarregamento.
- Ações de desfazer, tentar novamente ou ver detalhes dentro do toast.
- Toasts de carregamento, barras de progresso e nova identidade visual.
- Novas operações de negócio, mudanças de backend e migração de banco.
- Escolha ou instalação de dependências e implementação nesta tarefa de especificação.

## Further Notes

- Esta especificação consolida as respostas Q1 a Q16. A aprovação inicial de implementação em Q17 foi expressamente retirada; esta tarefa produz somente a especificação.
- O código inspecionado já possui feedback inline e infraestrutura de testes de interação, mas não possui componente ou biblioteca de toast.
- A biblioteca deverá ser avaliada especialmente quanto à fila com tempo contado ao aparecer e à acessibilidade em conjunto com diálogos modais.
- A estratégia de testes acima foi confirmada pelo responsável após a síntese da especificação.
- O rastreador corresponde ao repositório GitHub configurado como origin; a publicação utiliza a label ready-for-agent conforme a skill invocada.
