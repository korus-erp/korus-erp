# Issue #79 — CI, contratos HTTP e homologação

## Validação local e no GitHub

Em um checkout limpo, use Node.js 24. A partir de `frontend/`, execute:

```sh
npm ci
npm run check
npm audit --omit=dev
```

`npm ci` instala as versões do lockfile. O `check` executa lint, typecheck, testes e build em sequência. O typecheck gera os tipos de rotas com `next typegen` antes de executar o TypeScript. `npm test` roda a lista de arquivos do executor nativo do Node e as suítes selecionadas pela configuração do Vitest.

Em PRs para `developer` e `main`, o workflow do frontend executa esses comandos em um job Ubuntu. O cache do npm usa `frontend/package-lock.json`. Quando o mesmo PR recebe novos commits, o GitHub cancela a execução anterior. Uma falha na auditoria mantém o job reprovado. A rotina usa o registry público de pacotes e dispensa serviços da aplicação, arquivos de ambiente e credenciais de deploy.

O CI do backend valida a collection logo após instalar suas dependências. Para repetir essa etapa localmente, execute `node postman/validate-collection.cjs` na raiz. O comando compara 107 rotas da API com o inventário. Ao alterar um módulo, atualize a collection e o inventário no mesmo PR. [Rotina de manutenção](../../postman/README.md#atualização-do-inventário)

## Minha Conta e anexos privados

| Contrato | Navegador e BFF | API no Postman |
| --- | --- | --- |
| Minha Conta | `/api/auth/minha-conta` com as mesmas cinco combinações de método e caminho da API. O relay usa o cookie de sessão, exige a origem do frontend nas mutações, projeta os campos de leitura e limpa o cookie ao receber 204 ou 401 da API. A solicitação de troca devolve 202 sem corpo pelo BFF. | `/auth/minha-conta` recebe a sessão pelo cookie jar. A solicitação 202 carrega `estado: SOLICITADO`. O controller identifica o titular pela sessão. |
| Anexos de OS | `/api/empresa/ordens-servico/:osId/anexos`, com os sufixos antes da query `filialId`. O relay deriva a empresa da sessão e verifica a filial selecionada. `HEAD` é tratado localmente com 405. | `/empresas/:empresaId/filiais/:filialId/ordens-servico/:osId/anexos`. Guards e executor transacional verificam os seletores. O inventário registra as quatro rotas decoradas. |

A verificação estática cobre métodos e caminhos da API. Para Minha Conta, o mapeamento do BFF é conferido no handler. A suíte de persistência de autenticação exercita a API por injeção de requisições no Fastify e usa PostgreSQL descartável. Para anexos, a suíte de catálogo chama o relay, que se comunica por HTTP com um Fastify local, usando PostgreSQL descartável e armazenamento sintético. [Minha Conta](../../backend/src/minha-conta/MINHA-CONTA.md) · [Anexos privados](../../backend/src/ordens-servico/CONTRATOS.md#anexos-privados-da-issue-66)

## Evidências locais da etapa 1

| Verificação | Resultado |
| --- | --- |
| Frontend em cópia limpa, Windows, Node 24.24.0 e npm 12.2.3 | **Aprovada.** `npm ci` e `npm run check` concluíram sem `.env` local nem credenciais reais. O executor do Node passou em 189 testes e o Vitest em 377. A seleção total cobre os 112 arquivos de teste existentes. |
| Inventário Postman | **Aprovada.** 25 controllers, 107 rotas, 124 requisições, 9 exemplos e 40 variáveis. Uma cópia temporária sem `GET /auth/minha-conta` foi rejeitada com código 1. |
| Backend | **Aprovadas** geração Prisma, lint, typecheck, build, 32 testes e2e e os builds Docker de runtime e migrator. Os unitários excederam o tempo limite em três casos na primeira execução. A repetição com `npm test -- --maxWorkers=2` passou em 511 testes, com um ignorado pela suíte. |
| Persistência isolada | **Aprovada.** As migrations foram aplicadas em PostgreSQL descartável. As 21 suítes passaram, com 493 testes aprovados e um ignorado pela suíte. O runner removeu o contêiner e o volume ao concluir. |
| Auditoria do frontend | **Reprovada.** O npm sinalizou `next` 16.3.5 (crítica) e `sharp` 0.35.4 (alta, transitiva). |
| Auditoria do backend | **Reprovada.** O npm sinalizou `cross-spawn` (crítica), `effect`, `@prisma/config` e `prisma` (altas). |
| Workflows no GitHub e homologação | **Não executadas.** A evidência local é anterior à publicação do workflow e à implantação de homologação. |

Os números de auditoria são por pacote, conforme o resultado de `npm audit --omit=dev`. A auditoria continua bloqueante e a correção das dependências requer decisão de escopo. [Alertas do Next.js](https://github.com/advisories/GHSA-2464-fhr4-w9xw) · [Alerta do sharp](https://github.com/advisories/GHSA-wq5f-xc86-pv6w)

## Procedimento de homologação a aprovar

1. **Confirmar o destino e responsáveis.** Identificar se já há projeto ou ambiente Vercel, domínio administrável, destino AWS com acesso SSM e serviço SMTP de teste. Reutilizar a abordagem Nginx, API e migrator documentada no [pacote candidato](../../deploy/production/README.md). Confirmar capacidade e isolamento antes de escolher entre recursos já disponíveis e recursos novos. A equipe autoriza separadamente hospedagem, configuração de DNS, acesso, SMTP e implantação.
2. **Preparar a versão e o banco.** Escolher o mesmo SHA para frontend, API e migrator. Manter PostgreSQL 18, volume, banco e credenciais de homologação próprios. Configurar `MIGRATION_DATABASE_URL` no migrator e `DATABASE_URL` no runtime. Aplicar e conferir as migrations com os scripts Prisma existentes. Confirmar papéis restritos e RLS com `ENABLE` e `FORCE`. Criar contas, empresas e filiais fictícias. Manter o PostgreSQL fora da internet.
3. **Configurar os endereços HTTPS.** Escolher dois hosts estáveis sob o mesmo domínio registrável. Configurar DNS, certificados e proxy para frontend e API. No frontend de homologação, definir `KORUS_BACKEND_URL` para o servidor BFF e `KORUS_PUBLIC_BACKEND_URL` para os fluxos de ativação e recuperação, disponíveis na build. Usar a origem HTTPS da API em ambos. No backend, definir `AUTH_TRUSTED_ORIGINS` para a origem HTTPS exata do frontend, `NODE_ENV=production`, `AUTH_COOKIE_SECURE=true` e `CONVITE_ACTIVATION_URL` para a página `/ativar` do frontend de homologação.
4. **Configurar o SMTP de teste.** Prover `SMTP_ENCRYPTION_KEY` no ambiente privado do backend. No painel **E-mail**, salvar host, porta, modo TLS, remetente e, se exigido, usuário e senha de um serviço autorizado. Usar caixas de teste controladas. Após salvar, a configuração persistida tem precedência sobre os valores iniciais do ambiente. Em modo de produção, o Korus rejeita destino SMTP local ou privado. [Contrato SMTP](../../backend/src/email/CONFIGURACAO-SMTP.md)
5. **Registrar o aceite funcional.** Verificar TLS nos dois hosts e `GET /health` com 200 e `{"status":"ok"}`. No navegador, fazer login pelo BFF, verificar `korus_session` com `HttpOnly`, `Secure`, `SameSite=Lax` e `Path=/`, recarregar uma tela protegida e fazer logout. Conferir CORS da API com a origem aprovada e a recusa de mutações com `Origin` ausente ou fora da lista. Conferir isolamento entre empresas fictícias. Confirmar o recebimento do teste SMTP e de um convite com link de homologação. Guardar SHA, resultados e horários com valores de cookies, credenciais e links sensíveis suprimidos.

**Aceite de segurança do login.** A execução funcional comprova o fluxo existente. O Documento 03 §11.1 também exige evidência da cadeia real de ingresso, TLS, proxies permitidos e cabeçalhos encaminhados. A [Issue #71](https://github.com/korus-erp/korus-erp/issues/71) rege a identificação confiável do IP entre API e BFF e os limites de login persistidos. O aceite dessa proteção depende das evidências de topologia e dos cenários da #71. Registrar a validação funcional e o aceite de segurança como verificações distintas. [Documento 03](../arquitetura/03-arquitetura-tecnica-v1.4.md)

**Custos a confirmar com a equipe.** O job consome minutos do GitHub Actions. O ambiente pode consumir capacidade AWS, volume, IP, tráfego e armazenamento de imagens, além de hospedagem Vercel, domínio e SMTP. Confirmar a disponibilidade e franquias da conta antes de estimar ou provisionar. O destino, o orçamento, os responsáveis e as datas de execução permanecem decisões da equipe.
