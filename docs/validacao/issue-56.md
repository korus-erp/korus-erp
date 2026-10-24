# Validação da issue 56 — Catálogo no navegador

Data: 24/10/2026. Base: `developer`, commit `3c1630f`, após merge da issue 55.

## Entrega

- Cadastro de produto exige escolha explícita entre `QUANTIDADE` e `UNIDADES`.
  A edição preserva o modo imutável e não o envia no PATCH.
- Cadastro/consulta de unidades usa o contrato atual de conferência e localização.
  Identidade cadastrada não é apresentada como entrada no estoque.
- Exclusão lógica integrada ao DELETE real, com confirmação, prevenção de envio
  duplicado, retorno de foco e tratamento neutro de conflito de estoque/unidades.
- BFF aceita o stream vazio entregue pelo Next.js no DELETE, com timeout e limite
  de chunks; rejeita conteúdo e não envia tipo JSON quando não há corpo.
- O dashboard deixou de indicar categorias como módulo indisponível.
- Diálogo de unidades mantém a rolagem horizontal restrita à tabela. Na prova
  com viewport de 567 px, largura e conteúdo do diálogo mediram 510 px, sem
  transbordamento horizontal dos textos e controles.

Arquivos afetados: componentes/modelos/serviços/testes de produtos em
`frontend/src/features/empresa/produtos/`; rota BFF de produto individual;
componente/teste do dashboard empresarial; nova suíte
`backend/test/catalogo-bff.persistence.e2e-spec.mjs` e sua inclusão na configuração
de persistência. O teste integrado é JavaScript para consumir os dois projetos
sem alterar seus limites de compilação TypeScript. Não há mudança de schema,
migração, permissão ou regra de negócio no backend.

## Evidências

| Verificação | Resultado |
| --- | --- |
| Frontend `npm test` | **Aprovada**: 177 testes unitários/contratuais e 64 de interação |
| Frontend `npm run lint`, `npm run typecheck`, `npm run build` | **Aprovadas** |
| Teste específico do dashboard após ajuste do aviso | **Aprovada**: 3 testes |
| Backend `npm test` | **Aprovada**: 240 testes |
| Backend `npm run test:e2e` | **Aprovada**: 30 testes HTTP |
| Backend `npm run typecheck`, `npm run lint` | **Aprovadas** |
| Backend `npm run test:persistence:isolated` | **Aprovada**: 252 testes, 26 migrações reais; 1 caso opcional de inspeção manual ignorado |
| Navegador com API e PostgreSQL descartáveis | **Aprovada** nos cenários abaixo |
| Revisão Standards / Spec | **Aprovadas**, sem achados pendentes após correções |
| `git diff --check` | **Aprovada** |

No navegador foram verificados login de administrador e operacional, criação e
edição de categoria/produto, troca de filial sem novo login e catálogo independente,
filial operacional fixa, categorias sem ações de escrita para operacional,
registro/consulta de unidade, IMEI com zeros iniciais, duplicidade com formulário
preservado, exclusão lógica bem-sucedida e recusa por unidade pendente. Foi usada
navegação por teclado nos formulários. As provas automatizadas complementam
esses cenários com erros de autorização e acesso a outra empresa/filial e Super Admin.

As regressões foram observadas antes das correções: controle de estoque ausente,
ação de exclusão ausente, situação da unidade ausente e DELETE incompatível com
stream vazio/JSON sem corpo. A primeira execução integrada também identificou a
expectativa incorreta de 400 para unidade em produto `QUANTIDADE`; o contrato real
retorna 409. A execução completa final passou após os ajustes.

## Reprodução e entrega ao desenvolvedor

1. Na pasta `frontend/`, executar os scripts de testes, lint, typecheck e build acima.
2. Na pasta `backend/`, executar os scripts de testes acima. Para a fatia integrada:
   `npm run test:persistence:isolated -- --test-file=test/catalogo-bff.persistence.e2e-spec.mjs`.
3. Opcionalmente, no PowerShell de `backend/`, definir
   `$env:KORUS_BROWSER_SMOKE='1'` antes do comando da fatia. A fixture fica aberta
   por até 15 minutos; `.catalogo-browser.log` na raiz informa URL da API, IDs e
   e-mails exclusivamente de teste. A senha de fixture consta no teste, sem usar
   credenciais reais. Em outro terminal de `frontend/`, definir `KORUS_BACKEND_URL`
   com essa URL e iniciar `npm run dev -- --port 3000`.
4. Finalizar a inspeção criando `.catalogo-browser.done.log` na raiz; parar o
   frontend. O runner encerra a API e remove somente seu banco/volume descartáveis.
5. Revisar o diff e decidir commit, push e PR. O `frontend/package-lock.json`
   já possuía uma alteração local, preservada e fora desta entrega.

O banco de desenvolvimento não foi migrado nem resetado. Para uso normal, conferir
as migrações locais conforme o onboarding existente antes de iniciar a aplicação.
Nenhuma dependência foi instalada ou atualizada. Não foram alterados `.github/`,
README ou documentos normativos. A issue não foi encerrada no GitHub.

A skill `code-review` referencia `docs/agents/issue-tracker.md`, ausente neste
repositório, e orienta executar `/setup-matt-pocock-skills` para configurar esse
fluxo. A revisão desta entrega usou a issue 56 fornecida e os documentos normativos
existentes; não foi necessário alterar a configuração para realizá-la.
