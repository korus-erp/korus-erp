# AGENTS.md — Manual operacional do Korus

## 1. Visão geral do projeto

- Trate o Korus como o ERP modular de varejo especializado da equipe `LTD.2026.2-031`. Preserve as capacidades existentes de telefonia e assistência técnica e mantenha o núcleo neutro quanto ao segmento.
- Desenvolva o produto de forma incremental conforme a Issue atual e os Domínios 01–11 do Documento 02; a limitação histórica à primeira entrega do Super Admin não restringe issues posteriores autorizadas.
- Execute somente o objetivo da Issue ou da solicitação atual. Não antecipe funcionalidades, mesmo que apareçam em documentos de evolução futura.
- Não invente requisitos. Ao encontrar ambiguidade, lacuna ou contradição documental que altere comportamento, dados, segurança ou escopo, registre o conflito e solicite esclarecimento antes de implementar a parte afetada.

## 2. Fontes de verdade e documentação

Consulte as fontes conforme sua função:

1. `README.md`: contexto geral, apresentação e tecnologias declaradas do projeto.
2. `docs/requisitos/01-visao-e-escopo.md`: visão e limites do MVP.
3. `docs/requisitos/02-catalogo-de-requisitos.md`: regras funcionais e pendências normativas.
4. `docs/arquitetura/03-arquitetura-tecnica-v1.4.md`: meios técnicos; o caminho histórico não indica a versão do conteúdo.
5. `AGENTS.md` e instruções locais: operação dos agentes.
6. `.github/AIP.md`: protocolo acadêmico disponível; suas referências a `docs/SSD.md` estão desatualizadas e não podem substituir os Documentos 01–03.

