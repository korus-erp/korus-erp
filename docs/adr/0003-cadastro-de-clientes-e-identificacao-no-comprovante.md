# Cadastro de clientes e identificação no comprovante de venda

Decisões aprovadas no levantamento da #139, com a validação cruzada prevista na issue ainda pendente. Este registro trata das decisões de Clientes ligadas a MOV-02 e MOV-P05. [Issue #139](https://github.com/korus-erp/korus-erp/issues/139) · [Documento 02](../requisitos/02-catalogo-de-requisitos.md#adendo-mod-01--contrato-prioritário-da-issue-138)

A edição do cliente pode mudar a identificação exibida se uma reimpressão consultar sempre o cadastro atual. Novas vendas fixam os dados de identificação na conclusão para reproduzir o comprovante. Listagem e detalhe de Vendas continuam consultando o cadastro atual quando autorizados, o que preserva suas projeções operacionais.

## Cadastro e edição

- Um cadastro por documento normalizado dentro da empresa, compartilhado entre filiais. Exigir exatamente um CPF ou CNPJ válido, inclusive CNPJ alfanumérico. O documento é imutável nesta entrega. Cadastro repetido ou concorrente retorna `409` e o perfil autorizado pode localizar o registro pela busca exata. A correção de documento exige uma operação própria a definir.
- Nome ou razão social e telefone são opcionais. Usar as validações vigentes do PDV, com nome de até 120 caracteres após aparar e telefone com DDD de 10 ou 11 dígitos. Na edição, os campos opcionais podem ser limpos e o endereço pode ser removido por inteiro.
- Armazenar no próprio registro `Cliente` um único endereço opcional. Quando informado, exigir CEP, logradouro, número ou a opção explícita **Sem número**, bairro, cidade e UF. Complemento é opcional. A restrição deve aceitar o conjunto completo ou a ausência de endereço e preservar o cadastro, o ID e os vínculos dos clientes legados.
- Aceitar CEP de oito dígitos com ou sem máscara e as 27 siglas de UF. Aparar os textos e limitar logradouro e complemento a 120 caracteres, bairro e cidade a 80 e número a 20. Número aceita texto como `12A`.
- Edição autorizada usa a versão lida. Uma edição concorrente com versão antiga recebe `409`, preserva os valores digitados e permite revisar o cadastro atualizado. Uma tentativa sem mudança efetiva não gera auditoria adicional. Alterações efetivas auditam IDs e campos alterados na mesma transação, sem valores pessoais.

## Autorização, consulta e integração

- Operacional e Administrador listam, cadastram, consultam e editam no módulo Clientes. O Operacional atua na sua filial ativa e o Administrador pode operar na filial ativa selecionada da própria empresa. O contexto **Todas as filiais** é somente leitura e exclusivo do Administrador. Super Admin fica restrito à gestão modular.
- A lista apresenta documento completo, nome ou razão social quando houver e bairro quando informado. O detalhe apresenta documento completo e dados autorizados de contato e endereço. A projeção de cada superfície vale para ambos os perfis. A listagem é paginada e permite localizar por trecho do nome ou razão social. A busca exata usa CPF/CNPJ no corpo de `POST`. CPF/CNPJ, telefone e endereço ficam fora de URLs, logs e auditoria. As respostas cadastrais não são armazenadas em cache.
- A base `/empresas/:empresaId/filiais/:filialId/clientes` oferece `GET` de lista e detalhe, `POST` de cadastro e de busca exata e `PATCH` de edição. A base `/empresas/:empresaId/clientes` oferece lista, detalhe e busca exata no consolidado do Administrador. O `POST` de busca consolidada é uma leitura na fronteira autorizada e requer suporte específico em `READ_ONLY`. A [política de RLS atual](https://github.com/korus-erp/korus-erp/blob/5e68ddd/backend/prisma/migrations/20261212020000_vendas/migration.sql#L139-L167) exige `READ_WRITE` inclusive para leitura de Cliente. A ampliação de leitura precisa preservar a restrição de escrita e os grants mínimos.
- O PDV reaproveita o cadastro empresarial. Conserva a busca e o vínculo vigentes, a possibilidade de remover o vínculo e a conclusão da venda sem cliente ou endereço. Sua complementação preenche apenas nome ou telefone nulos. A edição cadastral usa operação autorizada própria. [Restrição vigente de complementação](https://github.com/korus-erp/korus-erp/blob/5e68ddd/backend/prisma/migrations/20261216010000_identificacao_opcional_venda/migration.sql#L4-L26).
- Para a [#141](https://github.com/korus-erp/korus-erp/issues/141), a seleção autorizada usa busca exata por CPF/CNPJ via `POST`. A projeção retorna ID, nome ou razão social quando houver e documento mascarado. O orçamento referencia o ID. Documento completo, telefone e endereço dependem de autorização no caso de uso. A #141 decide os campos e o momento da fotografia do orçamento.

## Comprovante de venda

| Venda | `CLIENTES` habilitado | `CLIENTES` desabilitado |
| --- | --- | --- |
| Concluída com fotografia após esta entrega | Nome ou razão social quando informado e CPF/CNPJ completo da conclusão. | Nome ou razão social quando informado e CPF/CNPJ mascarado a partir da fotografia. |
| Concluída antes desta entrega, sem fotografia | Identificação do cadastro atual conforme o contrato vigente. | Comprovante sem identificação do cliente. |

A fotografia de novas vendas contém somente nome ou razão social quando informado e CPF/CNPJ. O acesso ao comprovante exige autorização de Vendas. O módulo `CLIENTES` desabilitado bloqueia consulta e cadastro de Clientes, inclusive no PDV. A lista e o detalhe de Vendas continuam sujeitos ao gate cadastral vigente. A OS preserva sua própria fotografia.
