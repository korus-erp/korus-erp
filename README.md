# Nome do Sistema

**Korus:**: um sistema completo para gerenciamento de lojas de celulares.

---

## Equipe


| Campo           | Valor          |
| --------------- | -------------- |
| **Equipe**      | LTD.2026.2-031 |
| **Repositório** | LTD.2026.2-031 |
| **Turma**       | Quarta-feira   |


### Integrantes

> **🔴 INSTRUÇÃO:** Preencha com os nomes completos de todos os membros da equipe.

| Nome | Função |
| ---- | ------ |
| Arthur Felipe Rodrigues     | Dev    |
| Davi Samuel Fontanini     | Dev    |
| Giovanni Albino Marinho     | Dev    |
| Matheus Pereira da Silva     | Dev    |
| Pedro Hayashida de Azevedo     | Dev    |

---

## Cliente

> **🔴 INSTRUÇÃO:** Identifique o cliente ou empresa para quem o sistema será desenvolvido.

| Campo                           | Valor |
| ------------------------------- | ----- |
| **Cliente (Nome/Razão Social)** | Rodrigo Hayashida da SIlva      |
| **CPF/CNPJ**                    |       |
| **Contato**                     | (19) 992540-6006      |
| **E-mail**                      |       |

---

## Objetivo

Desenvolver uma plataforma de gestão de produtos para lojas de acessórios de celulares.

## Tecnologias

> **🔴 INSTRUÇÃO:** Liste apenas as tecnologias realmente utilizadas no projeto.
>
> **Exemplo:** Java 21, Spring Boot, MySQL, Gradle, ChatGPT.

* **Linguagem:** Typescript
* **Framework:** NestJS 12 com Fastify no backend | Next.js e React no frontend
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

- **README.md:** apresentação do projeto.
- **docs/requisitos/:** visão, escopo e catálogo normativo de requisitos.
- **docs/arquitetura/:** arquitetura técnica aprovada.
- **docs/SDD.md:** modelo de contexto SDD; não substitui os documentos normativos acima.
- **.github/:** não altere nenhum arquivo desta pasta, sob o risco de perder a nota da Sprint.
- **.github/AIP.md:** protocolo de desenvolvimento com IA.
- **backend/:** API NestJS/Fastify, Prisma, migrations e testes de persistência.
- **frontend/:** aplicação Next.js/React.

---

## Status do Projeto

> **🔴 INSTRUÇÃO (APAGAR):** Atualize ao final de cada Sprint.

| Item             | Valor              |
| ---------------- | ------------------ |
| **Sprint Atual** | Sprint 1           |
| **Versão**       | MVP 1.0            |
| **Situação**     | Em desenvolvimento |

### Fundação técnica da Sprint 01

A fundação backend foi implementada e validada com NestJS 12/Fastify, PostgreSQL 18, Prisma, migrations versionadas, RLS multi-tenant, empresas e filiais atômicas, autenticação, sessões opacas, autorização e auditoria transacional. A validação registrou 103/103 testes de persistência, 27/27 testes E2E e 133/133 testes unitários, além de typecheck, lint, build e validação do schema Prisma.

A validação da fundação não encerra o MVP nem significa integração completa entre frontend e backend. Produtos, estoque, vendas, caixa, ordens de serviço e outros módulos funcionais continuam em desenvolvimento.

### Configuração local

O Korus utiliza um único `.env` na raiz do repositório. O `.env.example` da raiz é a referência versionada única para Docker Compose, PostgreSQL, Prisma e backend; copie-o para `.env` e substitua somente os placeholders no arquivo local, que não deve ser versionado.

```powershell
copy .env.example .env
docker compose up -d postgres
cd backend
npm ci
npm.cmd run prisma:generate
npm.cmd run prisma:migrate:status
npm.cmd run start:dev
```

---

## Links do Projeto

> **🔴 INSTRUÇÃO (APAGAR):** Informe os links quando estiverem disponíveis.

| Recurso        | Link |
| -------------- | ---- |
| GitHub Project |      |
| Swagger        |      |
| Deploy         |      |

---

## Licença

> **🔴 INSTRUÇÃO (APAGAR):** Mantenha esta seção ou substitua pela licença definida pela equipe.

Projeto desenvolvido no **LTD — Laboratório de Transformação Digital** para fins acadêmicos de Engenharia de Software.
