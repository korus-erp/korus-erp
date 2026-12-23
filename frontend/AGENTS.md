<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Convenções arquiteturais do frontend Korus

## Estrutura e dependências

- Mantenha rotas e arquivos especiais do App Router em `src/app/`.
- Mantenha o `RootLayout` neutro, limitado a responsabilidades globais. Shells de ambiente pertencem aos respectivos Route Groups; atualmente, `(super-admin)` aplica o `SuperAdminShell` às rotas administrativas.
- Use `src/app/` para routing, layouts e composição de páginas, sem concentrar regras de domínio nessa camada.
- Agrupe código exclusivo de uma funcionalidade em `src/features/<área>/<funcionalidade>/`. No Super Admin, use `src/features/super-admin/`.
- Dentro de uma funcionalidade, crie somente as pastas exigidas pelo caso real: `components/` para apresentação, `hooks/` para estado e efeitos React, `model/` para contratos e regras puras, `services/` para acesso a dados e `data/` para fixtures locais.
- Mantenha componentes realmente reutilizáveis e sem conhecimento de funcionalidades em `src/components/ui/`.
- Direcione dependências da apresentação para hooks/modelos/serviços da própria funcionalidade e para UI compartilhada. Não faça componentes compartilhados importarem features, serviços ou mocks.
- Prefira imports relativos dentro da mesma funcionalidade e o alias `@/` ao cruzar limites de módulos. Não crie arquivos de exportação apenas para encurtar imports; use-os quando forem um ponto de composição real.
- Não mova um módulo para a camada compartilhada antes de existir reutilização concreta e semântica estável.
- Componentes compartilhados não devem importar features nem conhecer Super Admin, tenant ou regras específicas de uma funcionalidade.
- Não introduza repositories, casos de uso, ports/adapters ou outras abstrações preventivas sem uso concreto comprovado pela issue atual.

## Componentes e React

- Preserve `page.tsx` e `layout.tsx` como Server Components por padrão.
- Adicione `"use client"` somente ao ponto de entrada que precisar de estado, efeitos, eventos ou APIs do navegador. Tudo que ele importar fará parte do grafo cliente; mantenha esse limite tão baixo quanto a interação permitir.
- Use componentes de composição para organizar seções menores. Extraia responsabilidades quando houver acoplamento diferente — por exemplo, acesso a dados separado da composição visual — e não apenas por quantidade de linhas.
- Mantenha estado local próximo da interação que o utiliza. Não introduza estado global sem consumidores independentes que comprovem a necessidade.
- Defina props explícitas e coesas. Não crie componentes genéricos com opções para cenários hipotéticos.

## Domínio e acesso a dados

- Trate o frontend como consumidor das decisões de acesso; autenticação, autorização e isolamento são garantidos pelo backend, não por condicionais de interface.
- Mantenha regras de negócio e transformações em funções puras dentro de `model/`, sem dependência de React, DOM ou implementação de transporte.
- Nomeie projeções parciais conforme seu contexto; não apresente um DTO do Dashboard como entidade completa do domínio.
- Faça componentes consumirem contratos da funcionalidade, nunca fixtures diretamente.
- Isole o acesso em um contrato quando houver substituição concreta prevista. O ponto de composição em `services/index.ts` seleciona a implementação atual.
- Mantenha mocks em `data/` e implementações mock em `services/`, ambos dentro da feature. Para integrar a API Node.js, implemente o mesmo contrato e troque somente o binding do ponto de composição.
- Não misture mocks com respostas reais nem crie endpoints fictícios no frontend.

## Capacidades modulares

