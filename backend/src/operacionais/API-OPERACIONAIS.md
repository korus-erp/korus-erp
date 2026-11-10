# API de usuários operacionais — issue #83

O administrador da própria empresa gerencia operacionais. Cada identidade possui
uma empresa e exatamente uma filial. Cadastro e edição aceitam apenas `nome`
(1–200 caracteres) e `email` (até 254 caracteres), com espaços externos removidos
e caixa preservada conforme a convenção de identidade existente. E-mail é único
globalmente; conflito retorna 409 sem identificar a conta existente.

Base de contexto: `/empresas/:empresaId/filiais/:filialId/usuarios`.
Empresa e filial são verificadas pela sessão, guards, executor autorizado e banco.
As rotas exigem administrador e filial ativa; operacional e Super Admin não
administram por esta API. Bloqueio e desbloqueio de operacionais pertencem ao
administrador da empresa; o endpoint global do Super Admin recusa esses alvos.
Não existem rotas de exclusão.

| Método | Caminho relativo | Contrato |
| --- | --- | --- |
| POST | `/` | `{ nome, email }`; 201 com identidade pendente e desabilitada |
| GET | `/` | `pagina` (padrão 1, até 100000), `limite` (padrão 20, até 100); retorna `{ itens, total, pagina, limite }` |
| GET | `/:id` | Identidade operacional da filial selecionada |
| GET | `/:id/historico-bloqueios` | `pagina` (padrão 1, até 100000), `limite` (padrão 20, até 100); histórico somente da filial consultada, do mais recente para o mais antigo |
| PATCH | `/:id` | `{ nome, email }`; não altera perfil, estado, habilitação ou vínculo |
| POST | `/:id/convite` | 202 `{ estado: "SOLICITADO" }`; registra intenção e desperta processamento |
| POST | `/:id/transferencia` | `{ filialDestinoId }`; 200 com identidade atualizada |
| POST | `/:id/bloquear` | `{ justificativa }` obrigatória, sem espaços externos; somente ATIVA → BLOQUEADA; 200 com identidade atualizada |
| POST | `/:id/desbloquear` | `{ justificativa }` obrigatória, sem espaços externos; somente BLOQUEADA → ATIVA; 200 com identidade atualizada |

Bloqueio revoga todas as sessões do alvo. Desbloqueio preserva `habilitada` e
não restaura sessões. A auditoria com ator, empresa, filial, valores anteriores,
novos e justificativa é gravada na mesma transação; sua falha reverte a operação.
Contas pendentes ou desativadas não admitem essas transições.

O histórico é somente leitura e usa os eventos reais `BLOQUEAR_CONTA` e
`DESBLOQUEAR_CONTA` concluídos com sucesso para o usuário e a filial consultada.
Retorna `{ empresaId, filialId, usuarioId, itens, total, pagina, limite }`; cada
item contém `id`, `acao`, `motivo` (ou `null` se ausente), `responsavel` (nome
cadastral atual do autor) e `ocorridoEm` (instante com fuso). Após transferência,
eventos de outra filial não são apresentados. Não há leitura geral da auditoria,
novos eventos sintéticos nem alterações nos registros existentes.

`GET /empresas/:empresaId/usuarios` oferece consulta consolidada das filiais
ativas, com a mesma paginação, exclusivamente para administrador e somente leitura.
Listagens ordenam por nome e ID e não incluem administradores nem credenciais.

## Pesquisa e situação — issue #85

As duas listagens aceitam `busca` opcional (até 254 caracteres após remoção de
espaços externos), por trecho literal de nome ou e-mail, sem distinguir maiúsculas,
e `estado` opcional: `PENDENTE_ATIVACAO`, `ATIVA`, `BLOQUEADA` ou `DESATIVADA`.
Busca vazia não filtra. Os filtros são combinados e aplicados antes de paginar,
inclusive ao total retornado, no mesmo contexto transacional autorizado/RLS.
Filtros desconhecidos, repetidos ou inválidos retornam 400. Não alteram o acesso:
operacional não administra usuários; consulta consolidada inclui só filiais ativas.

Na transferência, a filial da URL é o contexto ativo do administrador. O alvo pode
estar em outra filial da mesma empresa, inclusive inativa, para permitir resgate.
O destino deve ser uma filial ativa diferente da atual e da mesma empresa.
Contenção com outra alteração de usuário ou empresa retorna 409 recuperável;
o cliente pode tentar novamente após atualizar os dados. A operação recusada
não deixa vínculo, revogação, histórico ou auditoria parcial.
Não se abre consulta geral à filial inativa. Histórico anterior é preservado,
o vínculo anterior é encerrado, um novo é registrado e todas as sessões do alvo
são revogadas na mesma transação da auditoria. A origem não é reativada.

## Ativação por e-mail

Após cadastrar, solicite explicitamente o convite na rota acima. Cadastro não
envia convite implicitamente. O processador existente usa a configuração SMTP
vigente e a intenção recuperável no banco. `SOLICITADO` não confirma envio: somente
o aceite SMTP permite registrar `ENVIADO`. Não há novo provedor ou worker paralelo.

Reutilizam-se a página `/ativar`, `POST /auth/ativacao/validar` (`{ token }`) e
`POST /auth/ativacao` (`{ token, senha }`). Link com token no fragmento, hash no
banco, validade de 24 horas, uso único, senha scrypt e limites de tentativas seguem
o fluxo existente. Empresa bloqueada ou filial inativa impedem ativação/login.
Alterar o e-mail pendente invalida token e lease anteriores e recoloca uma intenção
já existente na fila para o endereço novo. Não solicita convite se não havia intenção.

O nome histórico da tabela `convites_administrador` foi preservado; ela passa a
atender também operacionais, sem duplicar estados, tokens ou processamento.
Eventos desses usuários são classificados como `OPERACIONAL` e vinculados à filial.
Cadastro, edição, transferência e solicitações possuem auditoria atômica com ator,
entidade, data/hora e projeções anteriores/novas quando aplicáveis, sem segredos.

## Validação local

Em `backend/`, execute `npm test`, `npm run typecheck`, `npm run lint`,
`npm run test:e2e`, `npm run build` e `npm run test:persistence:isolated`.
O último cria PostgreSQL descartável e aplica todas as migrations; não use reset
ou limpeza do banco existente. Para atualizar o ambiente de desenvolvimento,
confira o destino configurado e use `npm run prisma:migrate:deploy` antes de
iniciar a API. O SMTP local pode ser validado pelo Mailpit já previsto no projeto.
