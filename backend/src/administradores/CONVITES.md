# Administradores, convites e ativação — Issue #35

Referências: Documento 02 RF-006–007, RF-020–022, RN-019–022 e
CA-09–10; Documento 03 §§6–7 e §10. Nesta tarefa foram autorizados:
convite válido por 24 horas, senha de 8–36 caracteres com letras e números, cinco tentativas de
ativação por minuto por IP, primeiro administrador na transação do onboarding,
SMTP e caixa local. A página de ativação foi autorizada posteriormente como
extensão da entrega e está disponível em `/ativar` no frontend.
A proposta inicial de senha de 12–128 caracteres foi substituída em 09/10/2026
pela instrução do responsável: 8–36 caracteres, incluindo ao menos uma letra
e um número. Letras Unicode e caracteres especiais são permitidos; a senha
não é aparada.

## Contratos HTTP

As operações administrativas exigem sessão `SUPER_ADMIN`; mutações exigem
também o `Origin` permitido pela proteção CSRF existente. O ator vem da sessão,
não do corpo.

| Operação                                                          | Entrada                                                                            | Resultado                                                            |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `POST /super-admin/empresas`                                      | Cadastro existente, com `administrador: { nome, email }` para onboarding integrado | 201; Empresa com `administrador: { id, empresaId, estado }`          |
| `POST /super-admin/empresas/:empresaId/administradores`           | `{ nome, email }`                                                                  | 201; `{ id, empresaId, estado: "PENDENTE_ATIVACAO" }`                |
| `GET /super-admin/empresas/:empresaId/administradores`            | `pagina`, `limite` opcionais                                                       | 200; página de administradores da empresa                            |
| `GET /super-admin/empresas/:empresaId/administradores/:usuarioId` | Sem query                                                                          | 200; cadastro administrativo do administrador                        |
| `GET /super-admin/empresas/:empresaId/administradores/:usuarioId/convite` | Sem query | 200; `{ estado, podeSolicitar }`, sem token nem datas |
| `POST /super-admin/administradores/:usuarioId/convite`            | Sem corpo                                                                          | 202; `{ estado: "SOLICITADO" }`; não significa e-mail enviado        |
| `POST /auth/ativacao`                                             | `{ token, senha }`                                                                 | 200; `{ estado: "ATIVA" }`; não cria sessão                          |
| `POST /auth/ativacao/validar`                                     | `{ token }`                                                                        | 200; `{ estado: "VALIDO" }`; somente consulta, não consome nem ativa |

`GET .../convite` retorna somente o estado persistido (`SOLICITADO`,
`PROCESSANDO`, `ENVIADO`, `CONSUMIDO` ou `null` quando não há convite) e
`podeSolicitar`. Este booleano é verdadeiro para uma conta pendente sem convite
ou com convite `ENVIADO` expirado. A mutação revalida as condições no banco.
`ENVIADO` indica aceite pelo servidor SMTP, não entrega na caixa. A consulta
exige sessão global Super Admin, empresa e administrador vinculados, usa uma
projeção fixa e não expõe token, hash, expiração, tentativas ou metadados de
entrega. A função SQL tem `EXECUTE` restrito ao runtime, sem conceder leitura
direta da tabela de convites.

### Consultas administrativas — Entrega 04A-1

Ambos os GETs exigem sessão global ativa de `SUPER_ADMIN`. Sem sessão retornam
401; outros perfis retornam 403. `empresaId` e `usuarioId` devem ser UUIDs válidos,
caso contrário retornam 400. A listagem aceita somente `pagina` (1 a 100000,
padrão 1) e `limite` (1 a 100, padrão 20), ambos inteiros decimais positivos.
Parâmetros desconhecidos ou inválidos retornam 400. Empresa inexistente retorna
404; página além do resultado retorna `itens: []` e preserva `total`.

```json
{
  "itens": [
    {
      "id": "uuid",
      "nome": "Administrador Exemplo",
      "email": "admin@empresa.com.br",
      "empresaId": "uuid",
      "estado": "PENDENTE_ATIVACAO",
      "habilitada": false,
      "createdAt": "2026-10-14T12:00:00.000Z",
      "updatedAt": "2026-10-14T12:00:00.000Z"
    }
  ],
  "total": 1,
  "pagina": 1,
  "limite": 20
}
```