- Ao alterar sessão, navegação, páginas ou BFF de capacidades habilitáveis, consulte o [MOD-01](../docs/requisitos/02-catalogo-de-requisitos.md#adendo-mod-01--contrato-prioritário-da-issue-138) e o [Documento 03 §17](../docs/arquitetura/03-arquitetura-tecnica-v1.4.md#17-garantias-técnicas-do-mod-01).
- Mantenha um único frontend. Derive navegação, páginas, widgets e ações das capacidades autorizadas da sessão. Oculte módulos desabilitados, proteja o acesso direto e evite consultar recursos que a sessão não autoriza. O backend decide e aplica a autorização final.
- Preserve o HTTP 403 e o código `MODULE_DISABLED` do backend no BFF e apresente o estado de indisponibilidade conforme o envelope vigente. Preserve a semântica de autenticação e dos demais erros.

## White-label

- Trate o shell e a marca do Super Admin como internos à Korus e separados de futuros ambientes de tenant.
- Centralize configuração de marca em `src/config/` e consuma cores por tokens semânticos. Não espalhe valores de marca pelos componentes.
- Trate `WHITE_LABEL` como capacidade transversal. Consuma somente o tema publicado e autorizado via tokens semânticos e use o fallback padrão quando aplicável. Reutilize componentes, mantendo acessibilidade e responsividade. A resolução de tenant no pré-login depende do contrato seguro da #140.

## Interação e acessibilidade

Estas regras são transversais e obrigatórias para toda interface do frontend. Elas complementam os requisitos de acessibilidade visual e consistência de apresentação do Documento 02, sem alterar regras de negócio ou decisões arquiteturais do Documento 03.

### Identificação de registros nas interfaces

Nas interfaces destinadas ao usuário final, deve-se priorizar a exibição de nomes, descrições ou outras informações legíveis e representativas em vez de identificadores técnicos. Os identificadores devem permanecer restritos às operações internas do sistema, exceto quando sua exibição possuir relevância funcional ou operacional.

### Política de cursor e interatividade

- Todo elemento acionável deve comunicar visualmente que é interativo.
- Controles habilitados, especialmente botões, devem utilizar `cursor-pointer` ou o comportamento equivalente definido pela primitive compartilhada.
- Controles `disabled` ou em `loading` bloqueante devem utilizar `cursor-not-allowed` ou o comportamento visual equivalente do Design System.
- Elementos não interativos não devem utilizar `cursor-pointer` apenas por aparência.
- Use `button` para ações e `a` para navegação; não substitua elementos semânticos por `div` ou `span` interativos quando houver elemento HTML apropriado.
- Links devem preservar semântica, destino e comportamento de navegação apropriados.
- Resolva essa política preferencialmente nas primitives compartilhadas, para que as features não precisem repetir `cursor-pointer` em cada uso do Button oficial.
- Estados de loading que bloqueiam interação devem impedir acionamentos duplicados e comunicar a indisponibilidade de forma coerente com o cursor e a semântica do controle.

### Política mínima de acessibilidade

- Use HTML semântico: `button` para ações, `a` para navegação, `label` associado a campos, tabelas semânticas e headings hierarquicamente corretos.
- Toda funcionalidade essencial deve ser operável sem mouse. Preserve a navegação de teclado das primitives headless adotadas, sem contornar seus mecanismos nativos.
- Todo controle interativo deve possuir foco visível e perceptível. Não remova `outline` ou `focus` sem fornecer alternativa adequada, inclusive em temas white-label.
- Ações representadas somente por ícones devem possuir nome acessível por `aria-label`, texto `sr-only` ou mecanismo semanticamente equivalente. Ícones decorativos devem ser ocultados de tecnologias assistivas quando apropriado.
- Campos devem possuir label associado ou nome acessível equivalente, estado `disabled` coerente e estado `invalid` acessível quando aplicável. Mensagens de erro devem estar associadas ao campo; placeholder não substitui label persistente.
- Informações importantes não podem depender exclusivamente de cor. Estados como ativo, bloqueado, erro, sucesso e alerta devem possuir texto ou semântica equivalente.
- Texto, controles, estados, foco, botões e badges devem manter contraste adequado. Customizações white-label não podem reduzir legibilidade ou acessibilidade visual.
- Controles `disabled` devem impedir interação, usar semântica correta e possuir indicação visual coerente, sem depender apenas de uma alteração sutil de cor.
- Ações em processamento devem impedir envio ou acionamento duplicado quando aplicável, comunicar o estado ocupado com `aria-busy` ou equivalente quando apropriado e manter feedback compreensível.
- Dialogs devem possuir título acessível, descrição quando aplicável, navegação por teclado, fechamento adequado, gerenciamento de foco e retorno de foco. Não implemente manualmente focus trap quando a primitive oficial já o fornecer.
- Menus e dropdowns devem preservar teclado, foco, estados `disabled`, submenus, seleção e nomes acessíveis.
- Tabelas administrativas devem usar HTML semântico, com cabeçalhos identificáveis como cabeçalhos; não substitua tabelas por conjuntos arbitrários de `div` apenas por estética.
- Layouts responsivos não podem remover conteúdo essencial, ações, labels, nomes acessíveis ou capacidade de navegação por teclado.
- Temas white-label podem alterar tokens visuais, mas não podem alterar semântica, regras de interação, comportamento de teclado ou requisitos de contraste.

### Aviso de filial necessária

- Quando uma tela ou ação depender de filial selecionada e o administrador estiver em “Todas as filiais”, apresente o aviso em `Card className="p-5 sm:p-8"` com `EmptyState`, título “Selecione uma filial para…” específico da ação e descrição vazia quando não houver instrução adicional. Preserve as consultas consolidadas autorizadas e mostre o aviso junto da ação indisponível.
- Use em todas as telas o cabeçalho de Produtos: `PageTitle` para o título e, logo abaixo, um subtítulo com `mt-2 max-w-2xl text-sm leading-6 text-muted`. O recuo horizontal vem do conteúdo do `ApplicationShell`; telas internas não acrescentam padding lateral ao cabeçalho. Mantenha título e subtítulo visíveis também quando o aviso de filial necessária for apresentado.

### Responsabilidade das primitives do Design System

- Requisitos transversais de acessibilidade e interação devem ser resolvidos prioritariamente nas primitives compartilhadas do Design System.
- `Button` deve centralizar cursor, `disabled`, loading e `focus-visible`.
- `Input` deve centralizar foco, `disabled` e suporte a `aria-invalid`.
- `Dialog` e `DropdownMenu` devem preservar o comportamento acessível fornecido pelas primitives headless adotadas.
- Features devem consumir essas primitives e não recriar localmente semântica, gerenciamento de foco, atalhos de teclado ou estados comuns.

### Ações por registro nas listagens

- Use a última coluna da tabela, **Ações**, alinhada à direita. Na ficha mobile, use o rodapé da ficha. Mantenha a ação principal visível com um rótulo textual, como **Editar** ou **Ver detalhes**, conforme a tarefa da tela e a permissão do usuário. Use `Button` com variante `secondary` para comandos e preserve a semântica de link para navegação.
- Agrupe as ações secundárias em `DropdownMenu` com botão `ghost`, ícone de reticências horizontais e nome acessível contextual, como “Mais ações para Maria Silva”. Se houver uma única ação disponível, apresente-a diretamente.
- Coloque ações sensíveis no fim do menu e preserve suas confirmações. Mantenha as permissões e os estados de disponibilidade da tela. Preserve a navegação por teclado e o retorno de foco ao botão do menu ao fechar com `Esc`.

### Filtros de listagem

- Use um formulário de filtros acima dos resultados, no mesmo `Card` da listagem e da paginação. Use rótulos persistentes nos campos e siga Produtos e Empresas como referência para os controles **Buscar** (`primary`, `type="submit"`) e **Limpar filtros** (`ghost`, `type="button"`).
- **Buscar** aplica os filtros preenchidos ao grid. **Limpar filtros** limpa os campos e restaura os resultados. Ambas as ações voltam à primeira página e preservam o contexto autorizado da listagem, como a filial selecionada.

### Listagens mobile — Ficha organizada

Padrão aprovado: [C — Ficha organizada](https://www.figma.com/design/RKBxL8k1x26qEXaMhYStkY/Korus-Design?node-id=43-420).

- Ao criar ou alterar listagens de registros, use a ficha abaixo de 1280px, considerando a área ocupada pela sidebar. Preserve a apresentação desktop ao adaptar uma listagem para mobile.
- Use borda `line`, raio `card` e fundo `surface` no `Card` da listagem. Separe os registros por divisórias no mesmo `Card`. Cada ficha recebe 16px de padding.
- Apresente a identidade principal no topo, em 16px semibold, seguida de campos em duas colunas iguais, com gap de 16px. Rótulos usam 12px `muted`; valores usam 14px `ink`. Textos secundários da identidade mantêm seu estilo original.
- Campos extensos, como e-mail, motivo e observação, ocupam ambas as colunas. Permita quebra de palavras e valores longos; preserve todos os dados e estados, sem truncamento ou rolagem horizontal.
- Coloque ações por último, em largura completa, com gap de 12px, quebra de linha e alvos de pelo menos 44px de altura. Preserve nomes acessíveis, foco, destinos, confirmações, permissões e processamento.
- Para dados tabulares, use `Table` e seus slots: marque o `TableHead` da identidade com `mobileRole="title"` quando não for a primeira coluna; marque controles com `mobileRole="actions"` e campos extensos com `mobileFullWidth`. Uma coluna textual chamada “Ação” não é necessariamente um controle.
- Para listas com composição desktop própria, use `ResponsiveRecordContent`, compartilhando título, campos e ações com `RecordCardContent`. A lista pai fornece `ul`/`ol`, `li`, contêiner e divisórias.
- No mobile, use listas, headings e `dl`/`dt`/`dd`; no desktop, preserve tabelas semânticas. Renderize controles uma única vez e reutilize consultas e regras da feature.
- Este padrão trata registros, inclusive históricos, detalhes e modais. Navegação, indicadores, chips de seleção, mensagens de validação e listas de valores dentro de um campo mantêm sua semântica própria.
- Verifique título, associação de rótulos, campos longos, ações, permissões, estados e alternância de breakpoint nos testes. Testes DOM não comprovam a aparência responsiva; registre separadamente a validação visual quando executada.

### Critérios de verificação

Antes de concluir uma alteração de frontend, confirme que:

- botões habilitados indicam cursor interativo e controles indisponíveis comunicam visual e semanticamente sua indisponibilidade;
- nenhuma ação usa `div` ou `span` quando `button` ou `a` forem semanticamente apropriados;
- interfaces principais são operáveis por teclado e elementos interativos possuem foco visível;
- campos possuem nome acessível e ações exclusivamente por ícone possuem nome acessível;
- status e mensagens importantes não dependem exclusivamente de cor;
- dialogs e menus preservam gerenciamento de foco e navegação por teclado;
- temas white-label preservam contraste e legibilidade;
- regras comuns permanecem implementadas por padrão nas primitives compartilhadas.

## Testes e validação

- Coloque testes de regras puras junto ao arquivo de `model/` correspondente.
- Cubra mudanças em indicadores, hierarquia, bloqueios, usuários, convites, auditoria e filtros com casos determinísticos.
- Antes de concluir alterações no frontend, execute `npm test`, `npm run lint`, `npm run typecheck`, `npm run build` e `git diff --check` na raiz do repositório para a última verificação.
- Preserve comportamento, acessibilidade, responsividade e contratos existentes durante refatorações. Não altere textos ou aparência como efeito colateral de reorganização arquitetural.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
