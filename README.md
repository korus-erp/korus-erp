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

Desenvolver uma plataforma de gestão de produtos para lojas de acessórios de celulares.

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
└── README.md
```

### Descrição

- **README.md:** apresentação e guia unificado de onboarding do projeto.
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
| **Sprint Atual** | Sprint 1           |
| **Versão**       | MVP 1.0            |
| **Situação**     | Em desenvolvimento |

### Fundação técnica da Sprint 01

A fundação backend foi implementada e validada com NestJS 12/Fastify, PostgreSQL 18, Prisma, migrations versionadas, RLS multi-tenant, empresas e filiais atômicas, autenticação, sessões opacas, autorização e auditoria transacional.

A validação da fundação não encerra o MVP nem significa integração completa entre frontend e backend. Produtos, estoque, vendas, caixa, ordens de serviço e outros módulos funcionais continuam em desenvolvimento. (*Aviso: O frontend ainda pode utilizar dados mockados em algumas telas nesta fase do desenvolvimento.*)

---

## Pré-requisitos

Para executar o ambiente local do Korus, instale as ferramentas abaixo:

- **Git**
- **Node.js** e **npm**
  > A validação atual da Sprint 01 foi executada com Node.js 24.15.0 e npm 11.12.1. O repositório ainda não define uma versão mínima de Node.js por `engines`, `.nvmrc` ou equivalente.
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

Projeto desenvolvido no **LTD — Laboratório de Transformação Digital** para fins acadêmicos de Engenharia de Software.
