# White-label administrativo

A API da #101 implementa a fronteira administrativa da [#76](https://github.com/korus-erp/korus-erp/issues/76). O integrador da #138 fornece `WhiteLabelCapability`, consultando a capacidade vigente na transação administrativa da empresa. Até a integração, a consulta exibe White-label desabilitado e as demais operações seguem o erro `403 MODULE_DISABLED`. O valor padrão é fechado. A tela administrativa e a autenticação mantêm a marca Korus.

## Transporte

- Use `GET /super-admin/empresas/:id/white-label` para obter a revisão atual. Envie `revisao` em JSON para `PATCH /rascunho` e `POST /publicar`.
- Os `PUT /rascunho/logo?revisao=N` e `PUT /rascunho/favicon?revisao=N` recebem bytes de imagem com `Content-Type: image/png` ou `image/webp`, conforme o tipo aceito.
- A prévia usa `GET /preview` e, quando há mídia, `GET /preview/logo?revisao=N` ou `GET /preview/favicon?revisao=N`. A API exige sessão Super Admin, perfil e revisão válida e entrega conteúdo com cache privado desabilitado.
- A publicação confirma a existência dos objetos fora da transação e revalida a revisão ao gravar o estado ativo e a auditoria. A limpeza técnica inicia com o backend quando o storage está configurado. Ela reserva lotes sem referência por prazo no PostgreSQL e confirma a remoção no R2 antes de finalizar o registro. Lotes falhos retornam à fila quando a reserva expira.

## Storage

Configurar no backend `WHITE_LABEL_R2_ENDPOINT`, `WHITE_LABEL_R2_BUCKET`, `WHITE_LABEL_R2_ACCESS_KEY_ID` e `WHITE_LABEL_R2_SECRET_ACCESS_KEY`. Usar bucket privado e credencial próprios com permissão restrita aos objetos de White-label. A configuração é necessária para operações que acessam mídia. A entrega autenticada do tema ao ambiente da empresa, aos documentos e à página externa de OS pertence à #102.
