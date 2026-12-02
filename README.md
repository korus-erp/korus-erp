# Korus

**Korus**: um sistema completo para gerenciamento de lojas de celulares.

---

## Equipe

| Campo           | Valor          |
| --------------- | -------------- |
| **Equipe**      | LTD.2026.2-031 |
| **Repositório** | LTD.2026.2-031 |
| **Turma**       | Quarta-feira   |

### Integrantes

| Nome | Função |
| ---- | ------ |
| Arthur Felipe Rodrigues     | Dev    |
| Davi Samuel Fontanini     | Dev    |
| Giovanni Albino Marinho     | Dev    |
| Matheus Pereira da Silva     | Dev    |
| Moretto                      | Backend e arquitetura |
| Pedro Hayashida de Azevedo     | Dev    |

---

## Cliente

| Campo                           | Valor |
| ------------------------------- | ----- |
| **Cliente (Nome/Razão Social)** | Rodrigo Hayashida da Silva      |
| **CPF/CNPJ**                    |       |
| **Contato**                     | (19) 992540-6006      |
| **E-mail**                      |       |

---

## Objetivo

Desenvolver uma plataforma multi-tenant de gestão de lojas de celulares, acessórios e assistência técnica, conforme os Documentos 01–03. O MVP abrange os domínios aprovados no Documento 02; a implementação ocorre por issues, com pendências normativas explícitas.

## Tecnologias

* **Linguagem:** Typescript
* **Framework:** NestJS 12 com Fastify no backend | Next.js 16 e React 19 no frontend
* **Banco de Dados:** PostgreSQL 18 com Prisma e migrations versionadas
* **Infraestrutura:** Docker Compose, PostgreSQL RLS e sessões opacas persistidas
* **Gerenciador de Dependências:** npm
* **Ferramenta(s) de IA:** Codex

---

## Estrutura do Projeto

> *Esta estrutura é padrão do LTD e não deve ser alterada.*

```text
.
├── .github/
│   ├── AIP.md
│   ├── ISSUE_TEMPLATE/
│   └── pull_request_template.md
├── docs/
│   ├── requisitos/
│   ├── arquitetura/
│   └── SDD.md
├── backend/
├── frontend/
├── .gitignore
├── LICENSE.md
└── README.md
```

### Descrição

- **README.md:** apresentação e guia unificado de onboarding do projeto.
- **[LICENSE.md](LICENSE.md):** licença proprietária do Korus, com versões em português e inglês.
- **docs/requisitos/:** visão, escopo e catálogo normativo de requisitos.
- **docs/arquitetura/:** arquitetura técnica aprovada.
- **docs/SDD.md:** modelo de contexto SDD; não substitui os documentos normativos acima.
- **.github/:** não altere nenhum arquivo desta pasta, sob o risco de perder a nota da Sprint.
- **.github/AIP.md:** protocolo de desenvolvimento com IA.
- **backend/:** API NestJS/Fastify, Prisma, migrations e testes de persistência.
- **frontend/:** aplicação Next.js/React.

---

## Status do Projeto

| Item             | Valor              |
| ---------------- | ------------------ |
| **Sprint Atual** | Sprint 04 unificada planejada para 05–18/11/2026; conferir planejamento vigente |
| **Versão**       | MVP 1.0            |
| **Situação**     | Em desenvolvimento |

### Estado observado em 05/11/2026

A fundação backend foi implementada e validada com NestJS 12/Fastify, PostgreSQL 18, Prisma, migrations versionadas, RLS multi-tenant, empresas e filiais atômicas, autenticação, sessões opacas, autorização e auditoria transacional.

A árvore contém APIs, migrações e testes para Super Admin, autenticação, categorias, produtos, unidades físicas, locais e estoque; há rotas frontend correspondentes. Esses artefatos, isoladamente, não comprovam funcionamento validado. Vendas, reservas, caixa, ordens de serviço e assinaturas não possuem módulo de negócio identificado. S04-01 é minuta aprovada por Matheus em 04/11/2026; OS-D01–OS-D10, revisão técnica e aprovação normativa coletiva seguem pendentes. `deploy/production/` contém pacote candidato ainda não aplicado nem validado, conforme seu README.

