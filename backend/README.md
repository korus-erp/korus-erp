# Korus — Backend

Backend da API do Korus, um sistema SaaS multi-tenant para gerenciamento de lojas de celulares. Esta fundação fornece a aplicação HTTP NestJS com Fastify, configuração validada de porta, ciclo de vida da aplicação e o health check independente de persistência.

Persistência, autenticação, autorização, RLS, módulos de negócio e integrações externas pertencem a outras etapas e ainda não estão implementados neste backend.

## Tecnologias

- NestJS 12
- Fastify
- TypeScript
- npm

## Pré-requisitos

- Node.js instalado e compatível com NestJS 12.
- npm disponível no `PATH`.

Não é necessário PostgreSQL, Prisma, Docker ou outro serviço externo para executar esta etapa.

## Instalação

No CMD do Windows, a partir da raiz do repositório:

```bat
cd /d C:\Users\Pichau\Desktop\LTD.2026.2.031\backend
npm install
```

## Configuração

A aplicação lê a variável de ambiente `PORT`. Quando ela não é definida, usa a porta `3000`, apropriada para desenvolvimento.

```bat
set "PORT=3000"
```

Somente números inteiros entre `1` e `65535` são aceitos. Valores vazios, não numéricos, fracionários ou fora desse intervalo fazem a inicialização falhar com mensagem clara e código de saída diferente de zero.

O arquivo `.env.example` contém apenas a referência da variável necessária nesta etapa:

```env
PORT=3000
```

`.env.example` não é carregado automaticamente. O backend ainda não implementa leitura de arquivos `.env`; defina `PORT` no ambiente do processo, no shell ou no mecanismo de configuração da execução. Arquivos `.env` locais são ignorados pelo Git e não devem conter valores versionados.

## Execução

### Desenvolvimento

```bat
npm run start
```

Para recompilar automaticamente durante alterações:

```bat
npm run start:dev
```

### Produção

```bat
npm run build
npm run start:prod
```

Defina `PORT` antes de iniciar o processo quando precisar de uma porta diferente de `3000`.

## Endpoints disponíveis

| Método | Rota | Resposta |
|---|---|---|
| `GET` | `/` | `Hello World!` |
| `GET` | `/health` | `{ "status": "ok" }` |

O endpoint `/health` não consulta banco de dados nem depende de integrações externas.

## Testes e verificações

```bat
npm test
npm run test:e2e
npm run lint
npm run build
```

O teste E2E valida as rotas `/` e `/health`. Os testes unitários cobrem a validação da porta e o ciclo de inicialização.

## Validação manual no CMD

Inicie o backend em uma porta definida:

```bat
set "PORT=3100"
npm run start
```

Em outro CMD, consulte as rotas:

```bat
curl http://localhost:3100/
curl http://localhost:3100/health
```

Resultados esperados:

```text
Hello World!
```

```json
{ "status": "ok" }
```

Para verificar o padrão de desenvolvimento, remova a variável no CMD e inicie novamente:

```bat
set "PORT="
npm run start
```

Para verificar a rejeição de uma configuração inválida:

```bat
set "PORT=abc"
npm run start
```

O processo deve terminar com código `1` e informar que `PORT` deve ser um inteiro entre `1` e `65535`.

Para verificar conflito de porta, mantenha uma instância executando e inicie outra com o mesmo valor de `PORT`. A segunda instância deve terminar com código `1`, informar que a porta está em uso e liberar os recursos da aplicação criada durante a tentativa.

## Ciclo de vida

- O bootstrap usa `FastifyAdapter` por meio do NestJS.
- `enableShutdownHooks()` habilita o encerramento gracioso pelos sinais suportados pelo NestJS.
- Ao pressionar `Ctrl+C`, o servidor deixa de aceitar novas conexões e o NestJS encerra a aplicação.
- Se a criação ou a escuta falhar, o bootstrap tenta fechar a aplicação antes de definir `process.exitCode = 1`.
- Conflitos `EADDRINUSE` recebem mensagem específica; outras falhas de inicialização recebem mensagem genérica para não expor detalhes internos.

## Organização atual

```text
src/
├── app.module.ts             # composição do módulo raiz
├── app.controller.ts         # GET /
├── app.service.ts            # comportamento da rota raiz
├── health.controller.ts      # GET /health
├── config/app-config.ts      # leitura e validação de PORT
├── bootstrap.ts              # criação, hooks e falhas de inicialização
└── main.ts                   # ponto de entrada
```

As responsabilidades são representadas por classes e providers do NestJS. A aplicação mantém regras HTTP nos controllers, configuração em sua classe própria e o ciclo de vida no bootstrap. Não há módulos de negócio ou infraestrutura de persistência nesta etapa.

## Fora do escopo desta etapa

Ainda não fazem parte deste backend:

- PostgreSQL, Prisma, migrações ou RLS;
- autenticação, sessões ou autorização;
- módulos de empresas, usuários, auditoria ou operações de loja;
- Docker, observabilidade e integrações externas;
- carregamento automático de arquivos `.env`;
- documentação operacional de produção além da validação básica descrita acima.
