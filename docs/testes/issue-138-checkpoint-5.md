# Issue #138 · Checkpoint 5

A gestão está em **Empresas → Detalhes da empresa → Módulos da empresa**. O BFF expõe `GET` e `PATCH /api/super-admin/empresas/:id/modulos` e encaminha os métodos equivalentes para `/super-admin/empresas/:id/modulos`. A configuração diz respeito à empresa inteira. A sessão validada pelo backend fornece a fotografia que orienta as páginas operacionais e a navegação.

| Critério | Evidência |
| --- | --- |
| 1. Consulta administrativa | `modulos-empresa-relay.test.ts` e GET 200 pelo Next.js com sessão real de Super Admin |
| 2. Escopo de perfis | Testes do relay para Administrador e Operacional em GET e PATCH. GET 403 para ambos no Next.js com sessões reais |
| 3. Fundação obrigatória | `modulos-empresa-section.interaction.test.tsx` e gestão desktop com o estado “Sempre habilitada” |
| 4. Módulo indisponível | Teste de controle bloqueado de White-label. Catálogo administrativo informa disponibilidade do backend |
| 5. Dependências e composição de lote | Teste com Estoque e Vendas e Caixa. No navegador, seleção de Clientes exige desabilitar Ordens de Serviço antes da confirmação |
| 6. Sem alteração efetiva | Revisão indisponível sem mudança. O payload carrega somente as diferenças |
| 7. Gestão sem justificativa | Decisão atual do desenvolvedor. O diálogo confirma o lote, e API e auditoria aceitam a alteração sem campo de justificativa |
| 8. Confirmação e submissão | Testes de confirmação explícita, prevenção de envio duplicado e atualização pela resposta. Captura mobile e PATCH 200 reais |
| 9. Conflito de versão | Teste de reconsulta, descarte da seleção e nova confirmação. PATCH defasado real retornou 409 |
| 10. Carregamento e erro | Teste de carregamento sem controles, falha e nova consulta |
| 11. Envelope modular | Regressão do BFF em PostgreSQL. Exportação via Next.js retornou 403 com `MODULE_DISABLED` |
| 12. Navegação por capacidade | `navigation.test.mts` e `empresa-navigation.interaction.test.tsx`. A mesma sessão antiga conservou o menu de OS após a mudança |
| 13. Vendas e Caixa | Teste de inclusão e exclusão das duas entradas pela mesma capacidade `VENDAS_CAIXA` |
| 14. Acesso direto e SSR | `protected-view.test.mts` e acesso direto a OS após novo login. O navegador exibiu o estado modular antes de carregar dados |
| 15. Sessão com fotografia vazia | Teste de SSR distingue fotografia vazia de erro. Navegador carregou o Dashboard da fundação com configuração operacional desabilitada |
| 16. Falha ao obter capacidades | SSR diferencia resposta incompleta, sessão expirada, perfil negado e fotografia vazia. O menu começa pela fundação |
| 17. Dashboard | Testes de resposta parcial e caminho empresarial preservados. O navegador observou somente a consulta do Dashboard, com blocos de negócios omitidos |
| 18. PDV sem Clientes | Testes de atendimento e histórico sem consulta cadastral. Navegador abriu venda real na filial sintética com os controles cadastrais omitidos |
| 19. Documentos | Acesso direto aos documentos de OS e Vendas bloqueado pelo SSR sem chamadas operacionais. Os comprovantes de Vendas respeitam os campos autorizados retornados pelo backend |
| 20. Responsividade e acessibilidade | Chrome headless com 1440 e 390 pixels, sem rolagem horizontal nas telas verificadas. Testes de teclado, controles rotulados e diálogo acessível |

## Relação com MOD-01

| Aceite | Cobertura |
| --- | --- |
| MOD-01-CA01, CA02 e CA03 | Gestão por empresa, fundação, dependências, autorização de Super Admin e contrato de auditoria do backend preservado |
| MOD-01-CA04 | Navegação derivada de sessão validada e evidência de mudança efetiva no login individual |
| MOD-01-CA05 | Menus, navegação direta, documentos, exportação, Dashboard e BFF |
| MOD-01-CA06 | Impacto no próximo login e nos links públicos explicado no diálogo. Preservação de operações demonstrada no Checkpoint 4 |
| MOD-01-CA07 | Suíte em banco descartável com migrations vigentes. A estratégia de entrega da Issue é avaliada na etapa seguinte |

As capturas foram geradas com dados sintéticos servidos por Fastify e PostgreSQL 18 locais, através do Next.js. A decisão sobre a identificação histórica de clientes continua vinculada à #139. O tema publicado continua sujeito ao escopo e à disponibilidade da #140.