- Use a Issue para delimitar a entrega e mantenha decisões pendentes fora da implementação. A minuta `S04-01-OS-v0.2.md` é referência de deliberação, não norma aprovada coletivamente.
- Em caso de contradição, não escolha uma interpretação silenciosamente: identifique os trechos conflitantes e peça decisão ao responsável.
- Considere a Issue como unidade de trabalho e valide seu alinhamento com a especificação oficial, conforme o protocolo acadêmico.
- Antes de trabalhar em `frontend/`, leia também `frontend/AGENTS.md` e siga suas instruções locais válidas.
- Ao alterar disponibilidade, dependências, sessões ou acesso modular, consulte o [MOD-01 vigente](docs/requisitos/02-catalogo-de-requisitos.md#adendo-mod-01--contrato-prioritário-da-issue-138) e suas garantias no Documento 03. A v0.5 é um registro histórico de levantamento e deliberação.

### Estado documental verificado em 05/11/2026

- `docs/SSD.md` não está presente. `docs/SDD.md` é um modelo, não substitui os Documentos 01–03.
- `.github/AIP.md` está presente como AIP v1.1; respeite esse protocolo disponível.
- `super-admin-especificacao.md` e `super-admin-especificacao-telas-v1.md` não estão presentes. As seções 3–4 abaixo registram o limite **histórico** da primeira entrega, não o estado do MVP atual.

## 3. Escopo histórico: primeira entrega do Super Admin

A primeira entrega autorizava apenas capacidades explicitamente solicitadas dentro destes grupos:

- **Dashboard:** empresas ativas e bloqueadas; usuários habilitados; cadastros no período; convites pendentes e expirados; últimas ações administrativas. Exiba contratantes inadimplentes somente quando existir fonte de dados válida e regra confirmada.
- **Empresas:** listagem com hierarquia expansível; pesquisa e filtros; cadastro, detalhamento e edição cadastral; vínculo entre empresa e filiais; bloqueio e desbloqueio; gestão do convite do administrador.
- **Usuários:** listagem, cadastro, detalhamento, edição, bloqueio individual, convites e solicitação de redefinição de senha.
- **Auditoria:** registro de ações administrativas, responsável, data e hora, entidade afetada, valores anteriores e novos quando aplicável, pesquisa e filtros.
- **Funcionalidades compartilhadas:** navegação, formulários, validações, tabelas, paginação, pesquisa e filtros, estados de carregamento e erro, feedback de operações e confirmação de ações sensíveis.

## 4. Fora do escopo daquela entrega inicial

Naquela primeira entrega, não se criavam telas, abas, endpoints, tabelas, serviços, modelos nem interfaces vazias para:

- assinaturas, planos, pagamentos, cobranças, preços ou descontos;
- contratação de módulos ou limites comerciais;
- painel operacional das lojas, estoque ou vendas;
- gestão dos funcionários internos;
- exclusão definitiva de empresas ou usuários;
- transferência de filiais entre empresas;
- matriz completa de permissões.

Em issues posteriores, consulte o Documento 02 e a autorização específica; esta lista histórica não revoga escopo aprovado depois.

## 5. Regras de negócio

### Empresas e filiais

- Trate a Empresa como unidade de isolamento multi-tenant.
- Toda Empresa deve possuir uma ou mais Filiais, e a primeira Filial deve ser criada automaticamente junto com a Empresa.
- Permita que o administrador da Empresa atue sobre as Filiais da própria Empresa conforme os requisitos e a matriz de permissões.
- Vincule cada usuário operacional a exatamente uma Filial por vez.
- Não crie perfil separado de administrador de Filial.
- Valide no backend os vínculos entre Empresa, Filial e usuários, inclusive em alterações cadastrais.

### Multi-tenancy e acesso

- Restrinja toda operação ao vínculo empresarial e ao escopo autorizado do usuário.
- Aplique autorização e isolamento de dados no backend. Nunca confie apenas em filtros, rotas ocultas ou controles visuais do frontend.
- Impeça leitura e alteração indevidas entre empresas, inclusive por identificadores manipulados, consultas, exportações e indicadores agregados.

### Modularidade

- Preserve a fundação obrigatória da Plataforma. Aplique a habilitação técnica por empresa, a matriz de dependências e a fotografia modular da sessão em conjunto com permissões e verificações vigentes. Somente Super Admin administra a configuração, com justificativa e auditoria atômica.
- Separe habilitação técnica da contratação, precificação e cobrança SaaS. Crie extensões de catálogo ou comportamento específico apenas com requisito aprovado. Segmento cadastral permanece informativo.

### Bloqueios

- Trate bloqueio e desbloqueio como operações manuais, explícitas, justificadas e auditadas.
- Ao bloquear uma Empresa, impeça o acesso dos seus usuários.
- Ao desbloquear uma Empresa, preserve o estado ativo ou inativo de cada Filial.
- Ao bloquear um usuário, não altere o acesso de outros usuários.
- Distinga bloqueio de Empresa, bloqueio de usuário e inativação de Filial.

### Inadimplência

- Mantenha a situação financeira independente da situação de acesso.
- Não bloqueie automaticamente uma empresa inadimplente.
- Trate a marcação manual de inadimplência como premissa pendente de validação.
- Não fabrique indicadores financeiros nem dados de inadimplência. Oculte ou sinalize como indisponível qualquer indicador sem fonte válida, conforme requisito aprovado.

### Convites

- Separe o cadastro do envio de convite; não presuma que uma operação implica a outra.
- Represente estados de convite explicitamente e valide as transições aceitas.
- Não grave tokens completos em logs, auditoria ou mensagens de erro.
- Só confirme envio de e-mail depois da confirmação do serviço responsável.

### Auditoria

- Gere registro rastreável para toda operação administrativa relevante, especialmente alterações de acesso, vínculos e dados cadastrais.
- Registre responsável, data e hora, entidade afetada e valores anteriores e novos quando aplicável.
- Mantenha logs administrativos somente para leitura pela aplicação.
- Nunca registre senhas, tokens, credenciais ou outros dados sensíveis.

## 6. Arquitetura e tecnologias

- Examine a arquitetura e os arquivos relacionados antes de implementar. Não imponha camadas, padrões ou bibliotecas ainda não adotados.
- Preserve a estrutura obrigatória do LTD e mantenha o código do frontend em `frontend/src/`. Siga as convenções adicionais de `frontend/AGENTS.md` ao criar ou mover módulos dessa aplicação.
- Separe responsabilidades de frontend, backend e persistência; centralize regras críticas de negócio e autorização no backend.
- No backend NestJS, aplique Programação Orientada a Objetos com classes de responsabilidades bem definidas, encapsulamento quando necessário e dependências explícitas fornecidas por injeção de dependências.
- Mantenha regras de negócio fora dos controllers, use interfaces apenas diante de fronteiras ou substituições reais e prefira composição a heranças artificiais. Preserve a testabilidade sem criar abstrações ou camadas vazias.
- Reutilize componentes e contratos quando apropriado, evite duplicação e mantenha os contratos entre frontend e backend consistentes.
- Não introduza dependências sem necessidade demonstrável e justificativa na entrega.
- Não faça refatorações amplas ou mudanças arquiteturais fora do objetivo da tarefa.

Tecnologias confirmadas ou declaradas:

- Frontend: Next.js, React e TypeScript.
- Backend: NestJS 12 com `FastifyAdapter`, organizado como monólito modular sobre Node.js.
- Persistência aprovada: PostgreSQL 18 compartilhado entre Super Admin e sistema, Prisma e migrações versionadas.
- Multi-tenancy aprovada: `empresa_id` e PostgreSQL RLS; o contexto de tenant deve ser estabelecido na mesma transação e conexão das consultas protegidas.
- Sessões aprovadas: tokens opacos persistidos no PostgreSQL.
- Implementação do backend: Programação Orientada a Objetos, conforme a seção 4.1 do Documento 03.
- Frontend existente com Next.js 16.3.5 (App Router), React 19.2.8, Tailwind CSS 4 e ESLint 9.
- Codex como ferramenta de IA.

O Documento 03 é a fonte normativa dos meios técnicos; a versão vigente é a declarada no cabeçalho, preservado o caminho histórico com sufixo v1.4. Não substitua NestJS/Fastify, Prisma, PostgreSQL ou RLS sem decisão documentada. Autenticação, convites, contratos HTTP e testes já têm implementações e contratos locais: examine-os antes de cada alteração. Parâmetros ainda pendentes em P-06/DC-07 continuam pendentes. Ao alterar Next.js, consulte a documentação local indicada por `frontend/AGENTS.md`.

A inspeção DC-09 foi concluída historicamente. O repositório contém hoje migrações, RLS e testes de persistência posteriores; a existência de testes não valida automaticamente cada fluxo novo.

## 7. Segurança e isolamento

- Valide e normalize entradas no backend, inclusive CNPJ, identificadores, paginação, filtros e transições de estado.
- Aplique autenticação e autorização no servidor em cada operação protegida, sem inventar o mecanismo enquanto ele não estiver definido.
- Garanta isolamento entre empresas tanto nas consultas quanto nas mutações e agregações.
- Proteja credenciais e segredos. Não versione arquivos `.env` que contenham valores reais.
- Remova ou mascare informações sensíveis de logs, auditorias, telemetria e respostas.
- Retorne mensagens úteis ao usuário sem expor stack traces, consultas, infraestrutura ou outros detalhes internos.
- Trate todas as decisões de acesso como regras do backend; o frontend apenas reflete o resultado autorizado.

## 8. Padrões de interface

- Use português brasileiro como idioma padrão e exiba datas como `DD/MM/AAAA`.
- Forneça mensagens claras de sucesso e erro e estados visualmente distintos para carregamento, lista vazia e falha.
- Preserve os valores preenchidos após erros recuperáveis e impeça envios duplicados.
- Solicite confirmação antes de operações sensíveis, deixando claro o objeto e o efeito da ação.
- Garanta navegação por teclado, semântica adequada e foco perceptível.
- Mantenha o layout responsivo e preserve pesquisa, filtros e paginação durante a navegação pertinente.
- Não estabeleça identidade visual definitiva sem orientação aprovada.

## 9. Fluxo de desenvolvimento

Antes e durante cada tarefa:

1. Leia a Issue ou solicitação e os documentos relevantes.
2. Examine a estrutura existente e todos os arquivos diretamente relacionados.
3. Liste as regras de negócio afetadas e confirme o escopo exato.
4. Identifique riscos, dependências, lacunas documentais e possíveis impactos de segurança ou multi-tenancy.
5. Apresente um plano antes de alteração significativa.
6. Implemente somente o solicitado, sem modificar arquivos não relacionados.
7. Crie ou atualize testes pertinentes quando houver implementação.
8. Execute apenas comandos de teste, lint e build realmente definidos no projeto.
9. Revise o diff final, inclusive com `git diff --check`, e verifique que não incluiu artefatos, segredos ou alterações acidentais.
10. Relate o que mudou, arquivos afetados, testes e verificações executados, resultados, limitações, pendências e ações necessárias do desenvolvedor.

- Não instale ou atualize dependências sem que isso faça parte explícita da tarefa.
- Não realize commit, push ou Pull Request sem autorização explícita do desenvolvedor.
- Preserve mudanças preexistentes do usuário e não reverta trabalho alheio.

## 10. Testes e validação

Priorize testes nos seguintes pontos quando relacionados à alteração:

- formato, validação e unicidade de CNPJ;
- tipos e limites da hierarquia empresarial;
- isolamento de dados entre empresas;
- bloqueio de empresas e inativação de filiais;
- bloqueio individual de usuários;
- estados, transições e segurança de convites;
- integridade e confidencialidade da auditoria;
- origem, escopo e exatidão dos indicadores administrativos.

- Use os scripts existentes no pacote afetado. Atualmente o frontend define `npm test`, `npm run lint`, `npm run typecheck` e `npm run build`.
- Nunca apresente dados simulados como operação real nem use mocks para afirmar integração real.
- Classifique cada verificação relatada como **aprovada**, **reprovada**, **não executada** ou **inconclusiva por limitação do ambiente**.
- Nunca afirme que uma verificação passou sem executá-la.

## 11. Restrições do repositório

- Preserve a estrutura acadêmica obrigatória do LTD.
- Não modifique nenhum arquivo em `.github/`.
- Respeite o protocolo disponível em `.github/AIP.md`.
- Não altere `README.md` ou a especificação oficial salvo quando uma tarefa autorizar explicitamente essa documentação.
- Mantenha o código das aplicações nas árvores `backend/src/` e `frontend/src/`, respeitando scripts e configuração em suas pastas próprias.
- Não crie arquivos, abstrações, endpoints, tabelas ou documentação sem necessidade para a tarefa.

## 12. Critérios de conclusão das tarefas

Considere uma tarefa concluída somente quando:

- a implementação corresponde à Issue e às fontes aplicáveis, sem itens fora do escopo;
- regras de negócio, autorização, isolamento e tratamento de dados sensíveis foram verificados;
- contratos, documentação e testes afetados foram atualizados quando necessário;
- verificações pertinentes foram executadas e relatadas honestamente;
- o diff contém apenas mudanças relacionadas, passou por revisão e não apresenta erros em `git diff --check`;
- limitações, decisões pendentes e documentos ausentes foram informados;
- nenhum commit, push ou Pull Request foi realizado sem autorização.

### Decisões técnicas ainda não definidas

Não decida estes itens por inferência; obtenha definição documental ou autorização na tarefa correspondente:

- detalhes de modelagem, migrações e consultas específicas de cada módulo, respeitando PostgreSQL, Prisma e RLS aprovados;
- parâmetros de segurança ainda abertos em P-06/DC-07, sem ignorar fluxos e contratos já implementados;
- validação jurídica/de privacidade e procedimento autorizado de eliminação/anonimização de auditoria (P-01/DC-08); AUD-01–06 já aprovam funcionalmente retenção e matriz de acesso no adendo MVP-10 do Documento 02;
- origem e regra da inadimplência;
- implantação de produção e observabilidade ainda não validadas; o pacote de deploy em `deploy/production/` é candidato para revisão;
- identidade visual definitiva.

## Agent skills

### Issue tracker

As issues do Korus ficam em `korus-erp/korus-erp` no GitHub. Consulte [o fluxo de issues](docs/agents/issue-tracker.md).

### Triage labels

Consulte [o mapeamento local de etiquetas](docs/agents/triage-labels.md).

### Domain docs

As skills usam o vocabulário em `CONTEXT.md` e as decisões em `docs/adr/`. Consulte [as referências de domínio](docs/agents/domain.md).
