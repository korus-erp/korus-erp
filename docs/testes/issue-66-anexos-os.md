# Issue #66 — correções direcionadas de fotos e anexos

Atualização de 05/12/2026. Este relatório substitui os resultados e descrições anteriores da implementação inicial. Fontes: solicitação D01–D05 e relatório completo do Gemini fornecidos no chat, AGENTS, AIP, Documentos 01–03 e contrato de OS. O arquivo `issue-66-auditoria-gemini.md` informado não estava presente no checkout; o relatório foi consultado integralmente na mensagem do responsável. As decisões expressas do responsável prevalecem sobre suas recomendações.

## Achados corrigidos

| ID | Correção e evidência |
| --- | --- |
| P0-01 / P2-04 | Recebimento limitado a quatro operações, uma por tenant; semáforo cobre apenas o worker, com fila limitada, timeout e encerramento efetivo antes de liberar a vaga. Streams R2 têm limite total, cancelamento e admissão por tenant; seis downloads deixam duas vagas de controle. Supervisão de RSS nativo em Linux/Windows e teto menor para imagens 16 bits. Ensaio local com dois tenants serializados: máximo medido de 174.546.944 bytes de RSS por worker; PNG sintético de 25 MP/16 bits recusado. A supervisão é amostrada e não comprova limite rígido de memória do SO. |
| P1-01 | Inspeção pelo JSON do qpdf inclui trailer, XRef e ObjStm; limites de saída de inspeção (70 MB), streams decodificados (50 MB), objetos, profundidade e páginas; recusa conteúdo ativo e referências externas. Tagged PDF com `/A` e bookmarks com `/Prev` passam; bomba Flate e OPI/Ref/AF/SpiderInfo são recusados. PDF exclusivamente download autenticado, sem ação de visualização na UI. Isso não comprova ausência de malware. |
| P1-02 / P2-01 | Imagens sempre recodificadas, com orientação EXIF, conversão sRGB e remoção de GPS/metadados. WebP lossless/PNG quando viáveis; fallback JPEG qualidade 92, 4:4:4, sem reduzir resolução. `compressaoComPerdas` persistido e informado na UI. Fotografias sintéticas texturizadas de 6 MP com EXIF 3/6 e Display P3 aprovadas; teste de erro médio de pixels para conferir cores sem afirmar igualdade em JPEG com perdas. A saída não copia tabelas ou segmentos da entrada. |
| P1-03 | Limpeza de upload falho recebe uma confirmação tardia adicional de dez minutos; depois `revisar_em=NULL` encerra a operação e retira-a do índice/fila. Falhas conservam retentativas; exclusões têm prioridade. Teste simula PUT tardio e confirma que ciclos posteriores não repetem operações R2. |
| P1-04 / P3-01 | Migration incremental reforça transições, autoria/contexto, etag e justificativa imutáveis, hashes, dimensões e auditoria diferida na mesma transação, com verificação inversa do evento e unicidade. Mantidos FORCE RLS e privilégios mínimos. Fluxo síncrono e reconciliador usam o mesmo JSON de auditoria. SQL adversarial testado com runtime real. Migration histórica preservada. |
| P1-05 | PUT condicional com uma tentativa SDK; erros R2 mapeados para 503 e mensagem pública fixa. Resultado incerto permanece reconciliável, sem sobrescrita. Chave em limpeza responde 410; UI preserva arquivo/etapa e permite nova chave em tentativa explícita seguinte. |
| P1-06 | Conforme autorização, bucket compartilhado permitido. Namespace UUID v4 exclusivo e estável configura prefixo `development/<UUID>/`, gerado no backend; adapter e reconciliador restringem-se ao prefixo. Teste opt-in usa conteúdo sintético e remove somente chave exata. Sem limpeza por prefixo. |
| P2-02 / P2-03 | Exclusão síncrona ganha concessão antes da reconciliação; repetições não disparam outra remoção concorrente. HEAD retorna 405, PDF inline é recusado, HEAD redundante do upload removido e SHA-256 por releitura mantido. BFF desabilitado bloqueia antes de sessão/corpo. `maxDuration=120`, sem alteração da infraestrutura hospedada. |
| D02 / D04 / D05 | OS encerrada continua legível, nenhum perfil adiciona anexos e só administrador autorizado exclui excepcionalmente, com justificativa e auditoria. Lock serializa ativação com encerramento; estado terminal não exige UPDATE da OS para leitura. Download mantém auditoria persistente; visualização de imagem gera log estruturado, recusas geram log de segurança. `criadoEm` existente permanece gerado pelo servidor e disponível na lista. |