---

## Pré-requisitos

Para executar o ambiente local do Korus, instale as ferramentas abaixo:

- **Git**
- **Node.js** e **npm**
  > A validação histórica da Sprint 01 foi executada com Node.js 24.15.0 e npm 11.12.1. O repositório ainda não define uma versão mínima de Node.js por `engines`, `.nvmrc` ou equivalente.
- **Docker** e **Docker Compose**

Valide as instalações executando:
```bash
git --version
node --version
npm --version
docker --version
docker compose version
```

### Docker no Windows
Recomendamos o [Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/) (com integração WSL 2 ativada). Após instalar, inicie o Docker Desktop e aguarde o "Docker Engine" ficar disponível antes de rodar os comandos do Compose.

### Docker no Linux
Instale o [Docker Engine](https://docs.docker.com/engine/install/) segundo o manual da sua distribuição Linux específica, garantindo que o serviço daemon esteja rodando.

---

## Executando localmente

A configuração deve seguir a ordem abaixo para evitar falhas de dependência.

### 1. Clonar o repositório
Abra o terminal de sua preferência e efetue o clone a partir da URL do projeto:
```bash
git clone https://github.com/STATURETECH/LTD.2026.2.031.git
cd LTD.2026.2.031
```
*(Caso já possua o código, inicie na raiz do repositório).*

### 2. Configurar o `.env`
O Korus **não** usa variáveis separadas por pasta. Todo o ambiente (Postgres, Prisma, Backend) consome **um único arquivo `.env` na raiz** do projeto.

**No Windows PowerShell:**
```powershell
Copy-Item .env.example .env
```
**No Linux:**
```bash
cp .env.example .env
```

Após copiar, edite o `.env` local recém-criado substituindo os placeholders (ex: `CHANGE_ME_ADMIN`, `CHANGE_ME_MIGRATOR`) pelas suas senhas de desenvolvimento.

Para evitar conflito de portas com o frontend (que utilizará a porta 3000), altere a configuração `PORT` no arquivo `.env` para `3333`:

```env
PORT=3333
```

**Nunca versione o arquivo `.env` com senhas reais**.

### 3. Instalar dependências do backend
Na raiz do projeto, acesse a pasta `backend` e instale as bibliotecas baseadas no lockfile com `npm ci`.

```bash
cd backend
npm ci
```

### 4. Iniciar PostgreSQL
Volte para a raiz do projeto (ou abra outro terminal na raiz) e suba o contêiner do banco usando o Compose:

```bash
docker compose config --quiet
docker compose up -d postgres
```
Para garantir que o banco está pronto (escutando na porta com as roles aplicadas), aguarde e valide o estado de healthcheck:
```bash
docker compose ps postgres
```
O status exibido deve ser: **`postgres`** e **`(healthy)`**.

### 5. Preparar Prisma e migrations
Com o PostgreSQL rodando e dependências instaladas, dentro da pasta `backend/`, prepare o Prisma.

> **Importante:** Quem está apenas configurando o projeto para desenvolvimento **não** deve rodar comandos de criação de migrations (como `migrate dev`). Use somente os comandos abaixo:

```bash
npm run prisma:generate
npm run prisma:migrate:deploy
npm run prisma:migrate:status
```
- `generate`: Cria a tipagem TypeScript local do Prisma Client.
- `migrate:deploy`: Aplica o histórico versionado de SQL e RLS do repositório no banco de dados já existente.
- `migrate:status`: Analisa o banco para garantir que todas as migrations pendentes foram aplicadas com sucesso e o esquema está atualizado.

### 6. Provisionar o primeiro Super Admin (operação manual)

Depois que o PostgreSQL estiver saudável e as migrations versionadas tiverem
sido aplicadas, o primeiro Super Admin pode ser provisionado uma única vez por
ambiente. O comando não é executado automaticamente por Docker Compose,
migrations, instalação, `npm start` ou inicialização HTTP.

O `.env` deve permanecer somente na raiz do repositório. Para esta operação,
confirme que `MIGRATION_DATABASE_URL` aponta para o banco correto usando a role
administrativa `korus_migrator`, e que ela é diferente de `DATABASE_URL`, usada
pela API com `korus_runtime`. Não copie URLs, senhas ou outros valores reais
para este README, para o frontend ou para o histórico do shell.

Com as migrations já aplicadas e conferidas no passo anterior, execute em um
terminal privado, a partir de `backend/`:

```bash
npm run bootstrap:super-admin
```

O comando não aceita credenciais em argumentos, URL, redirecionamento ou
arquivo. Ele solicita interativamente o nome e o e-mail, exige a confirmação
literal `PROVISIONAR` e lê a senha e sua confirmação sem eco no terminal.

O bootstrap usa o mesmo scrypt do login e grava identidade global
`SUPER_ADMIN`, credencial e auditoria na mesma transação. Um lock transacional
serializa execuções concorrentes. Se já existir qualquer Super Admin, o comando
é idempotente: não cria outra identidade e não redefine a senha. Conflitos de
e-mail, configuração incorreta, falta de privilégio, falha de conexão ou erro
de auditoria interrompem a operação sem manter alterações parciais; nenhuma
sessão é criada.

Para confirmar a criação, use somente uma consulta administrativa de leitura
que conte identidades `SUPER_ADMIN` ativas e habilitadas, globais e com
credencial associada. Não selecione senha, hash, e-mail, token ou sessão. Se já
existir um Super Admin, não tente corrigir a conta executando o bootstrap outra
vez; use um procedimento corretivo separado, autorizado e auditado.

Não use `prisma migrate reset` neste ambiente. Também não use
`docker compose down -v`, pois essa opção remove o volume do PostgreSQL e seus
dados. O bootstrap é uma operação inicial controlada e não substitui os fluxos
futuros de convite, ativação, criação cotidiana de administradores ou
recuperação de senha.

### 7. Iniciar backend
Ainda dentro de `backend/`, inicie a API de desenvolvimento:

```bash
npm run start:dev
```
A API NestJS ficará disponível na porta `3333` (conforme configurado no `PORT` do `.env`).

### 8. Validar backend
Verifique as respostas abertas HTTP.
A partir de um navegador ou de outro terminal, usando `curl`:

**No Windows PowerShell:**
```powershell
curl.exe -i http://127.0.0.1:3333/
curl.exe -i http://127.0.0.1:3333/health
```

**No Linux:**
```bash
curl -i http://127.0.0.1:3333/
curl -i http://127.0.0.1:3333/health
```

A rota `/` retornará texto base ("Hello World!"). A rota `/health` comprova que o serviço HTTP está online com um `{"status":"ok"}` em JSON (status 200 OK). *(Nota: A rota `/health` comprova disponibilidade HTTP, mas sozinha não garante integridade ou queries RLS com o banco).*

### 9. Instalar dependências do frontend
Acesse a pasta `frontend` em outro terminal limpo (a partir da raiz) para preparar o React:

```bash
cd frontend
npm ci
```

### 10. Iniciar frontend
Dentro da pasta `frontend/`, inicie o ambiente de desenvolvimento Next.js:

```bash
npm run dev
```

### 11. Validar frontend

O Next.js iniciará na porta 3000.

Acesse no navegador:

```text
http://localhost:3000
```

Com uma conta autorizada e já provisionada, a tela de autenticação fica
disponível em:

```text
http://localhost:3000/login
```

Como o backend foi configurado para a porta 3333 no passo 2, não haverá disputa de porta e ambas as aplicações funcionarão simultaneamente no ambiente local.

---

## Configurar SMTP e enviar convites de administradores

O envio de convites exige o PostgreSQL preparado, as dependências do backend
instaladas e as migrations aplicadas conforme os passos anteriores. A API usa
`DATABASE_URL` com a role `korus_runtime`; o processador de e-mails usa essa
mesma configuração. Não use a conexão de migração para enviar convites.

### 1. Preparar a caixa local de desenvolvimento

Na raiz do repositório, com o Docker iniciado, execute:

```bash
docker compose --profile email up -d mailpit
docker compose --profile email ps mailpit
```

O Mailpit recebe as mensagens do Korus e permite consultá-las em
[http://127.0.0.1:8025](http://127.0.0.1:8025). O servidor SMTP fica em
`127.0.0.1:1025`. Essa caixa captura as mensagens localmente; não entrega
e-mails em contas externas, como Gmail ou Outlook.

### 2. Configurar o `.env` da raiz

Adicione ou ajuste os campos abaixo no `.env` existente, sem sobrescrever as
configurações do banco. Este exemplo considera o backend executado na máquina
do desenvolvedor e o frontend na porta 3000:

```env
SMTP_HOST=127.0.0.1
SMTP_PORT=1025
SMTP_SECURE=false
SMTP_USER=
SMTP_PASSWORD=
SMTP_FROM=convites@korus.local
CONVITE_ACTIVATION_URL=http://localhost:3000/ativar
AUTH_TRUSTED_ORIGINS=http://localhost:3000
```

No Mailpit local, deixe usuário e senha vazios. `SMTP_FROM` deve conter somente
um endereço de e-mail válido, sem nome de exibição. Se o frontend usar outra
origem, ajuste `AUTH_TRUSTED_ORIGINS`; múltiplas origens completas são separadas
por vírgula. Reinicie o backend depois de alterar suas origens de autenticação.
O processador de e-mails lê a configuração SMTP a cada execução.

A página `/ativar` permite definir e confirmar a senha pelo link recebido.
Configure `CONVITE_ACTIVATION_URL` com seu endereço real. Para desenvolvimento,
inicie o frontend na porta 3000 e o backend na porta 3333.

Configure também `KORUS_PUBLIC_BACKEND_URL=http://127.0.0.1:3333` na raiz. Essa
origem da API é acessada diretamente pelo navegador para preservar o IP observado
pelo limite de ativação; em produção, é obrigatória, deve ser acessível ao usuário
e usar HTTPS. `KORUS_BACKEND_URL` continua sendo a origem usada pelas requisições
do servidor Next.js, como o login. A origem do frontend deve constar em
`AUTH_TRUSTED_ORIGINS` no backend. Reinicie o frontend após alterar sua configuração.

Essa variável é obrigatória: vazia ou inválida, impede o processador de enviar
convites. Informe a URL da página sem query, fragmento ou credenciais. O Korus
acrescenta `#token=...` ao link de cada convite. HTTP é aceito somente em
endereços locais de desenvolvimento; produção exige HTTPS.

### 3. Solicitar e processar o convite

Pelo painel, em **Nova empresa**, cadastre o primeiro administrador e marque
**Solicitar envio do convite após cadastrar**. A revisão confirma o destinatário.
Ao concluir, a aplicação solicita e processa o convite automaticamente. Sem marcar
a opção, o cadastro não solicita convite. Se a solicitação falhar após cadastrar,
a tela informa o cadastro concluído e permite consultar o convite sem repetir a criação.

Em **E-mail** (`/admin/email`), qualquer Super Admin autorizado pode alterar
os seis parâmetros SMTP em execução. Provisione antes `SMTP_ENCRYPTION_KEY`
no ambiente privado do backend (32 bytes aleatórios, em 64 caracteres hexadecimais).
Os seis valores são persistidos criptografados; a senha não é exibida. Antes da
primeira gravação, vale o ambiente atual; depois, o banco tem precedência.
Guarde backup seguro da chave separado do banco. Consulte
[Configuração SMTP](backend/src/email/CONFIGURACAO-SMTP.md) para migração e rotação.

Com a API iniciada e uma sessão válida de Super Admin, use um cliente HTTP,
como Postman ou Insomnia, para executar as operações abaixo. Nas requisições,
envie o cabeçalho `Origin` com uma origem presente em `AUTH_TRUSTED_ORIGINS`.
O cliente deve preservar o cookie `korus_session` recebido no login.

1. Autentique o Super Admin em `POST /auth/login` com `{ email, senha }`.
2. Cadastre a empresa em `POST /super-admin/empresas`, incluindo o campo
   obrigatório `administrador: { nome, email }`, além dos dados da Empresa e
   primeira Filial. Guarde o `administrador.id` retornado. Para uma empresa já
   existente, crie um administrador adicional em
   `POST /super-admin/empresas/:empresaId/administradores` com `{ nome, email }`
   e guarde o `id` retornado.
3. Solicite o convite em `POST /super-admin/administradores/:usuarioId/convite`,
   substituindo `:usuarioId` pelo ID do administrador. A resposta 202 com
   `estado: "SOLICITADO"` confirma a intenção de envio, não o envio do e-mail.
4. A API aciona o envio assim que a solicitação for confirmada. Não é necessário
   executar comando no terminal. O processador inicia com a API e retoma pendências
   automaticamente, respeitando as reservas e os prazos de nova tentativa no banco.

Consulte a mensagem na interface do Mailpit. O estado `ENVIADO` só é registrado depois do aceite SMTP;
esse aceite não comprova entrega final na caixa de um destinatário externo.

Para o contrato completo de cadastro, consulte
[APIs administrativas de empresas](backend/src/empresas/API-ADMINISTRATIVA.md).

### 4. Ativar a conta e fazer login

Abra o link completo do convite no navegador. A página consulta a validade do
convite antes de exibir os campos; convites expirados ou utilizados exibem a
mensagem de indisponibilidade sem permitir preenchimento de senha. Para um
convite válido, defina uma senha de 8 a 36 caracteres com pelo menos uma letra
e um número, e confirme a senha. Caracteres especiais são permitidos. Clique
em **Ativar conta**. Após a confirmação,
clique em **Ir para o login** e entre com o e-mail que recebeu o convite e a
senha definida. O administrador será direcionado para `/app/dashboard`.

O link local funciona no computador que está executando o frontend. Abrir
somente `/ativar` sem o fragmento do convite exibe uma orientação para usar o
link completo. A página trata convite inválido, expirado ou utilizado, limite
de tentativas e indisponibilidade da API sem confirmar uma operação que falhou.

Para validar diretamente a API, também é possível usar o contrato abaixo.

Na mensagem capturada pelo Mailpit, copie somente o valor após `#token=` no
link. Em um cliente HTTP privado, envie `POST /auth/ativacao` para o backend
com o cabeçalho `Origin` permitido e um corpo JSON no formato:

```json
{
  "token": "<TOKEN_RECEBIDO_NO_CONVITE>",
  "senha": "<SENHA_ESCOLHIDA_PELO_CONVIDADO>"
}
```

Os valores acima são placeholders; substitua-os pelos dados do teste. A senha
deve ter de 8 a 36 caracteres, incluindo letras e números. Não coloque senha ou token em URL, comandos
salvos no histórico, arquivos versionados ou logs, nem compartilhe uma coleção
HTTP que contenha esses segredos.

Uma resposta 200 com `estado: "ATIVA"` confirma a ativação. Ela não cria sessão:
em seguida, autentique o administrador em `POST /auth/login` usando seu e-mail
e a senha escolhida. Antes da ativação, a conta não pode autenticar.

O convite vale por 24 horas a partir da tentativa de envio e tem uso único.
Token expirado ou consumido é recusado. A ativação permite até cinco tentativas
por minuto por IP; ao receber 429, aguarde a liberação da janela.

### Usar um servidor SMTP externo

Preencha os parâmetros em **E-mail** no Super Admin com os valores fornecidos
pelo responsável pelo serviço SMTP. O `.env` serve como fonte inicial até a primeira
gravação no painel. Mantenha a URL de ativação no ambiente privado do backend:

| Variável | Como preencher |
| --- | --- |
| `SMTP_HOST` | Host do servidor SMTP, sem prefixo `smtp://` e sem caminho. |
| `SMTP_PORT` | Porta informada pelo serviço; use 587 com STARTTLS ou 465 com TLS direto quando essas forem as opções fornecidas. |
| `SMTP_SECURE` | `false` para STARTTLS, normalmente na porta 587; `true` para TLS direto, normalmente na porta 465. |
| `SMTP_USER` e `SMTP_PASSWORD` | Credenciais SMTP, ambas preenchidas quando o servidor exigir autenticação. |
| `SMTP_FROM` | Endereço de remetente autorizado pelo serviço. |
| `CONVITE_ACTIVATION_URL` | URL real da página de ativação; HTTPS em produção. |

`SMTP_SECURE=false` em um servidor externo não desativa a proteção: o Korus
exige STARTTLS. Em produção, TLS é obrigatório inclusive para um servidor
local. Certificados precisam ser válidos. As credenciais reais devem permanecer
no ambiente privado, nunca no README ou em arquivos versionados.

### Se o convite não chegar ou o processamento falhar

| Situação | O que verificar ou fazer |
| --- | --- |
| Nenhuma mensagem no Mailpit | Confirme que ele está iniciado, que a configuração ativa aponta para `127.0.0.1:1025`, que o convite foi solicitado e que a API está em execução. |
| Erro de configuração | Confira a URL de ativação, host, porta, remetente, `SMTP_SECURE` e o preenchimento conjunto de usuário/senha. Confira também o banco e as migrations. |
| Falha de conexão ou aceite SMTP | Confira acesso ao servidor, porta, credenciais, remetente permitido e TLS. Corrija no painel e aguarde a retomada automática. |
| Envio pendente após falha SMTP | Aguarde pelo menos um minuto antes da nova tentativa. A intenção permanece no banco. |
| Processador interrompido durante o envio | Reinicie a API e aguarde até cinco minutos para a reserva expirar; a recuperação é automática. |
| Convite já enviado e expirado | Solicite o convite novamente como Super Admin; a aplicação aciona o envio. |
| Configuração salva não pode ser lida | Confira a chave de criptografia correspondente. Não há fallback silencioso para o `.env` após salvar no banco. |

Novas tentativas de entrega geram outro token e invalidam o link anterior.
Se houve aceite SMTP seguido de falha na confirmação no banco, pode chegar
outra mensagem na recuperação; use o convite mais recente. Para mais detalhes
sobre estados, segurança e recuperação, consulte
[Convites e ativação](backend/src/administradores/CONVITES.md).

---

## Como parar o ambiente

### Backend / Frontend
Para parar as instâncias do servidor Node.js, clique na janela do respectivo terminal e use: `Ctrl+C`.

### PostgreSQL
Na raiz do projeto, você pode pausar os serviços Docker:
```bash
docker compose stop
```
Isso retém os dados salvos. Para reiniciá-los, use `docker compose start`.

Se precisar **destruir inteiramente** o contêiner e a rede, parando os serviços:
```bash
docker compose down
```

> ⚠️ **Comando Destrutivo:**
> Ao executar `docker compose down -v`, você apagará os volumes montados, o que ocasiona a **perda permanente de todos os dados locais inseridos no PostgreSQL**. Não utilize o parâmetro `-v` na sua rotina normal.

---

## Troubleshooting

### Docker não iniciado
Se houver falha de "Cannot connect to Docker daemon", valide se ele está ligado com:
```bash
docker info
```
ou `docker compose ps`.
**Solução:** No Windows, abra o Docker Desktop. No Linux, inicie o serviço/daemon do Docker antes de executar os comandos.

### PostgreSQL não fica `healthy`
Verifique o que está impedindo o início consultando os logs do contêiner:
```bash
docker compose ps postgres
docker compose logs postgres
```

### Porta 5432 ocupada
Se o Compose reclamar da porta `5432`, possivelmente existe outra instância instalada nativamente de PostgreSQL ou outro contêiner utilizando esta porta. Localize o serviço e o interrompa em sua máquina; não force remoções às cegas.

### `.env` ausente
Se o backend fechar abruptamente indicando ausência de `DATABASE_URL` ou Prisma acusar falta de credenciais, confirme se você não ignorou o Passo 2. Copie do `.env.example` para `.env` estritamente na RAIZ, e não dentro da pasta `backend/`.

### Variável obrigatória ausente
Para auditar erros de sintaxe no Docker Compose baseados no seu `.env`, digite na raiz:
```bash
docker compose config
```
Ele informará caso haja propriedades faltantes.

### Migrations pendentes
Se o log do banco no backend indicar que as migrations estão defasadas, rode novamente na pasta `backend/`:
```bash
npm run prisma:migrate:deploy
npm run prisma:migrate:status
```

### PowerShell bloqueando scripts `npm`
No Windows, se um erro acusar que scripts `.ps1` falharam devido à política de segurança (Execution Policy), não mude políticas globais do computador apenas para rodar o projeto. Em vez disso, use o executável `.cmd` diretamente:
```powershell
npm.cmd ci
npm.cmd run prisma:generate
npm.cmd run prisma:migrate:deploy
npm.cmd run start:dev
```

---

## Testes e comandos úteis

No backend (`cd backend`), há diversas rotinas de linting e suítes separadas, executáveis via NPM:

- `npm test`: Executa os testes unitários integrados com mocks.
- `npm run typecheck`: Avalia estaticamente a tipagem usando TypeScript.
- `npm run lint`: Inspeciona o código com as regras de qualidade do oxlint.
- `npm run build`: Realiza o build de produção.
- `npm run convites:enviar`: Diagnóstico opcional de convites pendentes, usando a mesma fonte SMTP da API. O fluxo normal é automático.
- `npm run prisma:validate`: Valida a configuração atual do arquivo de Schema do Prisma.
- `npm run test:e2e`: Executa testes de rota end-to-end simulando as requisições API.
- `npm run test:persistence:isolated`: Prova em banco limpo — usa o Compose para gerar um banco de dados temporário, executa as rotinas reais de migração transacional RLS e o descarta ao final (útil como validação avançada para desenvolvedores).

> **Para orientações específicas de contribuição em código e infraestrutura**, sempre leia `backend/AGENTS.md` e `frontend/AGENTS.md`.

---

## Links do Projeto

| Recurso        | Link |
| -------------- | ---- |
| GitHub Project |      |
| Swagger        |      |
| Deploy         |      |

---

## Licença

O **Korus é um software proprietário**, regido pela [Licença de Software Proprietário do Korus — versão 1.0](LICENSE.md). Copyright (c) 2026 Matheus Silva, Pedro Hayashida e Nicolas Moretto. Todos os direitos reservados.

A licença abrange os materiais próprios do projeto, incluindo código-fonte, documentação, elementos visuais originais, testes, scripts e implementações de banco de dados. Cópia, modificação, redistribuição, criação de obras derivadas e exploração comercial dependem de autorização expressa e escrita dos titulares, ressalvadas as hipóteses previstas na licença e na legislação aplicável.

O projeto foi desenvolvido no **LTD — Laboratório de Transformação Digital**, vinculado à equipe **LTD.2026.2-031**, para fins acadêmicos, educacionais e avaliativos. A apresentação acadêmica e o acesso ao repositório, por si sós, não transferem a propriedade intelectual nem concedem direitos adicionais de uso ou alteração.

Bibliotecas, frameworks e demais componentes de terceiros permanecem sujeitos às respectivas licenças. Consulte o [texto integral da licença](LICENSE.md) para as condições aplicáveis; em caso de divergência entre as versões linguísticas, prevalece a versão em português.
