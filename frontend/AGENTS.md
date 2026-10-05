<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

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

## White-label

- Trate o shell e a marca do Super Admin como internos à Korus e separados de futuros ambientes de tenant.
- Centralize configuração de marca em `src/config/` e consuma cores por tokens semânticos. Não espalhe valores de marca pelos componentes.
- Um futuro tema de tenant deve fornecer seus próprios tokens sem alterar ou duplicar os componentes compartilhados. Não implemente resolução dinâmica de tenant sem requisito específico.

## Testes e validação

- Coloque testes de regras puras junto ao arquivo de `model/` correspondente.
- Cubra mudanças em indicadores, hierarquia, bloqueios, usuários, convites, auditoria e filtros com casos determinísticos.
- Antes de concluir alterações no frontend, execute `npm test`, `npm run lint`, `npm run typecheck`, `npm run build` e `git diff --check` na raiz do repositório para a última verificação.
- Preserve comportamento, acessibilidade, responsividade e contratos existentes durante refatorações. Não altere textos ou aparência como efeito colateral de reorganização arquitetural.