## Achados não corrigidos e limitações

- P0-02 e P2-05: atualizações de Next.js/Sharp transitivo/Prisma e demais vulnerabilidades preexistentes ficam para tarefa própria, conforme escopo expresso. Mantidas como bloqueios de produção. Não executada nova auditoria geral; os alertas registrados pelo relatório independente não foram revalidados nesta etapa.
- P1-06, cadeia de fornecimento: mantido qpdf-wasm comunitário; removida a inspeção de segurança baseada na enumeração incompleta do pdf-lib. O JSON disponível no qpdf atual permitiu corrigir as omissões sem instalar binário de sistema. Revisão/substituição por qpdf oficial continua pendência antes de produção.
- P0-01, homologação: medição local não comprova pico agregado em contêiner de 768 MiB, cgroup, proxy ou concorrência distribuída. Supervisão amostrada de RSS não é contenção rígida do SO.
- P3-02: ajustada interação do seletor; extrações arquiteturais e ampliação da projeção de vínculos opcionais não foram realizadas, evitando refatoração e expansão de escopo.
- Antimalware permanece pendente de produção. Não implementados CDR, domínio externo, backup, replicação, restauração nem expurgo automático de anexos. A ausência de backup é risco operacional aceito nesta etapa. Não há prazo automático de exclusão nem declaração de retenção indefinida juridicamente aprovada. Backups PostgreSQL inalterados.

## Arquivos afetados nesta correção

- `backend/src/ordens-servico/anexos/`: processamento, serviço, repositório, controller, hook HTTP e regressões (`arquivo.spec.ts`, `supervisor.spec.ts`).
- `backend/src/infraestrutura/object-storage.ts` e `.spec.ts`: segregação, concorrência, streams e erros.
- `backend/src/common/errors/{storage-unavailable.ts,http-error-response.ts}`: mensagem 503 segura.
- `backend/prisma/schema.prisma`, nova migration `20261205010000_os_anexos_correcoes` e cliente Prisma gerado: compressão, limpeza terminal e invariantes SQL.
- `backend/src/main.ts`, `.env.example`: leitura/documentação do namespace.
- `backend/test/ordens-servico.persistence.e2e-spec.ts` e `catalogo-bff.persistence.e2e-spec.mjs`: regressões e ativação explícita do BFF de teste.
- `frontend/src/features/empresa/ordens-servico/{components/os-anexos*,components/os-detail-screen.tsx,services/anexos-relay*}` e rota BFF de anexos: permissões de encerramento, PDF somente download, feedback e flag.
- Documentos 02, 03/DC-11, `backend/src/ordens-servico/CONTRATOS.md` e este relatório.

Alterações preexistentes da implementação inicial da #66 foram preservadas, inclusive manifestos, testes de outras áreas e integrações já presentes. Também preservados os três arquivos locais alheios (`frontend/.21st/DESIGN.md`, `frontend/.vercelignore`, `frontend/src/features/session/AUTH-LOGIN-STATUS.md`).

## Testes executados e resultados

