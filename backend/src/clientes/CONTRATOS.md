# Clientes — Issue #139

O cadastro é compartilhado pela empresa. A filial ativa define o contexto autorizado da operação. Todas as rotas exigem sessão de empresa e a capacidade `CLIENTES` da sessão. Administrador e Operacional podem atuar na filial autorizada. O consolidado é exclusivo do Administrador e permite somente consultas. As respostas usam `Cache-Control: no-store`.

## HTTP

| Base | Método e sufixo | Retorno |
| --- | --- | --- |
| Filial e consolidado | `GET /` | `200 { itens, total, pagina, limite }`. Busca por trecho de nome via `busca`. `pagina` começa em 1. `limite` vai de 1 a 100, com padrão 20. A lista retorna `id`, `cpf`, `cnpj`, `nome` e `bairro`. |
| Filial e consolidado | `GET /:id` | `200` com cadastro completo, endereço e versão. |
| Filial e consolidado | `POST /busca` | `200 { cliente }` com cadastro completo ou `null` no contexto autorizado. CPF/CNPJ somente no corpo. |
| Filial | `POST /` | `201` com cadastro completo. |
| Filial | `PATCH /:id` | `200` com cadastro completo e versão vigente. |
| Filial | `POST /selecao` | `200 { cliente }` com projeção de seleção ou `null` para o contrato da #141. |

Base de filial `/empresas/:empresaId/filiais/:filialId/clientes`. Base consolidada `/empresas/:empresaId/clientes`. POST e PATCH exigem Origin confiável, inclusive no POST de consulta. Respostas de falha usam `{ statusCode, code, message, requestId }`. Validação é 400, sessão inválida é 401, contexto negado ou módulo desabilitado é 403, registro ausente no escopo é 404 e documento duplicado ou versão desatualizada é 409. O módulo desabilitado usa `MODULE_DISABLED`.

## Cadastro e alteração

Exemplo sintético de criação. `numero: null` dentro de um endereço seleciona **Sem número**. Para cadastrar sem endereço, omita `endereco` ou informe `null`.

```json
{
  "documento": "00.000.000/E08G-12",
  "nome": "Comércio de teste",
  "endereco": {
    "cep": "01310-100",
    "logradouro": "Avenida Paulista",
    "numero": null,
    "bairro": "Bela Vista",
    "cidade": "São Paulo",
    "uf": "SP"
  }
}
```

O PATCH admite `nome`, `telefone` e `endereco`, junto com `versaoEsperada`. Campo omitido preserva o valor vigente. Campo opcional com `null` limpa esse valor. Quando informado, o objeto `endereco` substitui o grupo inteiro. O documento permanece fixo. Uma edição sem mudança conserva a versão e a auditoria. Uma edição efetiva incrementa a versão e grava IDs e nomes dos campos alterados na mesma transação.

## Integração com Orçamentos #141

`POST /empresas/:empresaId/filiais/:filialId/clientes/selecao` recebe `{ "documento": "00.000.000/E08G-12" }`. Exemplo sintético de resposta autorizada.

```json
{
  "cliente": {
    "id": "33333333-3333-4333-8333-333333333333",
    "nome": "Comércio de teste",
    "documento": "**.***.***/****-12"
  }
}
```

Usar `id` como referência do cliente no orçamento. Nome ou razão social pode ser `null`. A seleção omite telefone, endereço, documento completo e dados próprios do PDF. A validade do vínculo, a autorização de Orçamentos e as projeções do seu documento compõem a #141. [ADR 0003](../../../docs/adr/0003-cadastro-de-clientes-e-identificacao-no-comprovante.md)
