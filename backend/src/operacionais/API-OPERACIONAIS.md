# API de usuários operacionais — issue #83

O administrador da própria empresa gerencia operacionais. Cada identidade possui
uma empresa e exatamente uma filial. Cadastro e edição aceitam apenas `nome`
(1–200 caracteres) e `email` (até 254 caracteres), com espaços externos removidos
e caixa preservada conforme a convenção de identidade existente. E-mail é único
globalmente; conflito retorna 409 sem identificar a conta existente.

Base de contexto: `/empresas/:empresaId/filiais/:filialId/usuarios`.
Empresa e filial são verificadas pela sessão, guards, executor autorizado e banco.
As rotas exigem administrador e filial ativa; operacional e Super Admin não
administram por esta API. Não existem rotas de bloqueio/desbloqueio ou exclusão.

| Método | Caminho relativo | Contrato |
| --- | --- | --- |
| POST | `/` | `{ nome, email }`; 201 com identidade pendente e desabilitada |
| GET | `/` | `pagina` (padrão 1, até 100000), `limite` (padrão 20, até 100); retorna `{ itens, total, pagina, limite }` |
| GET | `/:id` | Identidade operacional da filial selecionada |
| PATCH | `/:id` | `{ nome, email }`; não altera perfil, estado, habilitação ou vínculo |
| POST | `/:id/convite` | 202 `{ estado: "SOLICITADO" }`; registra intenção e desperta processamento |
| POST | `/:id/transferencia` | `{ filialDestinoId }`; 200 com identidade atualizada |

`GET /empresas/:empresaId/usuarios` oferece consulta consolidada das filiais
ativas, com a mesma paginação, exclusivamente para administrador e somente leitura.
Listagens ordenam por nome e ID e não incluem administradores nem credenciais.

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
