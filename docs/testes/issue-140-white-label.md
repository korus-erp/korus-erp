# #140 — Aceite local de White-label

Execução em 23/12/2026 na branch `task/140-finalizar-white-label`, sobre a base `4ff61c2815932c9a8f79d660a860688c10b6c365` de `developer`, com o diff local da issue. Referências de aceite no [Domínio 05 e MOD-01](../requisitos/02-catalogo-de-requisitos.md#domínio-05--white-label), no [Documento 03 §17.5](../arquitetura/03-arquitetura-tecnica-v1.4.md#175-white-label--contrato-da-76) e no [contrato aprovado na #76](https://github.com/korus-erp/korus-erp/issues/76).

A base já tinha a administração do tema do [PR #147](https://github.com/korus-erp/korus-erp/pull/147) e o consumo do [PR #149](https://github.com/korus-erp/korus-erp/pull/149). A [migração da #140](../../backend/prisma/migrations/20261223024000_disponibilizar_white_label/migration.sql) libera a disponibilidade no catálogo e preserva o padrão desligado por empresa. A tela administrativa usa a checagem de contraste do servidor antes de abrir a confirmação. O servidor continua revalidando a revisão e a paleta na publicação.

## Matriz de aceite

| Aceite e requisitos | Situação | Evidência no diff local |
| --- | --- | --- |
| CA-36 a CA-39 · RF-068 a RF-078 · RN-084 a RN-091 e RN-093 · RNF-045 a RNF-048 e RNF-055 | Aprovada | Fastify com PostgreSQL 18 e `korus_runtime` validou a habilitação auditada por empresa, a negação a Admin e Operacional, a prévia privada, o conflito 409 e o rollback de auditoria. No navegador, o Super Admin abriu a prévia sem mudar a publicação e confirmou a publicação com logo e favicon reais. A API rejeitou imagem inválida e a tela avisou sobre contraste insuficiente antes do diálogo. |
| CA-40 · RF-079 · RN-094 a RN-096 · RNF-015 e RNF-052 a RNF-053 | Aprovada | O navegador exibiu Korus no login. O BFF real devolveu o mesmo 401 sem cookie para senha incorreta de conta tenant, conta inexistente e Super Admin. As suítes de login e BFF exercitaram Origin, sessão e 429/503. |
| CA-41 · RF-080 · RN-092 e RN-100 · RNF-050, RNF-051 e RNF-054 | Aprovada | Duas empresas receberam marcas e favicons distintos no navegador. A segunda filial de A recebeu a mesma marca. O BFF negou acesso de B ao logo de A. A suíte de White-label verificou a fotografia da sessão, desativação, reativação e projeção das novas sessões. Os testes de interação cobriram teclado, foco e contraste na administração. |
| CA-42 · RF-081 · RN-097 · RNF-056 | Aprovada no recorte de Venda e OS | O navegador apresentou a marca no comprovante de recebimento de uma OS criada pela API real. Os testes de interação cobriram a consulta da versão vigente ao imprimir comprovantes de Venda e OS e o fallback do logo. O [contrato para documentos](../../backend/src/white-label/CONTRATOS.md#tema-para-documentos) está disponível para a [#141](https://github.com/korus-erp/korus-erp/issues/141). A integração ao PDF de orçamento está **não executada**. O PDF da #141 está indisponível neste checkout. |
| CA-43 · RF-082 · RN-098 | Aprovada | A proposta externa de uma OS real de teste exibiu a marca após validar o link. O BFF negou o logo sem o link. A suíte de OS verificou versão, validade e habilitação vigente. |
| CA-44 · RF-083 · RN-099 · RNF-049 | Aprovada | A sessão sem habilitação usou Korus. Após remoção controlada do logo publicado sintético, o BFF retornou 404 para o ativo e o navegador voltou à marca Korus integral. |

O ensaio usou Next.js, Fastify, PostgreSQL descartável e um bucket Cloudflare R2 privado de teste, com empresas, usuários e imagens sintéticos. Após substituir e republicar o logo, o ensaio envelheceu somente o registro órfão no banco descartável. O processo de limpeza da aplicação removeu o objeto antes de concluir seu registro, enquanto a referência vigente continuou servindo o logo. Os objetos restantes do ensaio foram removidos ao final.

## Verificações

| Comando ou evidência | Resultado |
| --- | --- |
| Backend `npm test` | Aprovada. 719 passaram e 3 foram ignorados pela suíte. |
| Backend `npm run test:e2e` | Aprovada. 32 passaram. |
| Backend `npm run prisma:validate`, `npm run lint`, `npm run typecheck` e `npm run build` | Aprovadas. Lint com aviso preexistente em Caixa. |
| Backend `npm run test:persistence:isolated -- --test-file=./test/modulos-empresa.persistence.e2e-spec.ts "--test-name=libera White-label"` | Reprovada antes da migração pelo estado indisponível esperado no ciclo TDD. Aprovada após a migração. |
| Backend `npm run test:persistence:isolated -- --modulos-migration-proof --test-file=./test/white-label.persistence.e2e-spec.ts` | Aprovada. Dois testes de White-label em banco com 94 migrações. A prova complementar em shadow histórico preservou os registros da fixture e verificou a alteração do catálogo. |
| Backend `npm run test:persistence:isolated` com Node 26 | Reprovada. 680 passaram, 2 foram ignorados e 9 falharam, todos em Estoque. Sete timeouts de 5 s antecederam duas falhas 40P01 durante a limpeza das fixtures. Os 28 arquivos restantes passaram. |
| Backend `npm run test:persistence:isolated -- --test-file=./test/estoque.persistence.e2e-spec.ts` com Node 24 | Primeira tentativa inconclusiva por limitação do ambiente. O PostgreSQL descartável ficou saudável, porém a conexão de runtime não respondeu e a suíte não chegou a iniciar. Na repetição sem outras suítes em paralelo, os 55 testes foram aprovados. |
| Frontend `npm run check` | Aprovada. 211 testes Node, 480 testes de interação e build. Lint com dois avisos preexistentes em navegação. |
| Navegador Chromium com R2 e BFF reais | Aprovada. Capturas locais de login, prévia, duas empresas, segunda filial, mobile, fallback, comprovante de OS, proposta externa e aviso de contraste. |
| Raiz `git diff --check` | Aprovada. |

## Reprodução do ensaio

1. Use o PostgreSQL descartável descrito em [Validação local](../agents/validacao-local.md) com migrador e runtime separados. Execute a prova e os testes focados acima. Para repetir o ensaio visual, configure o Fastify e o Next.js em loopback e o R2 confirmado para testes.
2. Prepare duas empresas sintéticas e uma terceira para o fallback. Deixe A com duas filiais ativas. Em **Módulos da empresa**, confirme que White-label está disponível e desligado. Habilite o módulo para A e B pelo Super Admin. Use novo login de cada operador.
3. Em **Identidade visual**, cadastre dois temas distintos com PNG sintético. Pré-visualize o rascunho de A antes de publicar. Verifique a marca atual na sessão de empresa antes e depois da publicação, as duas filiais, a troca de empresa no mesmo navegador e a marca Korus em C. Verifique aviso com uma paleta de contraste inválido.
4. Com OS habilitada em A, abra uma ordem sintética, confira o comprovante não fiscal e publique uma proposta. Capture o resultado com link válido e confira que o BFF exige o link para entregar o logo. Substitua o logo, publique a revisão e confira a limpeza do objeto órfão preservando o ativo da versão vigente.
5. Repita as verificações no SHA de integração e encaminhe a matriz para revisão cruzada de Matheus. O aceite registrado aqui é local.