A consulta individual retorna um item com essa mesma projeção; retorna 404
se o usuário não existir, pertencer a outra empresa ou não tiver perfil
`ADMINISTRADOR`. A listagem filtra `empresa_id` e perfil no banco antes da
contagem e da paginação. Ordena por `created_at DESC, id DESC`, inclusive
em empate de horário. A contagem e a página usam o mesmo snapshot SQL.
Estados permitidos pelo modelo, inclusive `PENDENTE_ATIVACAO`, são visíveis;
o estado não comprova convite enviado. As respostas não incluem credenciais,
hashes, sessões, convites, filiais ou dados operacionais. As funções de leitura
revalidam o contexto global dentro da transação e expõem somente campos fixos;
não há novo grant de SELECT direto sobre `usuarios`. Erros usam o envelope
padronizado `{ statusCode, code, message, requestId }`.

O cadastro público de empresa exige `administrador`; ausência, nulo ou cadastro
inválido são rejeitados antes de abrir a transação. Administrador, Empresa,
primeira Filial e auditoria são confirmados ou revertidos juntos. Isso amplia o
contrato de criação da Issue #34: seus consumidores devem enviar nome e e-mail
do primeiro administrador. A resposta oferece o ID necessário para
solicitar o convite em uma segunda operação explícita. O formulário de cadastro
da Empresa oferece a opção **Solicitar envio do convite após cadastrar**: somente
quando selecionada e confirmada, o frontend solicita o convite após o cadastro.
Falha nessa solicitação informa cadastro concluído e oferece consulta ao convite,
sem repetir a criação. Cadastro por si só não envia e-mail nem habilita login.
Nenhum campo de senha, perfil, estado, ator ou vínculo
arbitrário é aceito nos cadastros de administrador. Nome é aparado e limitado
a 200 caracteres; e-mail é aparado, limitado a 254 e preserva a caixa, seguindo
a convenção das identidades existentes e sua restrição global de unicidade.

A ativação é pública, exige `Origin` confiável e limita tentativas antes de
validar o corpo/calcular scrypt. Usa o IP observado pelo Fastify, sem confiar
em `X-Forwarded-For` arbitrário; o banco armazena somente seu SHA-256 em uma
janela de um minuto. Um proxy futuro deve definir tratamento confiável de IP
antes de produção. Senha não é aparada e utiliza o mesmo scrypt do login.
Token inválido, expirado, consumido, conta indisponível ou Empresa bloqueada
retornam erro de validação sem identificar contas; limite excedido retorna 429.

A consulta prévia segue as mesmas condições de disponibilidade da ativação,
incluindo expiração, consumo e situação da conta/Empresa. Ela não modifica o
convite nem define credencial. Possui limite independente de cinco consultas por
minuto por IP, reutilizando o limitador persistido com chave de operação e IP
somente em hash, sem descontar tentativas de ativação. Respostas não são cacheadas
e não expõem dados cadastrais. A página exibe os campos apenas após `VALIDO`;
falha de consulta mantém os campos ocultos e oferece nova tentativa. A ativação
revalida tudo atomicamente, pois o convite pode expirar ou ser consumido após a consulta.

## Persistência, estados e recuperação

