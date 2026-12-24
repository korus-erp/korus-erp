# GitHub Issues

Use `korus-erp/korus-erp` para consultar as issues que delimitam o trabalho. Siga o [AIP](../../.github/AIP.md) e a hierarquia documental do [manual operacional](../../AGENTS.md).

Use o conector do GitHub ou o `gh`, conforme a disponibilidade. Com o CLI, especifique `--repo korus-erp/korus-erp` ao consultar, publicar ou alterar issues. Confirme o número e o repositório da issue antes de qualquer alteração.

Quando uma skill pedir publicação no tracker, crie uma issue somente se a publicação estiver autorizada. Use os modelos existentes em `.github/ISSUE_TEMPLATE/` e os vínculos nativos do GitHub para sub-issues e dependências, quando disponíveis.

## Preparação do pull request

Ao retomar uma issue, compare o contrato vigente e os PRs já integrados com o código no `HEAD`. Use as lacunas confirmadas para estimar o trabalho restante.

Ao iniciar, confira a branch, o HEAD, as alterações locais e a ponta remota da base. Repita a comparação antes de publicar. Se a base avançou, confira a sobreposição de arquivos, integre a base atual respeitando o histórico da branch e revalide as superfícies que se cruzam.

Antes de criar um pull request autorizado, confirme se já existe um PR aberto para a branch e confira a base. Se o conector negar a escrita por falta de permissão, use o `gh` autenticado, com `--repo korus-erp/korus-erp`. Confirme no GitHub a URL, a base, a branch e o SHA publicados. Ao atualizar um PR existente, publique na branch dele.

**PRs as a request surface: no.**
