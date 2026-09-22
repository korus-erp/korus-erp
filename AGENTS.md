# AGENTS.md — Manual operacional do Korus

## 1. Visão geral do projeto

- Trate o Korus como um sistema de gerenciamento de lojas de celulares da equipe `LTD.2026.2-031`.
- Desenvolva o produto de forma incremental. Limite a primeira entrega exclusivamente ao módulo Super Admin descrito neste documento e nas especificações funcionais aplicáveis.
- Execute somente o objetivo da Issue ou da solicitação atual. Não antecipe funcionalidades, mesmo que apareçam em documentos de evolução futura.
- Não invente requisitos. Ao encontrar ambiguidade, lacuna ou contradição documental que altere comportamento, dados, segurança ou escopo, registre o conflito e solicite esclarecimento antes de implementar a parte afetada.

## 2. Fontes de verdade e documentação

Consulte as fontes conforme sua função:

1. `README.md`: contexto geral, apresentação e tecnologias declaradas do projeto.
2. `docs/SSD.md`: especificação oficial do sistema.
3. `super-admin-especificacao.md`: requisitos funcionais específicos do Super Admin.
4. `super-admin-especificacao-telas-v1.md`: delimitação da primeira entrega; a versão 1.0, datada de 09/09/2026, restringe o que pode ser implementado agora.
5. `AGENTS.md`: instruções operacionais permanentes para agentes de IA.
6. `.github/AIP-LTD.md`: protocolo acadêmico de desenvolvimento com IA.

- Use documentação ampla para orientar a evolução futura, nunca para antecipar item adiado pela especificação de telas v1.0.
- Em caso de contradição, não escolha uma interpretação silenciosamente: identifique os trechos conflitantes e peça decisão ao responsável.
- Considere a Issue como unidade de trabalho e valide seu alinhamento com a especificação oficial, conforme o protocolo acadêmico.
- Antes de trabalhar em `frontend/`, leia também `frontend/AGENTS.md` e siga suas instruções locais válidas.

### Estado documental verificado em 16/09/2026

- `docs/SSD.md` não está presente. Existe `docs/SDD.md`, ainda como modelo não preenchido; use-o apenas como contexto disponível, não como substituição silenciosa do documento oficial ausente.
- `.github/AIP-LTD.md` não está presente. Existe `.github/AIP.md` (AIP v1.1); respeite esse protocolo disponível e registre a divergência de nome quando ela for relevante.
- `super-admin-especificacao.md` e `super-admin-especificacao-telas-v1.md` não estão presentes no repositório. O escopo operacional abaixo registra somente as regras fornecidas para a criação deste manual; não deduza detalhes adicionais.

## 3. Escopo atual: primeira entrega do Super Admin

Implemente apenas capacidades explicitamente solicitadas dentro destes grupos:

- **Dashboard:** empresas ativas e bloqueadas; usuários habilitados; cadastros no período; convites pendentes e expirados; últimas ações administrativas. Exiba contratantes inadimplentes somente quando existir fonte de dados válida e regra confirmada.
- **Empresas:** listagem com hierarquia expansível; pesquisa e filtros; cadastro, detalhamento e edição cadastral; vínculo entre principal e franquias; bloqueio e desbloqueio; gestão do convite do administrador.
- **Usuários:** listagem, cadastro, detalhamento, edição, bloqueio individual, convites e solicitação de redefinição de senha.
- **Auditoria:** registro de ações administrativas, responsável, data e hora, entidade afetada, valores anteriores e novos quando aplicável, pesquisa e filtros.
- **Funcionalidades compartilhadas:** navegação, formulários, validações, tabelas, paginação, pesquisa e filtros, estados de carregamento e erro, feedback de operações e confirmação de ações sensíveis.

## 4. Fora do escopo inicial

Não crie telas, abas, endpoints, tabelas, serviços, modelos nem interfaces vazias para:

- assinaturas, planos, pagamentos, cobranças, preços ou descontos;
- contratação de módulos ou limites comerciais;
- painel operacional das lojas, estoque ou vendas;
- gestão dos funcionários internos;
- exclusão definitiva de empresas ou usuários;
- transferência de franquias ou usuários;
- matriz completa de permissões.

Só inclua qualquer item dessa lista mediante autorização explícita e atualização coerente do escopo aplicável.

## 5. Regras de negócio

### Hierarquia empresarial

- Modele somente os tipos `Principal`, `Franquia` e `Independente`.
- Limite a hierarquia a dois níveis: uma Principal pode possuir várias Franquias; uma Franquia não pode possuir Franquias.
- Permita que uma Independente exista sem Principal.
- Trate a Principal como entidade administrativa e não a contabilize como loja operacional.
- Valide no backend o tipo e os vínculos permitidos, inclusive em alterações cadastrais.

### Multi-tenancy e acesso

- Restrinja toda operação ao vínculo empresarial e ao escopo autorizado do usuário.
- Aplique autorização e isolamento de dados no backend. Nunca confie apenas em filtros, rotas ocultas ou controles visuais do frontend.
- Impeça leitura e alteração indevidas entre empresas, inclusive por identificadores manipulados, consultas, exportações e indicadores agregados.

### Bloqueios

- Trate bloqueio e desbloqueio como operações manuais, explícitas, justificadas e auditadas.
- Ao bloquear uma Principal, impeça o acesso das Franquias vinculadas sem apagar os bloqueios próprios delas.
- Ao desbloquear uma Principal, restaure apenas o efeito herdado; preserve bloqueios individuais das Franquias.
- Ao bloquear um usuário, não altere o acesso de outros usuários.
- Distinga no modelo e nas respostas o bloqueio próprio do bloqueio herdado.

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

O Documento 03 — Arquitetura Técnica v1.3 é a fonte normativa dos meios técnicos. Não substitua NestJS/Fastify, Prisma, PostgreSQL ou RLS por outras tecnologias sem decisão documentada. Ainda não presuma detalhes não aprovados de autenticação, serviço de e-mail, estratégia de API ou ferramenta de testes. Ao alterar Next.js, consulte primeiro a documentação local indicada por `frontend/AGENTS.md`, pois a versão instalada pode divergir de conhecimento anterior.

A inspeção técnica DC-09 foi concluída. Isso registra a verificação da estrutura e das decisões técnicas; não comprova que integrações futuras, migrações ou provas de Prisma com RLS já estejam implementadas.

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
- bloqueios herdados da Principal e bloqueios próprios de Franquias;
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
- Respeite o protocolo disponível em `.github/AIP.md` e, quando disponibilizado, o documento normativo `.github/AIP-LTD.md`.
- Não altere `README.md` ou a especificação oficial salvo quando uma tarefa autorizar explicitamente essa documentação.
- Mantenha todo código-fonte em `src/` após a equipe resolver a divergência da estrutura atual.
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
- mecanismo de autenticação, autorização e recuperação de senha;
- provedor de e-mail e ciclo de vida detalhado dos convites;
- formato e versionamento dos contratos entre frontend e backend;
- persistência, retenção e acesso aos registros de auditoria;
- origem e regra da inadimplência;
- framework e estratégia de testes;
- infraestrutura, deploy, observabilidade e gestão de segredos;
- identidade visual definitiva.