Atualização solicitada pelo responsável em 25/10/2026 (#61): toda solicitação
confirmada aciona o envio automaticamente na API, sem comando no terminal.
O processador também inicia com a API e verifica pendências a cada cinco segundos,
em lotes de até 100, respeitando leases e prazos já mantidos pelo banco.
Não sobrepõe lotes na mesma instância; coordenação entre instâncias continua no banco.
202 `SOLICITADO` permanece distinto de aceite SMTP. O processador consulta a
configuração global antes de cada mensagem; ver [Configuração SMTP](../email/CONFIGURACAO-SMTP.md).

`convites_administrador` combina convite e intenção durável de envio, uma por
administrador. Estados: `SOLICITADO` → `PROCESSANDO` → `ENVIADO` → `CONSUMIDO`.
Falha SMTP retorna a `SOLICITADO` com nova tentativa após um minuto. Uma
interrupção deixa `PROCESSANDO`; o lease expira após cinco minutos e permite
recuperação. Expiração do token é calculada por `expira_em`, verificada no banco
no momento da ativação. Um convite enviado e expirado admite nova solicitação;
repetições pendentes ou ainda válidas são idempotentes, sem novo evento ou envio.
Contas ativadas não admitem novos convites neste fluxo.

O processador gera 32 bytes aleatórios e persiste somente SHA-256 do token.
Cada tentativa de entrega substitui o hash e começa a validade de 24 horas,
invalidando o link anterior. Nem o token nem o corpo do e-mail vão para a intenção,
auditoria, resposta HTTP ou logs. O link usa fragmento `#token=...`, evitando
exposição do segredo nos logs HTTP da página; ela lê o fragmento
e enviar o token no corpo de `POST /auth/ativacao`.

SMTP e PostgreSQL não oferecem confirmação distribuída atômica. Se o servidor
aceitar a mensagem e a confirmação no banco falhar, o envio permanece recuperável
e pode gerar outra mensagem com um novo link. Falhas de rede também podem ter
resultado incerto. O último token permanece consumível até expirar ou ser
substituído, inclusive enquanto o processador confirma o aceite. Se o usuário
ativar nesse intervalo, a confirmação não sobrescreve `CONSUMIDO`. Uma tentativa
antiga não confirma a entrega após outro processador assumir o lease.

O aceite SMTP confirma aceitação pelo servidor, não entrega final na caixa do
destinatário. Nenhuma exceção SMTP, mensagem do provedor, endereço, token ou hash
é serializado nos logs. TLS é obrigatório fora da caixa em loopback e sempre em
produção; certificados são validados. Nodemailer e seus tipos são as únicas
dependências adicionadas, necessárias para implementar SMTP sem reinventar o
protocolo. Ver [documentação SMTP](https://nodemailer.com/smtp).

Todas as transições persistidas possuem auditoria na mesma transação, com
projeções fixas sem segredos. Consumo e credencial são serializados por usuário
e convite; falha de auditoria reverte ambos. O envio ocorre fora da transação.
As novas tabelas possuem RLS forçado e não concedem leitura/DML direto ao runtime.
Funções `SECURITY DEFINER` possuem comandos fixos, `search_path` restrito e
`EXECUTE` revogado de `PUBLIC`, seguindo a fundação existente; criação e
solicitação revalidam Super Admin no banco. Não há nova conexão privilegiada na
API ou no processador. Ver [segurança de funções PostgreSQL 18](https://www.postgresql.org/docs/18/sql-createfunction.html).

## Execução pelo desenvolvedor

1. Em `backend/`, instalar as dependências versionadas com `npm ci`, gerar o
   cliente com `npm run prisma:generate` e aplicar/conferir migrations com
   `npm run prisma:migrate:deploy` e `npm run prisma:migrate:status`.
2. Na raiz, iniciar a caixa local: `docker compose --profile email up -d mailpit`.
   A interface fica em `http://127.0.0.1:8025`; SMTP em `127.0.0.1:1025`.
   Ela captura e-mails localmente e não comprova entrega externa.
3. Configurar no `.env` único da raiz os campos de `.env.example`: `SMTP_HOST`,
   `SMTP_PORT`, `SMTP_SECURE`, `SMTP_FROM` e, quando exigidos pelo serviço,
   `SMTP_USER`/`SMTP_PASSWORD`. Não versionar credenciais reais. Configurar
   `CONVITE_ACTIVATION_URL` com a URL da página `/ativar`; não há URL padrão
   no processador. Desenvolvimento aceita HTTP somente em loopback;
   produção exige HTTPS. Não incluir query, fragmento ou credenciais nessa URL.
4. Configurar `AUTH_TRUSTED_ORIGINS` e a chave `SMTP_ENCRYPTION_KEY`, iniciar a API
   e revisar/salvar a configuração em **E-mail**. Criar a Empresa com seu primeiro
   administrador, marcando a opção de solicitar convite, ou solicitar pelo ID retornado.
5. A API processa o envio automaticamente e retoma falhas após os prazos definidos.
   `npm run convites:enviar` permanece apenas como diagnóstico opcional, com a mesma
   fonte de configuração, sem argumentos secretos. Não é uma etapa do fluxo normal.
6. Iniciar o frontend e abrir o link completo do e-mail. Definir e confirmar uma
   senha de 8–36 caracteres com letras e números na página `/ativar`; depois entrar em `/login`.
   `KORUS_PUBLIC_BACKEND_URL` define a origem pública da API para a chamada direta
   do navegador, preservando seu IP para o limitador. O backend deve permitir a
   origem do frontend em `AUTH_TRUSTED_ORIGINS`. Produção exige HTTPS. Token e
   senha são enviados somente no corpo do POST; não registrar esses dados.

## Verificação

Em `backend/`: `npm test`, `npm run test:e2e`, `npm run typecheck`,
`npm run lint`, `npm run build`, `npm run prisma:validate` e
`npm run test:persistence:isolated`. Na raiz: `git diff --check`.
O teste SMTP TCP usa um servidor de protocolo local controlado, sem alegar
integração com provedor externo. Os testes de persistência exercitam PostgreSQL
descartável com runtime real e simulação do gateway de e-mail para controlar
falhas. A infraestrutura externa SMTP e a página de ativação exigem configuração
e validação posteriores no ambiente escolhido.