| Verificação | Classificação e resultado |
| --- | --- |
| Persistência específica #66 | **Aprovada**. Quatro testes passaram; 148 testes fora do filtro não executados. PostgreSQL 18 real, RLS/runtime, corrida de vagas, fechamento concorrente, SQL adversarial, exclusão excepcional, limpeza tardia e auditoria. |
| Regressão unitária de anexos | **Aprovada**: 23 testes passaram em três arquivos, um opt-in R2 pulado. Suítes `arquivo.spec.ts`, `supervisor.spec.ts`, `object-storage.spec.ts`; integração R2 opt-in não executada. |
| Backend `npm test` anterior às últimas correções pontuais | **Aprovada** naquela execução: 509 testes e um opt-in pulado. Não representa regressão completa do estado final; alterações posteriores verificadas somente nas suítes afetadas. |
| Backend `npm run test:e2e` | **Aprovada**. 32 testes. Primeira tentativa sob sandbox sofreu EACCES no localhost; execução com acesso local passou. |
| Persistência completa, anterior ao fechamento | **Reprovada** naquela execução: 491 passaram, um falhou na fixture nova de encerramento e um smoke foi pulado. A falha foi corrigida e a suíte específica #66 passou. Não repetida a regressão completa, conforme orientação final. |
| Frontend `npm test` | **Aprovada**. 185 testes Node e 356 testes Vitest. |
| Frontend `typecheck`, `lint`, `build` | **Aprovadas**. Build final com permissão de escrita após EPERM inicial em `.next`. Resultados mantidos válidos, sem mudanças de frontend posteriores. |
| Prisma `prisma:validate` | **Aprovada**. Schema validado e 60 migrations aplicadas ao banco de testes. |
| Backend `typecheck`, `lint`, build Nest | **Aprovados**: typecheck, lint sem avisos e compilação Nest. Geração Prisma executada; formatação posterior isolada passou. `npm run build` com prebuild sofreu erros intermitentes UNKNOWN ao reabrir arquivos recém-gerados; compilação executada por `npm run build --ignore-scripts` após geração/formatação separadas. |
| R2 real | **Não executada**. Sem comprovação de configuração segregada e credenciais seguras para este ensaio. Mocks não são evidência de integração R2 real. |
| Ensaio hospedado/cgroup e revisão visual manual | **Não executados**. |
| Git diff --check e whitespace dos novos arquivos | **Aprovados** na revisão final. |

O último teste usou o contêiner autorizado `8531ebdec5bd024d6023e8746268e3126b630ddc86c61f62ce7091164e891f19`, já existente, com banco separado `korus_test_issue66_20261205`. Nenhum novo contêiner foi iniciado após a orientação do responsável. Dados da aplicação de desenvolvimento não foram truncados. As tentativas anteriores usaram contêineres descartáveis, removidos pelo runner. Credenciais não foram impressas nem alteradas. O banco de testes foi conservado para reaproveitamento.

## Pendências para homologação e produção

1. Configurar namespace UUID v4 exclusivo e estável; verificar privacidade do bucket, ausência de domínios públicos e credenciais restritas. Compartilhar bucket mantém risco residual de alcance administrativo. Objetos legados sem prefixo não são migrados, lidos nem apagados automaticamente pelo adapter de desenvolvimento.
2. Executar opt-in R2 com arquivos sintéticos e confirmar PUT/GET condicionais, ausência via HEAD após exclusão e limpeza exata; exercitar navegador–BFF–Nest–R2 e 10 MB reais.
3. Homologar entrada/saída, cancelamento, timeouts, concorrência e memória agregada no ambiente hospedado. Nenhuma alteração AWS/Vercel foi aplicada.
4. Para produção: resolver vulnerabilidades preexistentes, antimalware, revisão da cadeia do qpdf e decisões jurídicas sobre retenção, originais, conservação de evidências, contrato/localização e transferência internacional (#75/#76/#78). A trava de produção permanece ativa.
5. Executar uma única regressão completa do Korus na etapa final de aceite antes do merge; não foi declarada aprovação integral do estado final nesta entrega.

## Estado final do Git e ações do desenvolvedor

Branch `developer`, índice vazio. Revisão: 72 arquivos rastreados modificados e 23 novos, incluindo alterações preexistentes. Nenhum commit, push, merge, PR, deploy ou encerramento da #66. Nenhuma alteração em `.github/` ou README.

Revisar a migration incremental e as decisões documentadas, configurar o namespace para homologação e executar o roteiro autorizado do R2. Preparar aceite final e regressão completa em sua etapa própria. Não aplicar o pacote em produção enquanto houver bloqueios.

## Aprovação da homologação manual

Em 05/12/2026, o responsável informou que a funcionalidade foi homologada manualmente e aprovada para versionamento. Essa aprovação autoriza preparar o commit e o PR da Issue #66, mas não remove os bloqueios de produção descritos neste relatório. Nenhum commit, push ou PR foi executado; aguardam aprovação do responsável.
