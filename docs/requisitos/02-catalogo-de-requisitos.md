# Korus — Documento 02: Catálogo de Requisitos

**Versão:** 1.13 — Orçamentos comerciais, Bloco B (#159, #169)
**Revisão 1.13:** incorpora ORC-42 a ORC-60 e ORC-64 e as extensões de Vendas e Caixa para conversão integral.
**Revisão 1.12:** incorpora o aceite funcional de Pedro Hayashida e Matheus Pereira da Silva registrado na #159. A comprovação por jornada cabe aos tickets da #141.
**Revisão 1.11:** incorpora as decisões da #76 sobre login, tema publicado, mídia, reimpressão e habilitação, com execução e aceite no marco zero da #140.
**Revisão 1.10 (21/12/2026):** decisões da consolidação e oito propostas complementares aprovadas funcionalmente por Matheus Pereira da Silva para a #137. Revisão técnica de Pedro Hayashida pendente.
**Revisão 1.9:** decisão confirmada pelo responsável em 16/12/2026: cliente sempre opcional na venda e, quando identificado, CPF ou CNPJ válido (inclusive alfanumérico) no mesmo campo. As referências RF-120, RN-147, CA-69 e VND-01/03/04/09 abaixo refletem esta decisão; o contrato HTTP implementado está em `backend/src/vendas/CONTRATOS.md`. A regra de identificação da OS não foi modificada.
**Revisão 1.8:** revisão pontual autorizada por Matheus Pereira da Silva (@omaatheus) em 12/12/2026 para eliminar a dependência de proxy externo no desenvolvimento local isolado via configuração privada `LOGIN_RATE_LIMIT_ENABLED`, mantendo a proteção habilitada por padrão e obrigatoriamente ativa em homologação e produção. P-06 permanece parcialmente resolvida.
**Revisão 1.7:** AUD-01 a AUD-06 aprovadas funcionalmente por Matheus Pereira da Silva (@omaatheus) em 11/12/2026. Adequações técnicas e evidências locais registradas no relatório da MVP-10; validação jurídica/de privacidade e revisão cruzada de Pedro Hayashida não presumidas.
**Revisão 1.6:** política funcional e técnica de login aprovada por Matheus Pereira da Silva (@omaatheus) em 05/12/2026; revisão cruzada de Pedro Hayashida (@Hayasshida) prevista, sem aprovação presumida. P-06 parcialmente resolvida no recorte especificado; implementação e testes na MVP-03B (#71), sem homologação atestada.
**Revisão 1.5:** VND-01 a VND-09 aprovadas funcionalmente por Matheus Pereira da Silva em 05/12/2026; revisão cruzada de Pedro Hayashida confirmada pelo responsável funcional nesta solicitação. Implementação e testes permanecem nas issues próprias.
**Revisão 1.4:** recorte de envio e retorno de prestador externo aprovado pelo responsável em 13/11/2026 para a Issue #93; preserva os demais requisitos e decisões funcionais.
**Adendo S04-13:** decisões D13-01 a D13-06 aprovadas pelo responsável funcional em 13/11/2026 para a Issue #95; complementam OS-D09 sem alterar os demais domínios.
**Adendo CSV:** autorizado pelo responsável nesta solicitação em 25/10/2026; preserva os demais requisitos e pendências.
**Data:** 18/09/2026  
**Adendo de decisão:** complementação da DC-01 e resolução da P-08 aprovadas pela equipe em 23/10/2026
**Revisão 1.2:** locais físicos de estoque — LF-01, aprovado pela equipe em 23/10/2026; reconciliação — RC-01, confirmada por Pedro na mesma data; preserva a versão 1.1 e seus IDs como base histórica.
**Equipe:** LTD.2026.2-031  
**Status:** aprovado pela equipe em 18/09/2026; adendo DC-01 aprovado em 23/10/2026; S04-01 concluída em especificação funcional por Matheus em 05/11/2026; P-04 resolvida documentalmente pela MVP-02 em 05/12/2026; P-06 parcialmente resolvida documentalmente pela MVP-03A em 05/12/2026; implementação e testes não atestados; demais pendências explícitas sob acompanhamento.
**Aprovação da revisão:** decisões LF-01 aceitas pela equipe, conforme confirmação explícita de Pedro no levantamento da issue #62; procedimento RC-01 confirmado por Pedro para a #55; especificação funcional S04-01 aprovada por Matheus Pereira da Silva em 04/11/2026 e complementada pela aprovação expressa dos cinco parâmetros residuais em 05/11/2026, dispensada nova aprovação de Moretto e Hayashida conforme orientação dessa data.

> **Nota de fidelidade:** os textos individuais dos Domínios 01–09 foram redigidos a partir das decisões consolidadas na conversa, não transcritos literalmente de um catálogo anterior. Os Domínios 10–11 e o adendo transversal seguem as decisões finais. Esta redação não cria novas decisões de negócio. Onde há convenção não decidida, a pendência está explicitada no final.

## Adendo CSV-01 — importação em lote (#59)

Decisões confirmadas por Pedro na solicitação de implementação em 25/10/2026.
Complementam o Domínio 06; não alteram a matriz de permissões nem o estoque.

- **CSV-01-R01 — Experiência:** a tela de produtos oferece **Cadastrar em lote**,
  com modal de duas abas: **Modelo definido**, com download do CSV padronizado,
  e **Modelo livre**, com equivalência entre cabeçalhos e campos do cadastro.
- **CSV-01-R02 — Arquivo:** UTF-8 com BOM opcional, delimitador vírgula ou ponto
  e vírgula, até 500 registros de dados e 1.000.000 bytes. Aspas escapadas e campos
  multilinha são aceitos. Arquivo vazio, cabeçalhos vazios/repetidos, quantidade
  divergente de colunas e formato inválido rejeitam o arquivo com motivo.
- **CSV-01-R03 — Identificação:** coluna `id` opcional: preenchida atualiza o
  produto não excluído da filial autorizada; vazia cria. IDs repetidos, inválidos
  ou indisponíveis rejeitam. Nome e código de barras não são chaves de atualização;
  linhas sem ID são cadastros independentes. A exportação do catálogo da filial
  fornece os IDs ao cliente. Filtros da listagem não limitam essa exportação.
- **CSV-01-R04 — Campos:** modelo contém os campos atuais do cadastro, categoria
  por nome e ID. No livre, colunas não associadas são ignoradas e cada coluna só
  pode ser associada uma vez. Novos produtos exigem nome, categoria, venda e
  controle de estoque. Preços aceitam ponto/vírgula decimal sem milhar, com os
  limites vigentes. O controle de estoque continua imutável na atualização.
  Célula vazia ou coluna ausente preserva informações existentes.
- **CSV-01-R05 — Categorias:** nome completo com trim, sem distinção de caixa.
  Ambiguidade rejeita. Categoria inexistente é criada pelo administrador;
  operacional pode importar somente com categorias existentes.
- **CSV-01-R06 — Confirmação:** prévia apresenta ação e campos preenchidos por
  linha, além das categorias a criar. Confirmação explícita revalida o estado.
  Alteração concorrente desde a prévia exige nova prévia. Qualquer erro rejeita
  integralmente o arquivo, com linha e motivo, sem gravar produtos ou categorias.
- **CSV-01-R07 — Repetição:** o mesmo arquivo/mapeamento já concluído é reconhecido
  por empresa/filial e não duplica cadastros, inclusive sob concorrência. Correção
  do arquivo gera outra importação e exige nova prévia.
- **CSV-01-R08 — Limites de escopo:** não importa unidades físicas, IMEIs, saldos
  ou movimentações. Cadastro não implica entrada de estoque. Mantém autorização,
  RLS, auditoria e tratamento neutro de identificadores alheios.
- **CSV-01-CA01:** administrador importa criação e atualização juntas, com novas
  categorias e células vazias preservadas, após revisar os valores.
- **CSV-01-CA02:** erro de uma linha, categoria ambígua ou ID alheio rejeita o
  conjunto; falha de auditoria reverte produtos, categorias e recibo.
- **CSV-01-CA03:** reenvios concorrentes não duplicam registros; operacional usa
  categorias existentes; bloqueios de empresa/filial/perfil são revalidados.
- **CSV-01-CA04:** CSV malicioso não executa HTML/fórmulas em prévia ou exportação.

Contrato: [CSV de produtos](../../backend/src/produtos/CONTRATOS.md). Este adendo
registra a autorização desta tarefa, sem declarar nova aprovação geral pela
equipe ou encerrar pendências de outros módulos.

## 1. Objetivo, alcance e precedência

Especificar o Korus, ERP modular multi-tenant para varejo especializado, incluindo telefonia, acessórios e assistência técnica. O Documento 01 define a visão. Este catálogo descreve requisitos verificáveis. Decisões aprovadas posteriores prevalecem sobre documentação histórica incompatível, inclusive as especificações de Super Admin de 09/09/2026. Permanecem excluídos o modelo antigo de empresa principal/franquias, a contratação e cobrança por módulos, limites de sessões por empresa e pagamentos de assinaturas. A habilitação técnica por empresa segue o adendo MOD-01.

**Convenções:** RF = requisito funcional; RN = regra de negócio; RNF = requisito não funcional; CA = critério de aceite. Cada item possui ID estável. O texto de cada item integra a redação consolidada aprovada pela equipe. RF-193 e RF-194 estão reservados/cancelados e não integram o MVP.

## 2. Escopo e exclusões

O catálogo preserva os Domínios 01–11, inclusive os requisitos históricos de planos e valores contratados do Domínio 11. A evolução MOD-01 organiza as capacidades em Plataforma, Negócio e Integrações. Os requisitos de OS, inclusive autorização e terceirização, continuam vigentes quando a capacidade estiver habilitada.

Permanecem excluídos dados operacionais e cadastro individual de filial para Super Admin, integração bancária, boletos, registro de pagamentos SaaS, inadimplência e bloqueio financeiro automático, cálculo de lucro/margem/comissão, geração ou impressão de códigos de barras, compras de fornecedores e autenticação forte do cliente por link de OS. A emissão fiscal, excluída do MVP original, passa a objetivo de evolução a especificar, sujeito a integração e homologação próprias. Orçamentos, Encomendas e Entregas também dependem da especificação e disponibilidade previstas no MOD-01.

## 3. Catálogo integral por domínio

### Domínio 01 — Multi-tenancy, hierarquia e permissões

#### Requisitos funcionais

- **RF-001** — Cadastrar empresa com isolamento próprio.
- **RF-002** — Criar primeira filial automaticamente e de forma atômica.
- **RF-003** — Permitir múltiplas filiais por empresa.
- **RF-004** — Manter ao menos uma filial ativa.
- **RF-005** — Disponibilizar perfis Super Admin, administrador e operacional.
- **RF-006** — Criar administradores exclusivamente pelo Super Admin.
- **RF-007** — Permitir múltiplos administradores por empresa.
- **RF-008** — Permitir ao administrador cadastrar usuários operacionais.
- **RF-009** — Vincular usuário operacional a exatamente uma filial.
- **RF-010** — Permitir transferência de usuário operacional entre filiais da mesma empresa.
- **RF-011** — Permitir ao administrador selecionar filial ativa.
- **RF-012** — Permitir troca de filial sem novo login.
- **RF-013** — Oferecer contexto Todas as filiais somente para consulta.
- **RF-014** — Restringir operações de escrita à filial ativa selecionada.
- **RF-015** — Restringir usuário operacional à filial vinculada.
- **RF-016** — Permitir ações administrativas conforme matriz de permissões.
- **RF-017** — Revogar acesso incompatível após alterações de vínculo ou estado.
- **RF-018** — Impedir acesso entre empresas.

#### Regras de negócio

- **RN-001** — Empresa é a unidade de isolamento multi-tenant.
- **RN-002** — Cada empresa possui uma ou mais filiais.
- **RN-003** — Primeira filial nasce junto com a empresa.
- **RN-004** — A primeira filial não depende de cadastro posterior manual.
- **RN-005** — Somente existem três perfis aprovados.
- **RN-006** — Super Admin cria administradores de empresa.
- **RN-007** — Uma empresa admite vários administradores.
- **RN-008** — Administrador cria e gerencia usuários operacionais dentro das permissões.
- **RN-009** — Usuário operacional pertence a uma única filial por vez.
- **RN-010** — Transferência de usuário preserva histórico de filial anterior.
- **RN-011** — Administrador escolhe filial ativa para escrita. Quando há apenas uma filial ativa disponível, ela é selecionada automaticamente após validação do contexto.
- **RN-012** — Troca de filial não exige relogin.
- **RN-013** — Todas as filiais é contexto exclusivamente de leitura.
- **RN-014** — Consulta consolidada inclui somente filiais ativas.
- **RN-015** — Operacional não alterna filial livremente.
- **RN-016** — Não existe perfil separado de administrador de filial.
- **RN-017** — Bloqueio e desbloqueio de usuários operacionais pertencem ao administrador da empresa na filial ativa selecionada. Super Admin gerencia bloqueio e desbloqueio de contas administrativas, sem permissão para essas operações sobre operacionais. A desativação permanece restrita ao Super Admin, fora deste fluxo.
- **RN-018** — Permissões são verificadas pelo backend.

#### Requisitos não funcionais

- **RNF-001** — Isolar dados de empresas em todas as operações.
- **RNF-002** — Validar perfil e vínculo de filial no servidor.
- **RNF-003** — Impedir escalonamento por parâmetros de requisição.
- **RNF-004** — Criar empresa e primeira filial em transação atômica.
- **RNF-005** — Preservar histórico em alterações de vínculo.
- **RNF-006** — Revogar sessões após alterações que invalidem acesso.
- **RNF-007** — Impedir escrita em contexto consolidado.
- **RNF-008** — Restringir agregações a filiais ativas.
- **RNF-009** — Testar acessos cruzados entre tenants.

#### Critérios de aceite

- **CA-01** — Empresa e primeira filial são criadas juntas.
- **CA-02** — Empresa não fica sem filial ativa.
- **CA-03** — Super Admin cria administrador e admin cria operacional.
- **CA-04** — Operacional não acessa outra filial.
- **CA-05** — Administrador troca filial sem relogin.
- **CA-06** — Todas as filiais não permite escrita.
- **CA-07** — Transferência de usuário preserva histórico e revoga sessão.
- **CA-08** — Tentativas de acesso cruzado são rejeitadas.

### Domínio 02 — Autenticação e sessões

#### Requisitos funcionais

- **RF-019** — Autenticar por e-mail e senha.
- **RF-020** — Convidar primeiro administrador por e-mail.
  - Esclarecimento do responsável em 25/10/2026 (#61): no cadastro integrado da Empresa,
    permitir opção explícita de solicitar convite ao primeiro administrador. Toda solicitação
    aciona envio automaticamente pela aplicação, sem comando no terminal. Cadastro sem
    a opção não solicita convite; envio só é confirmado após aceite SMTP.
- **RF-021** — Ativar conta por convite e definição de senha.
- **RF-022** — Permitir login após ativação.
- **RF-023** — Impor uma sessão simultânea por usuário.
- **RF-024** — Revogar sessão anterior em novo login.
- **RF-025** — Encerrar sessão por logout.
- **RF-026** — Expirar sessão após 15 minutos de inatividade.
- **RF-027** — Permitir redefinição de senha por link enviado por e-mail.
- **RF-028** — Permitir ao administrador consultar sessões da empresa.
- **RF-029** — Permitir ao administrador encerrar sessões da empresa.
- **RF-030** — Revogar sessões após bloqueio de conta.
- **RF-031** — Revogar sessões após bloqueio de empresa.
- **RF-032** — Revogar sessão após transferência de filial.
- **RF-033** — Revogar sessões operacionais após inativação de filial.
- **RF-034** — Impedir login de contas bloqueadas ou desativadas.
- **RF-035** — Permitir novo login após reativação válida, sem restaurar sessões antigas.

#### Regras de negócio

- **RN-019** — Convite inicial é destinado ao administrador criado pelo Super Admin.
- **RN-020** — Convidado define a própria senha.
- **RN-021** — Conta deve estar habilitada para login.
- **RN-022** — E-mail é único globalmente, inclusive Super Admin.
- **RN-023** — Uma nova sessão revoga a anterior.
- **RN-024** — Uma sessão por usuário vale também para Super Admin.
- **RN-025** — Inatividade de 15 minutos encerra sessão.
- **RN-026** — Logout invalida a sessão.
- **RN-027** — Administrador gerencia sessões apenas de sua empresa.
- **RN-028** — Administrador da empresa bloqueia e desbloqueia somente operacionais da própria empresa e da filial ativa selecionada, mediante confirmação explícita e justificativa obrigatória. A alteração e a auditoria são atômicas; o bloqueio revoga as sessões do alvo e o desbloqueio preserva sua habilitação, sem restaurar sessões antigas. Administradores não bloqueiam contas administrativas nem desativam contas.
- **RN-029** — Bloqueio de conta revoga sessão e impede login.
- **RN-030** — Bloqueio de empresa revoga sessões de seus usuários.
- **RN-031** — Desbloqueio não restaura sessões antigas.
- **RN-032** — Transferência de filial revoga sessão operacional.
- **RN-033** — Inativação revoga sessões dos operacionais vinculados.
- **RN-034** — Reativação permite login apenas a contas habilitadas.
- **RN-035** — Troca de filial do administrador não exige login.
- **RN-036** — Não há limite de sessões simultâneas por empresa.

#### Requisitos não funcionais

- **RNF-010** — Proteger senhas e credenciais.
- **RNF-011** — Aplicar expiração de sessão no backend.
- **RNF-012** — Invalidar sessões revogadas em requisições posteriores.
- **RNF-013** — Restringir administração de sessões ao tenant.
- **RNF-014** — Proteger links de convite e recuperação.
- **RNF-015** — Evitar enumeração de e-mails no pré-login.
- **RNF-016** — Não registrar senhas ou tokens em logs.
- **RNF-017** — Testar concorrência entre logins.

#### Critérios de aceite

- **CA-09** — Convite e ativação funcionam.
- **CA-10** — Conta não ativada não acessa.
- **CA-11** — Segundo login invalida primeiro.
- **CA-12** — Sessão expira após inatividade.
- **CA-13** — Logout invalida sessão.
- **CA-14** — Reset de senha não expõe token.
- **CA-15** — Administrador só vê sessões próprias da empresa.
- **CA-16** — Bloqueio de conta encerra sessão.
- **CA-17** — Bloqueio de empresa encerra sessões.
- **CA-18** — Transferência de filial invalida sessão. Inativação invalida sessão operacional. Reativação exige novo login. Troca de filial pelo administrador mantém a sessão. E-mail duplicado global é recusado. O login usa a marca Korus e preserva respostas neutras quanto a existência, empresa e perfil da conta. Super Admin também possui sessão única. Usuário desativado não acessa. As sessões da empresa seguem os limites individuais previstos, sem teto global por empresa.

#### Adendo normativo LOGIN-RL-01 — rate limit de login (MVP-03A, 05/12/2026)

**Aprovação e alcance.** Matheus Pereira da Silva (@omaatheus), responsável funcional e técnico, aprovou expressamente a política abaixo em 05/12/2026. MVP-03A aprovada quanto à política apresentada, com compatibilidade arquitetural identificada por inspeção estática e formalização nesta revisão; compatibilidade em execução e produção não comprovada. Revisão cruzada de Pedro Hayashida (@Hayasshida) prevista, sem presumir seu aceite. A implementação e os testes pertencem à [MVP-03B, #71](https://github.com/korus-erp/korus-erp/issues/71). Esta atividade é exclusivamente documental e não atesta implementação ou homologação.

**Rastreabilidade:** RF-019; RNF-010, RNF-015, RNF-016 e RNF-017; preserva RF-023–026 e RN-023–025; P-06/DC-07 parcialmente resolvidas somente no recorte especificado. Os IDs locais LOGIN-RL-01-R01–R10 e LOGIN-RL-01-CA01–CA27 não renumeram o catálogo. Meios técnicos, confiança de IP e pendências: [Documento 03, §6.1](../arquitetura/03-arquitetura-tecnica-v1.4.md#61-login-rl-01--identidade-e-topologia-confiável-mvp-03a).

##### Regras aprovadas

- **LOGIN-RL-01-R01 — Limites:** aplicar cumulativamente e de forma independente as três dimensões abaixo, com autoridade final no backend. A requisição só é admitida se nenhuma dimensão aplicável estiver esgotada. A mesma política vale para SUPER_ADMIN, ADMINISTRADOR e OPERACIONAL, sem exceção por perfil, empresa, filial ou acesso direto à API.

  | Dimensão | Tentativas admitidas | Janela fixa |
  |---|---:|---|
  | IP confiável | 60 | 5 minutos |
  | Conta normalizada | 10 | 15 minutos |
  | IP + conta | 5 | 5 minutos |

- **LOGIN-RL-01-R02 — Admissão:** cada janela começa na primeira tentativa admitida daquela dimensão. Contabilizar atomicamente a tentativa nas três dimensões antes da busca de credenciais e de scrypt, inclusive para identificadores válidos sem conta existente. Concorrência não ultrapassa limites. Uma rejeição não consome admissão nem estende janelas; não executa scrypt. Exemplo: cinco admissões do mesmo par são permitidas; a sexta recebe 429 enquanto sua janela estiver ativa. Expiração libera novas admissões automaticamente, independentemente do expurgo físico.
- **LOGIN-RL-01-R03 — Sucesso e sessões:** sucesso reseta exclusivamente a conta e o par correspondente, preservando admissões posteriores à tentativa bem-sucedida, inclusive sob conclusões fora de ordem. Nunca resetar IP por sucesso. Rate limit não altera status cadastral, não revoga sessões existentes e não cria lockout permanente. Preservar sessão única e inatividade de 15 minutos. A invariante de reset está no Documento 03 §7.1.
- **LOGIN-RL-01-R04 — Identificação e privacidade:** usar HMAC-SHA256 da conta normalizada e do IP canonicalizado, com combinação derivada sem concatenação ambígua e espaços de chaves distintos por dimensão. Normalização corresponde à identidade vigente: `trim()` do e-mail, preservando comparação exata e caixa; não introduzir lowercase ou nova identidade. Canonicalizar IPv4/IPv6 equivalentes, inclusive IPv4 mapeado em IPv6. Segredo HMAC exclusivo, independente de sessões e da comunicação BFF. Contadores não persistem e-mail ou IP em texto puro, senhas, tokens ou segredos. HMAC produz dados pseudonimizados, não anonimização garantida.
- **LOGIN-RL-01-R05 — IP confiável:** API direta usa origem observada pela infraestrutura confiável; Nginx sanitiza/sobrescreve cabeçalhos e Fastify só é acessível pelos componentes autorizados. BFF obtém IP de fonte Vercel validada e o encaminha canonicalizado por HTTPS server-to-server, com segredo compartilhado conceitual `BFF_PROXY_SECRET`, privado e sem prefixo `NEXT_PUBLIC_`. Backend autentica BFF antes de confiar no IP. Não repassar cabeçalhos reservados do navegador, aceitar IP arbitrário ou recorrer silenciosamente ao IP compartilhado da Vercel. BFF que se apresente sem autenticação válida é rejeitado. Mesma origem e conta via BFF/API direta convergem às mesmas chaves. Contrato para IP ausente/inválido ou topologia não verificável ainda depende de deliberação conforme Documento 03 §6.1.
- **LOGIN-RL-01-R06 — Limite atingido:** HTTP 429, `Retry-After` em segundos inteiros arredondados para cima até a liberação de todas as restrições aplicáveis e `Cache-Control: no-store`. Mensagem pública exata: **"Muitas tentativas de acesso. Tente novamente mais tarde."** Preservar envelope `{ statusCode, code, message, requestId }`; não revelar existência de conta, perfil, empresa, filial, dimensão bloqueadora ou valores internos. O prazo é uma fotografia das restrições atuais, não reserva uma admissão futura.
- **LOGIN-RL-01-R07 — Indisponibilidade:** se não for possível verificar ou persistir admissão, fail-closed: não autenticar; retornar HTTP 503 e `Retry-After: 30`, sem detalhes PostgreSQL ou contingência em memória. A extensão do serializador HTTP e do BFF será feita na #71 (Documento 03 §10.1).
- **LOGIN-RL-01-R08 — Experiência:** BFF preserva 429, 503, `Retry-After` e `Cache-Control` pertinentes, sem converter 429 em 401 ou erro genérico indistinguível. Sem retentativa automática que consuma admissões. Formulário explica restrição temporária e tempo restante quando disponível, preserva valores e evita duplicidade. Bloqueio visual é conveniência; backend continua autoritativo após recarregar/manipular interface. Login, logout e troca de filial não emitem toasts: feedback permanece no formulário, conforme [notificações](toast-notifications.md).
- **LOGIN-RL-01-R09 — Persistência e retenção:** PostgreSQL 18 compartilhado, estrutura dedicada ao login, compartilhada entre instâncias e persistente após reinício. Sem Redis, serviço externo ou limitador exclusivamente em memória. Reter contadores expirados por 24 horas após expiração; expurgar a cada 1 hora em lotes controlados, recuperáveis e seguros entre instâncias. Expiração lógica independe de expurgo. Telemetria técnica inicial por 30 dias, armazenamento principal PostgreSQL, priorizando agregados sem identificadores de alta cardinalidade. Observar tentativas, sucessos, falhas, 429/503, falhas da comunicação confiável, latência, expurgo e crescimento da tabela, sem dados pessoais em texto puro ou segredos. Não encerrar P-01/DC-08 nem declarar validação jurídica da auditoria definitiva.
- **LOGIN-RL-01-R10 — Riscos e limites:** permanece risco de terceiros causarem indisponibilidade temporária a conta conhecida e de usuários legítimos compartilharem cota de IP. Rotação IPv6 e ataques distribuídos por IPs e contas diferentes podem contornar as dimensões individuais e sobrecarregar login/banco; a política não define teto global nem garante crescimento máximo da tabela. Limite adicional por prefixo IPv6, proteção global, parâmetros Nginx e medidas adicionais exigem aprovação própria. Rotação do segredo HMAC afeta contadores ativos e exige plano (Documento 03 §11.1), sem reset silencioso aprovado.

**Complemento aprovado na solicitação de implementação MVP-03B (#71), 11/12/2026:** origem confiável disponível permite admissão; cabeçalhos arbitrários no acesso direto são ignorados; requisição que reivindica ser BFF sem autenticação válida recebe 403 neutro; IP confiável ausente/inválido por falha de infraestrutura e persistência indisponível recebem 503 com `Retry-After: 30`; limite atingido recebe 429. Respostas de erro do login são `no-store`. Sem fallback para IP declarado, valor fixo, origem compartilhada da Vercel ou autenticação sem limite. Configuração obrigatória ausente/inválida falha de forma segura. Este complemento resolve somente o contrato antes pendente em R05; não comprova a topologia de produção nem encerra P-06/DC-07. Implementação e evidências locais: [contrato de autenticação](../../backend/src/auth/AUTENTICACAO.md#implementação-mvp-03b--issue-71-11122026).

**Revisão de desenvolvimento local isolado autorizada em 12/12/2026 (#71 / MVP-03B):** Matheus Pereira da Silva (@omaatheus) autorizou a introdução da configuração privada de servidor `LOGIN_RATE_LIMIT_ENABLED` exclusivamente para permitir o desenvolvimento local cotidiano pelo Next.js (`http://localhost:3000/login`) sem proxy reverso independente ou scripts externos. A proteção permanece **habilitada por padrão** (`true` quando omitida) e **obrigatoriamente ativa** em testes da política de segurança, ambientes compartilhados, homologação e produção. O valor `false` somente é aceito quando o servidor comprova cumulativamente ambiente de execução local não gerenciado (sem depender apenas de `NODE_ENV`), ausência de configurações de proxy/ingresso/cookies HTTPS, banco PostgreSQL local de desenvolvimento (`korus_dev` em loopback) e origens/serviços HTTP exclusivamente locais em loopback; configurações incompatíveis são rejeitadas. Nenhum parâmetro HTTP, cabeçalho, cookie ou dado do navegador pode controlar essa política nem desativá-la por requisição, e nenhum endereço IP fictício é inventado. Permanecem integrais a verificação `scrypt`, sessões opacas únicas, inatividade de 15 minutos, cookies protegidos, Origin/CSRF, autorização, auditoria e RLS `ENABLE`/`FORCE`. P-06 e DC-07 não são encerradas integralmente.

##### Critérios obrigatórios da MVP-03B — ainda não executados

Executar com PostgreSQL real descartável, migrations e credenciais restritas de runtime, integração HTTP NestJS/Fastify e BFF Next.js, além dos testes unitários e de formulário pertinentes. Nenhum ataque, força bruta ou carga em produção é autorizado por esta atividade.

| ID | Evidência exigida | Regras |
|---|---|---|
| LOGIN-RL-01-CA01 | Esgotamento por IP com pares distintos; 60 admissões e rejeição da seguinte na janela ativa. | R01–R02 |
| LOGIN-RL-01-CA02 | Esgotamento por conta com IPs distintos; 10 admissões e rejeição da seguinte. | R01–R02 |
| LOGIN-RL-01-CA03 | Cinco admissões por par; sexta rejeitada. | R01–R02 |
| LOGIN-RL-01-CA04 | Ataque distribuído à mesma conta respeita a cota compartilhada. | R01–R02 |
| LOGIN-RL-01-CA05 | Usuários legítimos no mesmo IP têm cotas de conta/par independentes, sob o teto comum de IP. | R01–R03 |
| LOGIN-RL-01-CA06 | API direta e BFF usam os mesmos contadores para a mesma origem e conta. | R04–R05 |
| LOGIN-RL-01-CA07 | Cabeçalhos de IP forjados/duplicados e cadeias manipuladas não mudam a origem confiável. | R05 |
| LOGIN-RL-01-CA08 | Comunicação que se apresente como BFF sem autenticação válida é rejeitada antes da autenticação do usuário. | R05 |
| LOGIN-RL-01-CA09 | Formas equivalentes IPv4, IPv6 e IPv4 mapeado produzem a mesma identidade de IP; caixa do e-mail segue a autenticação. | R04 |
| LOGIN-RL-01-CA10 | Admissões simultâneas nas três dimensões não ultrapassam limites nem deixam consumo parcial em rejeição. | R01–R02 |
| LOGIN-RL-01-CA11 | Reinicialização preserva contadores ativos. | R09 |
| LOGIN-RL-01-CA12 | Múltiplas instâncias compartilham cotas e relógio autoritativo. | R09 |
| LOGIN-RL-01-CA13 | Sucesso reseta conta/par até sua admissão; admissões posteriores e nova geração de janela sobrevivem, inclusive com sucessos fora de ordem. | R03 |
| LOGIN-RL-01-CA14 | Sucesso nunca reseta o contador de IP. | R03 |
| LOGIN-RL-01-CA15 | Expiração automática funciona com expurgo parado, inclusive no instante limite. | R02, R09 |
| LOGIN-RL-01-CA16 | Rejeições repetidas não prolongam janela nem criam novas admissões. | R02 |
| LOGIN-RL-01-CA17 | Backend e BFF preservam 429, mensagem, envelope, `no-store` e `Retry-After` pelo maior prazo aplicável; formulário informa tempo sem toast ou retentativa automática. | R06, R08 |
| LOGIN-RL-01-CA18 | Falha de verificação/gravação/commit da admissão impede login/scrypt e propaga 503 com `Retry-After: 30` e resposta não cacheável. | R07–R08 |
| LOGIN-RL-01-CA19 | Contas existentes, inexistentes, desativadas e bloqueadas não se distinguem por erro público; analisar tempos e contenção em ambiente controlado sem alegar tempo constante a priori. | R02, R06 |
| LOGIN-RL-01-CA20 | Respostas, contadores, telemetria e logs não expõem segredos, e-mails/IPs em texto puro ou dados pessoais desnecessários; validar retenções técnicas. | R04, R09 |
| LOGIN-RL-01-CA21 | Tentativas bloqueadas não buscam credenciais nem executam scrypt. | R02 |
| LOGIN-RL-01-CA22 | Rate limit não revoga sessões existentes nem muda estado/habilitação. | R03 |
| LOGIN-RL-01-CA23 | Sessão única, revogações vigentes e inatividade de 15 minutos permanecem corretas. | R03 |
| LOGIN-RL-01-CA24 | Expurgo em lotes é recuperável após queda, não apaga janela ativa e é seguro com múltiplas instâncias/admissão/reset concorrentes. | R09 |
| LOGIN-RL-01-CA25 | Runtime só executa operações pré-autenticação restritas; acesso direto indevido é negado; isolamento operacional ENABLE/FORCE RLS permanece. | R05, R09 |
| LOGIN-RL-01-CA26 | Medir latência, locks, conexões, CPU/scrypt e crescimento no PostgreSQL sob carga controlada descartável; registrar limitações sem inventar teto global aprovado. | R09–R10 |
| LOGIN-RL-01-CA27 | IP ausente/inválido/topologia não verificável falha conforme contrato previamente deliberado, sem fallback para IP arbitrário ou chave compartilhada. | R05 |

### Domínio 03 — Super Admin

A consulta e alteração da configuração de módulos por empresa são exclusivas do Super Admin e seguem MOD-01-R04. O acesso limita-se à configuração e à auditoria administrativa autorizada.

#### Requisitos funcionais

- **RF-036** — Exibir dashboard administrativo real.
- **RF-037** — Contabilizar empresas cadastradas.
- **RF-038** — Contabilizar empresas ativas.
- **RF-039** — Contabilizar empresas bloqueadas.
- **RF-040** — Contabilizar usuários habilitados.
- **RF-041** — Contabilizar convites pendentes.

Complemento de escopo do responsável em 25/10/2026 (#61): disponibilizar configuração
SMTP global no Super Admin com os seis parâmetros de conexão/remetente existentes.
Todos os Super Admins autorizados podem cadastrar e alterar os valores em execução;
outros perfis não têm acesso. Os seis valores persistidos são criptografados,
a senha não é retornada pela API e alterações são auditadas sem segredos.
Esta extensão não implementa recuperação de senha ou múltiplos perfis SMTP.

Decisão do responsável na correção da revisão da Issue #61, em 27/10/2026:
permitir envio de e-mail de teste com a configuração já salva para um único
destinatário informado, mediante confirmação explícita do Super Admin. Aplicar
limites persistidos e compartilhados entre instâncias: uma tentativa por minuto
por Super Admin e dez por hora no total, incluindo tentativas com falha. Auditar
solicitação e resultado sem destinatário, conteúdo, credenciais ou resposta do
provedor. Confirmar aceite SMTP somente após sua confirmação e registro do
resultado; aceite não comprova entrega na caixa do destinatário.
- **RF-042** — Exibir contagem agregada de filiais ativas.
- **RF-043** — Cadastrar empresa com primeira filial.
- **RF-044** — Convidar primeiro administrador.
- **RF-045** — Listar e buscar empresas por cadastro.
- **RF-046** — Consultar cadastro administrativo de empresa.
- **RF-047** — Editar identidade e status de empresa.
- **RF-048** — Criar administradores adicionais.
- **RF-049** — Consultar usuários para administração.
- **RF-050** — Super Admin bloqueia e desbloqueia contas administrativas; o administrador da empresa bloqueia e desbloqueia operacionais no escopo definido em RN-028.
- **RF-051** — Bloquear e desbloquear empresas.

#### Regras de negócio

- **RN-041** — Dashboard não usa métricas operacionais de tenant.
- **RN-042** — Indicadores são derivados de dados reais.
- **RN-043** — Contagem de filiais é agregada.
- **RN-044** — Super Admin não vê cadastro individual de filiais.
- **RN-045** — Super Admin não vê vendas, estoque, clientes finais ou OS.
- **RN-046** — Cadastro de empresa cria primeira filial atomicamente.
- **RN-047** — Primeiro administrador é convidado.
- **RN-048** — Só Super Admin cria administradores adicionais.
- **RN-049** — Super Admin edita identidade e status da empresa.
- **RN-050** — Super Admin edita white-label conforme Domínio 05.
- **RN-051** — Os campos cadastrais da Empresa seguem a matriz de campos aprovada na seção 4.1; o Administrador da Empresa não edita razão social, nome fantasia, CNPJ ou status.
- **RN-052** — Super Admin pode bloquear e desbloquear contas administrativas. Bloqueio e desbloqueio de operacionais são exclusivos do administrador da empresa, conforme RN-028, inclusive em chamadas diretas à API.
- **RN-053** — Super Admin não edita dados operacionais de usuários.
- **RN-054** — Bloqueio de empresa revoga todas as sessões.
- **RN-055** — Desbloqueio não reativa contas individualmente desabilitadas.
- **RN-056** — Exclusão de filial pelo Super Admin permanece desabilitada.
- **RN-057** — Não presumir exclusão em cascata.
- **RN-058** — Auditar criação e alteração de empresas.
- **RN-059** — Auditar convites e bloqueios.

**Adendo aprovado na Sprint 02 (13/10/2026):** bloqueio e desbloqueio manuais de Empresa pelo Super Admin exigem justificativa textual de 10 a 500 pontos de código Unicode após remoção de espaços nas extremidades. O evento de auditoria registra a justificativa na mesma transação da alteração de status. A revogação de sessões no bloqueio permanece obrigatória.

**Ajuste autorizado pelo responsável em 08/11/2026:** a gestão de bloqueio e desbloqueio de operacionais passa do Super Admin para o administrador da empresa na filial selecionada (RN-017, RN-028 e RN-052). Mantêm-se os três perfis existentes e a consulta consolidada somente para leitura; não existe perfil separado de administrador de filial (RN-016).

#### Requisitos não funcionais

- **RNF-018** — Restringir ambiente à plataforma.
- **RNF-019** — Proteger dados cadastrais de empresas.
- **RNF-020** — Não retornar dados operacionais em APIs do Super Admin.
- **RNF-021** — Não revelar cadastro individual de filial.
- **RNF-022** — Calcular indicadores a partir de dados reais.
- **RNF-023** — Garantir atomicidade da criação inicial.
- **RNF-024** — Auditar operações administrativas.
- **RNF-025** — Revogar sessões imediatamente em bloqueio.
- **RNF-026** — Impedir acesso de empresa bloqueada.
- **RNF-027** — Restringir edição por campo.
- **RNF-028** — Impedir alterações de usuário fora das ações autorizadas.
- **RNF-029** — Testar isolamento de tenants.
- **RNF-030** — Evitar métricas fictícias.

#### Critérios de aceite

- **CA-19** — Dashboard usa somente dados administrativos reais.
- **CA-20** — Cadastro cria primeira filial.
- **CA-21** — Primeiro admin recebe convite.
- **CA-22** — Somente Super Admin cria admin adicional.
- **CA-23** — Super Admin edita somente campos permitidos.
- **CA-24** — Bloqueio de empresa revoga sessões.
- **CA-25** — Desbloqueio não restaura sessões.
- **CA-26** — Bloqueio de conta revoga acesso.
- **CA-27** — Não há acesso a dados operacionais.
- **CA-28** — Filiais aparecem apenas em agregado.

### Domínio 04 — Empresas e filiais

#### Requisitos funcionais

- **RF-052** — Consultar cadastro da própria empresa.
- **RF-053** — Editar campos cadastrais autorizados.
- **RF-054** — Consultar filiais ativas da empresa.
- **RF-055** — Criar filial.
- **RF-056** — Cadastrar identificação da filial.
- **RF-057** — Cadastrar CNPJ da filial.
- **RF-058** — Cadastrar endereço da filial.
- **RF-059** — Cadastrar contato da filial.
- **RF-060** — Editar filial ativa.
- **RF-061** — Inativar filial.
- **RF-062** — Reativar filial.
- **RF-063** — Impedir inativação da última filial ativa.
- **RF-064** — Congelar operações de filial inativa.
- **RF-065** — Restringir leitura direta de filial inativa.
- **RF-066** — Exibir indicadores de filiais ativas.
- **RF-067** — Filtrar indicadores por filial e período.

#### Regras de negócio

- **RN-060** — Administrador atua apenas na própria empresa.
- **RN-061** — Razão social, nome fantasia, CNPJ e status compõem a identidade cadastral da Empresa; são criados e administrados pelo Super Admin, com leitura permitida ao Administrador da Empresa e sem edição por este perfil.
- **RN-062** — Após o onboarding, nome, CNPJ, endereço, contato e estado de atividade da Filial são administrados pelo Administrador da Empresa, limitado à própria empresa; o Super Admin não administra filiais individualmente.
- **RN-063** — Primeira filial é automática.
- **RN-064** — Filial requer nome, CNPJ, endereço e contato.
- **RN-065** — CNPJ de filial é editável e não sincroniza automaticamente outros cadastros.
- **RN-066** — Administrador cria filiais adicionais.
- **RN-067** — Somente filial ativa permite operações ordinárias.
- **RN-068** — Inativação preserva dados e históricos.
- **RN-069** — Inativação não exige concluir todas as operações pendentes.
- **RN-070** — Pendências ficam congeladas salvo exceção de transferência.
- **RN-071** — Leitura direta de filial inativa fica bloqueada até reativação.
- **RN-072** — Usuários operacionais vinculados perdem acesso na inativação.
- **RN-073** — Reativação não restaura sessões antigas.
- **RN-074** — Pelo menos uma filial deve permanecer ativa.
- **RN-075** — Todas as filiais agrega apenas filiais ativas.
- **RN-076** — Indicadores permitem filial e período.
- **RN-077** — Empresa bloqueada impede acesso de seus usuários.
- **RN-078** — Super Admin não recebe cadastro individual de filial.
- **RN-079** — Exceção de transferência não concede acesso geral.
- **RN-080** — Não criar novas operações envolvendo filial inativa.
- **RN-081** — Auditar inativação e reativação.
- **RN-082** — Inativação concorrente não pode eliminar última filial ativa.
- **RN-083** — Reativação respeita estado da empresa.

#### Requisitos não funcionais

- **RNF-031** — Restringir dados ao tenant.
- **RNF-032** — Impedir acesso geral a filial inativa.
- **RNF-033** — Verificar última filial ativa em operação concorrente.
- **RNF-034** — Preservar dados históricos.
- **RNF-035** — Revogar sessões de operacionais da filial inativada.
- **RNF-036** — Aplicar filtros de indicadores no backend.
- **RNF-037** — Não misturar filiais ativas e inativas.
- **RNF-038** — Garantir transações de estado.
- **RNF-039** — Auditar mudança de estado.
- **RNF-040** — Não expor filiais ao Super Admin.
- **RNF-041** — Verificar autorização por campo.
- **RNF-042** — Proteger dados cadastrais.
- **RNF-043** — Manter integridade de CNPJ cadastrado.
- **RNF-044** — Rejeitar operações congeladas.

#### Critérios de aceite

- **CA-29** — Primeira filial é criada automaticamente.
- **CA-30** — Admin cria filial adicional.
- **CA-31** — Admin consulta e edita filial ativa.
- **CA-32** — Inativação congela operações salvo exceção.
- **CA-33** — Reativação restabelece elegibilidade sem sessões antigas.
- **CA-34** — Última filial ativa não pode ser inativada.
- **CA-35** — Indicadores incluem apenas filiais ativas.

### Domínio 05 — White-label

`WHITE_LABEL` é capacidade transversal por empresa. Aplicar MOD-01-R02, R05 e R06 à apresentação autenticada e aos documentos autorizados. O [contrato da #76](https://github.com/korus-erp/korus-erp/issues/76) resolve RN-094 × RNF-053 com a marca Korus no login e a marca da empresa a partir da primeira tela autenticada. A [#140](https://github.com/korus-erp/korus-erp/issues/140) implementa e verifica as superfícies do seu recorte.

#### Requisitos funcionais

- **RF-068** — Cadastrar identidade visual por empresa.
- **RF-069** — Carregar configuração existente.
- **RF-070** — Definir logo.
- **RF-071** — Definir cores.
- **RF-072** — Definir favicon.
- **RF-073** — Definir nome de exibição.
- **RF-074** — Configurar estilo de botões.
- **RF-075** — Configurar aparência de cabeçalho e navegação.
- **RF-076** — Configurar aparência de cards e formulários.
- **RF-077** — Pré-visualizar sem publicar.
- **RF-078** — Publicar configuração explicitamente.
- **RF-079** — Exibir a marca Korus durante o login.
- **RF-080** — Aplicar o tema publicado a partir da primeira tela autenticada da empresa, conforme a sessão e a habilitação aplicável.
- **RF-081** — Aplicar identidade em comprovantes e demais documentos não fiscais autorizados, incluindo OS, orçamento e romaneio quando disponíveis.
- **RF-082** — Aplicar identidade na página externa de autorização de OS após validar o link da proposta.
- **RF-083** — Aplicar identidade padrão Korus na ausência de configuração.

#### Regras de negócio

- **RN-084** — White-label pertence à empresa, não à filial.
- **RN-085** — Somente Super Admin consulta configuração de edição.
- **RN-086** — Somente Super Admin altera white-label.
- **RN-087** — Somente Super Admin publica.
- **RN-088** — Admin e operacional apenas visualizam tema publicado.
- **RN-089** — Preview não publica automaticamente.
- **RN-090** — Publicação é explícita.
- **RN-091** — Publicação substitui configuração ativa de modo consistente.
- **RN-092** — Tema altera apresentação, nunca autorização.
- **RN-093** — Logo e favicon são arquivos controlados.
- **RN-094** — O login apresenta a marca Korus. A identidade visual da empresa no sistema é derivada da empresa da sessão validada após a autenticação.
- **RN-095** — O e-mail é globalmente único para identificação de conta na autenticação. Seu preenchimento não revela empresa, perfil ou existência da conta antes da autenticação.
- **RN-096** — Conta Super Admin não se confunde com conta tenant.
- **RN-097** — Impressões e reimpressões não fiscais usam o tema publicado vigente autorizado. As regras de conteúdo e histórico do documento são preservadas. PDFs já exportados conservam a apresentação da geração original.
- **RN-098** — A página externa de autorização de OS usa o tema publicado vigente da empresa vinculada à proposta após a validação do link, dentro das autorizações da própria OS.
- **RN-099** — Tema padrão é Korus.
- **RN-100** — Filiais compartilham identidade da empresa.

#### Requisitos não funcionais

- **RNF-045** — Proteger upload de arquivos.
- **RNF-046** — Isolar configurações entre empresas.
- **RNF-047** — Garantir publicação atômica.
- **RNF-048** — Evitar vazamento por preview.
- **RNF-049** — Preservar funcionamento com tema padrão.
- **RNF-050** — Manter acessibilidade visual.
- **RNF-051** — Não alterar regras de negócio por tema.
- **RNF-052** — Preservar a neutralidade da interface e das respostas no pré-login quanto à empresa e ao perfil vinculados à conta.
- **RNF-053** — Evitar enumeração de e-mail.
- **RNF-054** — Carregar tema sem exposição de segredo.
- **RNF-055** — Auditar alterações e publicações.
- **RNF-056** — Testar aplicação consistente nas interfaces.

#### Critérios de aceite

- **CA-36** — Super Admin edita e publica.
- **CA-37** — Admin não edita tema.
- **CA-38** — Preview não muda produção.
- **CA-39** — Publicação aplica tema.
- **CA-40** — A marca Korus permanece durante o login. Ao informar e-mails de conta de empresa, Super Admin ou conta inexistente, a apresentação e as respostas anteriores à autenticação não revelam vínculo, perfil ou existência da conta.
- **CA-41** — Sistema autenticado exibe identidade.
- **CA-42** — Comprovantes usam identidade.
- **CA-43** — Página externa OS usa identidade.
- **CA-44** — Tema padrão funciona sem personalização.

#### Recorte aprovado na #76

- **Personalização.** Nome de exibição em texto simples de até 80 caracteres, logo, favicon, cores primária e secundária, cabeçalho e navegação com fundo padrão ou cor secundária, botões, cards e formulários com cantos padrão ou retos. Texto, interação e foco usam cores derivadas pelo sistema. Erro, alerta e sucesso mantêm os estilos do produto. A publicação exige WCAG 2.2 AA nas combinações aplicáveis, com contraste mínimo de 4,5:1 para texto comum, 3:1 para texto grande e 3:1 para informações visuais necessárias à identificação de controles e estados. Preservar teclado, foco visível, semântica e estrutura.
- **Mídia.** Aceitar logo PNG ou WebP estático, até 2 MiB e 2.048 pixels por eixo, e favicon PNG quadrado, de 32 a 512 pixels por lado e até 256 KiB. Validar tipo real, dimensões e integridade no servidor, recodificar a imagem e remover metadados antes de armazenar.
- **Edição e publicação.** Cada empresa tem um rascunho e uma versão publicada vigente quando houver publicação. O Super Admin pode pré-visualizar o rascunho de forma isolada e publicar diretamente. Uma edição concorrente torna a revisão anterior desatualizada. O servidor valida o rascunho e seus ativos e grava publicação e auditoria em conjunto. Em caso de falha, a versão publicada anterior permanece em uso.
- **Habilitação.** Com o módulo desabilitado, o Super Admin pode consultar a configuração. Edição, upload, prévia e publicação ficam suspensos, com preservação do rascunho e da publicação. No ambiente autenticado e nas impressões por ele iniciadas, a habilitação vem da fotografia modular da sessão. Uma sessão habilitada usa a versão publicada vigente ao recarregar a página. A página externa de autorização de OS consulta a configuração atual após validar o link. Onde a desativação se aplica, usar a marca Korus. A reativação volta a apresentar a última versão publicada quando a superfície estiver autorizada e o tema e seus ativos estiverem válidos.

### Domínio 06 — Produtos e categorias

`CATALOGO` é universal e segue MOD-01-R09. Categorias continuam no escopo da empresa e produtos no da filial. Extensões exigem requisito próprio e a identificação física preserva a DC-01.

#### Requisitos funcionais

- **RF-084** — Cadastrar categorias pela administração.
- **RF-085** — Editar categorias autorizadas.
- **RF-086** — Listar categorias da empresa.
- **RF-087** — Selecionar categoria no produto.
- **RF-088** — Cadastrar produto em filial.
- **RF-089** — Editar produto em filial.
- **RF-090** — Registrar nome do produto.
- **RF-091** — Registrar preço de venda.
- **RF-092** — Registrar custo opcional.
- **RF-093** — Registrar atributos opcionais de aparelho.
- **RF-094** — Registrar unidades físicas individualizadas.
- **RF-095** — Registrar código de barras existente.
- **RF-096** — Consultar e buscar produtos por filial.
- **RF-097** — Efetuar exclusão lógica de produto.

#### Regras de negócio

- **RN-101** — Produto pertence a uma filial.
- **RN-102** — Catálogos de filiais são independentes.
- **RN-103** — Produtos equivalentes podem ter preços distintos.
- **RN-104** — Categorias são definidas pelo administrador.
- **RN-105** — Não há categorias obrigatórias pré-codificadas.
- **RN-106** — Todo produto exige categoria.
- **RN-107** — Todo produto exige nome.
- **RN-108** — Preço de venda é obrigatório.
- **RN-109** — Custo é opcional.
- **RN-110** — Celular admite marca/modelo/cor/armazenamento.
- **RN-111** — Celular admite condição novo/usado e bateria.
- **RN-112** — IMEI e garantia são opcionais quando aplicáveis.
- **RN-113** — Unidade física pode ser individualizada.
- **RN-114** — Código de barras existente pode ser registrado/lido.
- **RN-115** — Geração e impressão de código de barras estão fora do MVP.
- **RN-116** — Não calcular lucro, margem ou comissão.
- **RN-117** — Exclusão é lógica e preserva histórico.
- **RN-118** — Não excluir produto com estoque positivo.
- **RN-119** — Não excluir produto com unidade física pendente; Transferência pode criar produto no destino; Produto criado no destino tem cadastro independente.

#### Requisitos não funcionais

- **RNF-057** — Isolar catálogo por empresa e filial.
- **RNF-058** — Validar campos obrigatórios no backend.
- **RNF-059** — Preservar preços independentes.
- **RNF-060** — Preservar histórico na exclusão lógica.
- **RNF-061** — Proteger identificadores de unidade física.
- **RNF-062** — Evitar duplicidade indevida de unidade.
- **RNF-063** — Restringir edição por perfil.
- **RNF-064** — Garantir consistência com estoque.
- **RNF-065** — Buscar sem cruzar tenants.
- **RNF-066** — Validar categoria pertencente à empresa.
- **RNF-067** — Evitar dependência de categorias fixas.

#### Critérios de aceite

- **CA-45** — Admin cria categoria.
- **CA-46** — Operacional seleciona categoria existente.
- **CA-47** — Produto exige nome/categoria/preço.
- **CA-48** — Atributos de aparelho são opcionais.
- **CA-49** — Preço independe entre filiais.
- **CA-50** — Código existente pode ser lido.
- **CA-51** — Exclusão lógica preserva histórico.

### Domínio 07 — Estoque e transferências

`ESTOQUE` requer `CATALOGO`. A habilitação condiciona a superfície externa conforme MOD-01-R06 e R08. Permanecem os contratos de estoque, LF-01, RC-01 e a exceção específica de transferência preexistente (RN-245–246), com os respectivos controles de acesso.

#### Requisitos funcionais

- **RF-098** — Consultar estoque por filial/produto.
- **RF-099** — Registrar entrada manual.
- **RF-100** — Registrar saída manual.
- **RF-101** — Registrar ajuste com justificativa.
- **RF-102** — Registrar movimentos de estoque.
- **RF-103** — Controlar unidade física individual.
- **RF-104** — Controlar estoque próprio na loja.
- **RF-105** — Controlar estoque próprio em terceiros.
- **RF-106** — Iniciar transferência entre filiais da empresa.
- **RF-107** — Enviar transferência e mover saldo para trânsito.
- **RF-108** — Consultar transferências pendentes.
- **RF-109** — Confirmar recebimento integral.
- **RF-110** — Recusar recebimento integral.
- **RF-111** — Submeter recusa à decisão do administrador.
- **RF-112** — Determinar retorno à origem.
- **RF-113** — Redirecionar a filial ativa.
- **RF-114** — Registrar recebimento efetivo sem duplicar saldo.
- **RF-115** — Criar produto independente no destino quando necessário.
- **RF-116** — Associar devolução de venda à movimentação.
- **RF-117** — Impedir exclusão de produto com estoque ou unidade pendente.

#### Regras de negócio

- **RN-120** — Estoque é associado a filial e produto.
- **RN-121** — Saldo não pode ficar negativo.
- **RN-122** — Entradas registram quantidade, origem, observação e custo conhecido.
- **RN-123** — Saídas e ajustes exigem rastreabilidade.
- **RN-124** — Movimento identifica origem/destino e operação vinculada.
- **RN-125** — Unidade física é rastreável individualmente.
- **RN-126** — Estoque próprio na loja difere de próprio em terceiro.
- **RN-127** — Bem de cliente em custódia só existe na OS.
- **RN-128** — Transferência ocorre somente dentro da empresa.
- **RN-129** — Envio deduz da origem e coloca em trânsito.
- **RN-130** — Em trânsito não está disponível para venda.
- **RN-131** — Destino confirma recebimento integralmente.
- **RN-132** — Destino pode recusar integralmente.
- **RN-133** — Não existe recebimento parcial no MVP.
- **RN-134** — Confirmação soma destino uma única vez.
- **RN-135** — Recusa mantém estoque em trânsito.
- **RN-136** — Administrador decide retorno ou redirecionamento.
- **RN-137** — Saldo retorna apenas no recebimento efetivo.
- **RN-138** — Redirecionamento exige filial ativa.
- **RN-139** — Destino pode receber cadastro independente de produto.
- **RN-140** — Transferência não sobrescreve preços do destino.
- **RN-141** — Exclusão lógica bloqueada com saldo positivo.
- **RN-142** — Exclusão bloqueada com unidade física não resolvida.
- **RN-143** — Devolução depende de condição verificada.
- **RN-144** — Nenhuma transferência nova envolve filial inativa.

#### Requisitos não funcionais

- **RNF-068** — Atualizar saldos atomicamente.
- **RNF-069** — Impedir saldo negativo sob concorrência.
- **RNF-070** — Evitar confirmação duplicada.
- **RNF-071** — Isolar transferência por empresa.
- **RNF-072** — Rastrear todos os movimentos.
- **RNF-073** — Preservar vínculo entre transferência e produto.
- **RNF-074** — Separar trânsito de saldo disponível.
- **RNF-075** — Validar estado antes de receber.
- **RNF-076** — Proteger operações contra repetição.
- **RNF-077** — Manter integridade de unidades físicas.
- **RNF-078** — Auditar movimentações.
- **RNF-079** — Impedir acesso indevido à filial inativa.
- **RNF-080** — Preservar saldo até recebimento efetivo.
- **RNF-081** — Verificar restrições de exclusão de produto.

#### Critérios de aceite

- **CA-52** — Entrada aumenta saldo uma vez.
- **CA-53** — Saída e ajuste não geram negativo.
- **CA-54** — Movimentos são rastreáveis.
- **CA-55** — Estoque próprio em terceiros fica separado.
- **CA-56** — Bem do cliente não entra no estoque.
- **CA-57** — Envio cria trânsito sem dupla contagem.
- **CA-58** — Confirmação integral soma uma vez.
- **CA-59** — Recusa integral mantém trânsito.
- **CA-60** — Admin resolve recusa.
- **CA-61** — Produto destino é independente; Devolução não disponibiliza automaticamente.

#### Adendo controlado DC-01 — unidades físicas e IMEI (23/10/2026)

Esta deliberação complementa, sem substituir ou renumerar, **RF-094**, **RF-103**, **RN-112**, **RN-113**, **RN-125**, **RNF-061**, **RNF-062** e **RNF-077**. Ela resolve a pendência **P-08** no alcance de identidade da unidade física, representação, validação e unicidade de IMEI. Não inclui estados, saldos, movimentações ou execução de transferências.

Convenções aprovadas:

- cada unidade física possui UUID interno globalmente único e estável;
- uma unidade aceita zero, um ou vários IMEIs;
- cada IMEI informado é uma string com exatamente 15 dígitos ASCII (`0` a `9`), preservando zeros iniciais;
- a normalização aplica `trim()` somente aos espaços externos; não remove separadores internos, completa zeros ou corrige dígitos;
- o dígito verificador é validado pelo algoritmo de Luhn, sem que essa validação comprove autenticidade, propriedade ou situação do aparelho;
- IMEI é opcional: a propriedade pode ser omitida ou informada como lista vazia `[]`; `null` explícito é rejeitado no contrato HTTP;
- o IMEI normalizado é único globalmente no PostgreSQL, inclusive entre tenants e sob inserções concorrentes;
- colisões de IMEI produzem resposta neutra, sem revelar tenant, unidade ou dados do registro existente;
- transferências futuras devem preservar o UUID e a identidade da unidade física.

| Item preservado | Rastreabilidade da complementação |
|---|---|
| RF-094 e RF-103 | A unidade física é registrada individualmente por UUID estável e pode receber zero, um ou vários IMEIs. |
| RN-112 e RN-113 | A ausência de IMEI é representada por omissão ou `[]`; quando presente, cada valor segue o contrato aprovado. |
| RN-125 | O UUID preserva a identidade da unidade em transferências futuras. |
| RNF-061 | IMEI permanece string canônica, com zeros iniciais, e colisões não expõem dados de terceiros. |
| RNF-062 | A unicidade do IMEI normalizado é global e imposta pelo PostgreSQL também sob concorrência. |
| RNF-077 | Formato, Luhn, vínculos e persistência atômica devem ser reforçados nas fronteiras e no banco conforme a arquitetura vigente. |

#### Adendo LF-01 — locais físicos de estoque (23/10/2026)

Decisões aceitas pela equipe na [issue #62](https://github.com/STATURETECH/LTD.2026.2.031/issues/62#issuecomment-6376550275), conforme confirmação explícita de Pedro. Este adendo concretiza o Documento 01, §10.3, e complementa RF-098–105, RN-120–127, RNF-068–069/072/076–079 e CA-52–56, sem renumerar requisitos existentes. Os IDs locais abaixo pertencem ao adendo LF-01.

##### Requisitos e regras aprovados

- **LF-01-R01 — Cadastro:** locais independentes, sem hierarquia, pertencem a uma única empresa/filial. Código obrigatório e imutável, único por filial inclusive entre locais inativos, com 1–30 caracteres; converter letras para maiúsculas e aceitar apenas letras ASCII, números, hífen e sublinhado. Descrição obrigatória de 1–120 caracteres após remoção de espaços externos, editável e sem unicidade. Não transferir local para outra filial nem excluir fisicamente.
- **LF-01-R02 — Permissões:** administrador gerencia locais na filial ativa selecionada; operacional somente consulta e utiliza locais nas operações autorizadas da filial vinculada. Super Admin não acessa locais, saldos ou auditoria operacional. Validar escopo no backend também em buscas, filtros e contagens.
- **LF-01-R03 — Saldo:** controlar quantidades por produto e local para estoque próprio na loja; um produto pode ocupar vários locais. A soma dos saldos por local corresponde ao total de estoque próprio na loja da filial/produto. Estoque próprio em terceiros permanece separado e sem local interno; custódia de cliente continua restrita à OS.
- **LF-01-R04 — Local obrigatório:** operações de estoque próprio na loja exigem local ativo: destino físico na entrada, origem física na saída e local afetado no ajuste. Identificadores de local são distintos dos textos operacionais de origem/destino. Ajustes mantêm a justificativa exigida por RF-101.
- **LF-01-R05 — Movimentação entre locais:** exigir locais ativos e distintos, mesmo produto, empresa e filial e quantidade positiva; para produtos individualizados selecionar as unidades específicas, cuja contagem corresponde à quantidade. Debitar origem e creditar destino sem alterar classificação, custo ou total da filial. Rejeitar insuficiência na origem mesmo quando houver saldo suficiente em outros locais. Envio/recebimento de terceiros e transferências entre filiais não são movimentações entre locais.
- **LF-01-R06 — Não alocado:** criar automaticamente um local ativo “Não alocado” em cada filial, protegido contra renomeação e inativação. Aceitar escolha explícita em novas entradas, sem seleção silenciosa na interface. Na implantação, alocar nele os saldos existentes de estoque próprio na loja, preservando totais, com auditoria da alocação inicial e sem gerar entrada fictícia.
- **LF-01-R07 — Histórico:** preservar movimentos anteriores sem inventar localização; exibir “Local não registrado” quando ausente. Movimentos vinculados a local exibem sua descrição atual; alterações cadastrais guardam valores anteriores e novos na auditoria. Não alterar nem apagar movimentos registrados.
- **LF-01-R08 — Correção:** registrar nova movimentação corretiva com referência ao movimento original e justificativa obrigatória de 1–500 caracteres após remoção de espaços externos. Respeitar o saldo atual e as demais validações, sem edição do evento original. Movimentação normal entre locais tem observação opcional e não exige justificativa.
- **LF-01-R09 — Inativação:** permitir somente quando todos os produtos tiverem saldo zero no local; preservar histórico. Local inativo não aceita novas operações; administrador pode reativá-lo. Serializar a validação com operações concorrentes para impedir saldo em local inativado.
- **LF-01-R10 — Unidades:** cada unidade em estoque próprio na loja pertence a exatamente um local. Quantidade, unidades, saldos e movimento devem permanecer coerentes e rastreáveis; não criar unidades ou associá-las ao estoque por suposição. Produto individualizado com divergência permanece impedido de movimentar até reconciliação explícita e auditada, de responsabilidade da #55.
- **LF-01-R11 — Atomicidade:** movimentação, saldos, unidades envolvidas e auditoria persistem na mesma transação autorizada; falhas revertem todos os efeitos. Repetição não duplica efeitos e concorrência não produz saldo negativo por local. Preservar RLS com credencial runtime e integridade dos vínculos de empresa/filial/produto/local/unidade.
- **LF-01-R12 — Interface:** listar locais com pesquisa por código/descrição e filtro ativo/inativo; cadastrar, editar descrição, confirmar inativação/reativação; consultar produtos e quantidades por local; oferecer movimentação entre locais e correção. Histórico filtrável por produto/local mostra origem, destino, quantidade, responsável, data/hora e referência de correção. Incorporar seleção explícita de local nos formulários gerais. Aplicar acessibilidade, estados de carregamento/vazio/erro/sucesso, preservação dos valores após erros recuperáveis e prevenção de envio duplicado.

##### Divisão de trabalho e reconciliação

**Complementação confirmada por Pedro em 23/10/2026 durante a implementação:** cada produto possui modo de controle explícito `QUANTIDADE` ou `UNIDADES`, obrigatório no cadastro e imutável nesta entrega. Na migração, produtos com unidades já cadastradas são classificados como `UNIDADES`; os demais, como `QUANTIDADE`. A classificação não confirma a composição do estoque: produtos `UNIDADES` não aceitam comandos somente por quantidade até a integração/reconciliação da #55. Produtos `QUANTIDADE` não aceitam cadastro de unidades pela API. A operação por unidades exige o fluxo composto aprovado, não uma troca implícita de modo.

- **#62:** cadastro e gestão de locais no backend/frontend; saldo por local; operação e interface de movimentação entre locais e correção; contratos e migração dos saldos existentes.
- **#55:** integração transacional entre unidades, locais e saldos e implementação/validação do procedimento RC-01 abaixo. Sua definição documental não conclui a integração de produtos individualizados.
- **#57:** seleção de locais nos formulários gerais de entrada/saída/ajuste, filtros e apresentação de locais nas consultas gerais de estoque.

Manter responsáveis atuais e coordenar contratos e migrações. A conclusão integrada exige as três entregas. A alocação inicial de quantidades em “Não alocado” não comprova correspondência entre unidades e saldo.

##### Critérios de aceite adicionais

| ID | Verificação exigida | Regras |
|---|---|---|
| LF-01-CA01 | Código duplicado na mesma filial, inclusive de local inativo, é rejeitado; edição de código é rejeitada; descrições repetidas e sua edição são aceitas. | R01 |
| LF-01-CA02 | Administrador gerencia somente no escopo autorizado; operacional não cadastra/edita/inativa; outra empresa/filial e Super Admin não obtêm acesso indevido, inclusive por manipulação de IDs. | R01–R02, R11 |
| LF-01-CA03 | Com 6 unidades no depósito e 4 no balcão, saída de 5 pelo balcão é recusada; mover 1 do depósito ao balcão preserva total 10, permitindo depois a saída de 5. | R03–R05 |
| LF-01-CA04 | Entrada, saída e ajuste sem o local exigido são rejeitados; textos de origem/destino não substituem a localização; estoque em terceiros continua separado. | R03–R05 |
| LF-01-CA05 | Implantação preserva totais e cria alocação auditável em “Não alocado”, sem entrada fictícia ou duplicação na retomada; movimentos antigos permanecem sem local. | R06–R07, R11 |
| LF-01-CA06 | “Não alocado” não pode ser renomeado/inativado; local comum com saldo não é inativado; vazio pode ser inativado e reativado, sem perda de histórico. | R06, R09 |
| LF-01-CA07 | Correção gera novo movimento referenciado e justificado; original permanece imutável; saldo insuficiente impede a correção. Histórico mostra descrição atual e auditoria preserva a alteração. | R07–R08 |
| LF-01-CA08 | Unidades selecionadas pertencem ao produto/local/filial autorizados e correspondem à quantidade; unidade não pode ocupar dois locais; divergência impede movimentação sem fabricar unidades ou vínculos. | R05, R10–R11 |
| LF-01-CA09 | Repetições, saídas simultâneas, movimentações em sentidos opostos e inativação concorrente preservam saldos, unidades e auditoria; falha em qualquer etapa reverte os efeitos. | R09–R11 |
| LF-01-CA10 | Interface executa os fluxos com API e persistência reais, filtros, teclado e feedback; erros preservam os dados e não confirmam operação parcial. | R12 |

#### Adendo RC-01 — reconciliação de unidades e saldos na #55 (23/10/2026)

Complementação solicitada e confirmada por Pedro após LF-01: somente administrador confirma; a contagem física orienta os cadastros e ajustes explícitos; unidade não encontrada preserva identidade/histórico, mas não integra o estoque atual nem recebe local fictício. Este adendo resolve P-11 no alcance de estoque próprio na loja, sem definir estados de vendas, OS, trânsito ou envio/recebimento de terceiros.

##### Procedimento funcional

1. **RC-01-R01 — Diagnóstico e permissão:** identificar divergências entre saldo de estoque próprio na loja, distribuição por local e unidades físicas que efetivamente integram esse estoque. Impedir as movimentações ordinárias do produto individualizado divergente, sem bloquear consultas nem a própria reconciliação. Somente administrador da empresa confirma a reconciliação na filial ativa selecionada; operacional apenas consulta no seu escopo; Super Admin não acessa esse fluxo.
2. **RC-01-R02 — Conferência:** apresentar saldos por local e unidades conhecidas no escopo autorizado. Administrador informa a contagem física por local ativo, seleciona explicitamente as unidades encontradas, identifica as não encontradas e informa justificativa não vazia de até 500 caracteres após remoção de espaços externos. Cada unidade encontrada corresponde a uma unidade da contagem e a exatamente um local. Não distribuir unidades automaticamente a partir de quantidade ou ordem de cadastro.
3. **RC-01-R03 — Cadastro e identidade:** quando houver aparelho encontrado ainda sem unidade cadastrada, cadastrar explicitamente sua unidade e os IMEIs conhecidos, conforme DC-01. IMEI continua opcional, mas ausência de IMEI não autoriza criar unidades fictícias apenas para atingir uma quantidade. Reutilizar a identidade da unidade já cadastrada quando encontrada; não duplicar UUID, reaproveitar IMEI de outra unidade nem reassociar produto/empresa/filial implicitamente. Unidade de outro produto/escopo é rejeitada; não reclassificar estoque em terceiros por este fluxo.
4. **RC-01-R04 — Resultado e diferença:** administrador revisa e confirma a distribuição completa de unidades do estoque próprio na loja do produto. O total final é a soma das contagens físicas confirmadas e deve coincidir com as unidades explicitamente encontradas/cadastradas, globalmente e por local. Aplicar ajuste justificado somente para a diferença entre saldo anterior e contagem confirmada, com indicação do sentido. Se o saldo já estiver correto, cadastrar/vincular unidades não gera entrada ou ajuste adicional; a reconciliação e as mudanças de localização continuam auditadas. Realocações de quantidades existentes devem ser rastreáveis sem modificar o total.
5. **RC-01-R05 — Unidade não encontrada:** preservar unidade, IMEIs e histórico e registrar explicitamente que ela não integra o estoque atual. Não atribuir local físico nem classificar como terceiro, venda, perda ou trânsito por inferência. A referência histórica ao último local não equivale a localização atual. Se sua ausência afetar o saldo, o ajuste correspondente integra o resultado confirmado; não apagar nem reutilizar sua identidade.
6. **RC-01-R06 — Confirmação segura:** confirmação explícita apresenta antes/depois, unidades incluídas/não encontradas, distribuição por local e diferença de saldo. Revalidar autorização, filial/locais ativos e os dados conferidos na confirmação; alterações concorrentes tornam a conferência desatualizada e exigem nova revisão, sem sobrescrever movimentos ocorridos após a leitura. Cadastro de unidade, composição do estoque atual, saldos, movimentos necessários e auditoria persistem juntos; falha reverte tudo e mantém a divergência sem liberação parcial. Repetição da mesma confirmação não repete ajustes, unidades ou eventos.
7. **RC-01-R07 — Liberação e rastreabilidade:** permitir movimentações ordinárias somente quando a conferência confirmada comprovar saldo e unidades coerentes por local e no total. Registrar ator, data/hora, produto, empresa/filial, justificativa, diferenças anteriores/novas, UUIDs das unidades envolvidas e movimentos vinculados. Não copiar IMEIs completos para auditoria ou mensagens de erro. Quantidade zero é resultado válido de contagem, sem inventar unidade ou exigir movimento de quantidade zero.

##### Exemplos normativos

| Situação conferida | Resultado permitido |
|---|---|
| Saldo 5, três unidades cadastradas, cinco aparelhos encontrados | Identificar e cadastrar explicitamente as duas unidades faltantes, distribuir as cinco por local e manter saldo 5; sem nova entrada de 2. |
| Saldo 5, três unidades cadastradas, somente três aparelhos encontrados | Confirmar as três unidades e seus locais; ajuste justificado de redução de 2, resultando em saldo 3. |
| Saldo 3, três unidades cadastradas, quatro aparelhos encontrados | Identificar/cadastrar a quarta unidade e ajustar aumento de 1, resultando em saldo 4; não somar cadastro e ajuste como duas entradas. |
| Saldo 3, três unidades cadastradas, somente duas encontradas | Preservar a terceira unidade fora do estoque atual, sem localização fictícia, e ajustar redução de 1. |
| Saldo e unidades totais coincidem, mas localização ainda não foi conferida | Exigir atribuição explícita dos locais das unidades; igualdade numérica isolada não comprova correspondência. |
| Contagem zero, com saldo ou unidades anteriormente presentes | Confirmar redução aplicável e registrar unidades não encontradas fora do estoque atual, preservando identidades e histórico. |

##### Critérios de aceite da #55

- **RC-01-CA01:** operacional, Super Admin e administrador de outro escopo não confirmam reconciliação; consultas obedecem ao escopo autorizado.
- **RC-01-CA02:** executar os seis exemplos acima com persistência real, quantidades por local coerentes, identidade preservada e sem entrada duplicada.
- **RC-01-CA03:** rejeitar seleção repetida, unidade de outro produto/empresa/filial, local inativo/alheio e contagem sem correspondência explícita; IMEI segue DC-01 e erro neutro.
- **RC-01-CA04:** mudança concorrente de saldo, unidades, estado dos locais relevantes ou autorização impede confirmação desatualizada; exigir revisão dos dados afetados.
- **RC-01-CA05:** falha no cadastro, vínculo, saldo, movimento ou auditoria reverte todos os efeitos; repetição não duplica resultado; produto divergente não é liberado parcialmente.
- **RC-01-CA06:** auditoria identifica confirmação e diferenças sem IMEIs completos; histórico anterior não é reescrito e estoque em terceiros não é alterado pela reconciliação de loja.

O contrato, as permissões, o caso de uso e seus critérios pertencem à #55. O detalhamento visual da reconciliação deve ser coordenado sem redistribuir os responsáveis ou duplicar os formulários gerais da #57. Esta especificação não declara o fluxo implementado.

### Domínio 08 — Vendas e caixa

`VENDAS_CAIXA` é uma habilitação única, com dependências de Catálogo e Estoque. Clientes é integração opcional conforme MOD-01-R01. Com `CLIENTES` desabilitado, aplicar o gate à busca e ao cadastro de clientes inclusive no PDV, preservando os fluxos de venda sem identificação e os documentos próprios autorizados. Seguem vigentes VND-01–09, inclusive VND-03 e VND-04.

#### Requisitos funcionais

- **RF-118** — Iniciar venda e reservar itens.
- **RF-119** — Identificar vendedor.
- **RF-120** — Permitir identificação opcional do cliente da venda por CPF ou CNPJ no mesmo campo.
- **RF-121** — Adicionar produtos e quantidades.
- **RF-122** — Aplicar preços e ajustes.
- **RF-123** — Aceitar dinheiro.
- **RF-124** — Aceitar PIX manualmente confirmado.
- **RF-125** — Aceitar débito e crédito manualmente confirmados.
- **RF-126** — Registrar número de parcelas e total.
- **RF-127** — Aceitar pagamento misto.
- **RF-128** — Calcular troco.
- **RF-129** — Solicitar aprovação de desconto excedente.
- **RF-130** — Aprovar ou rejeitar desconto na fila.
- **RF-131** — Selecionar caixa aberto para venda.
- **RF-132** — Permitir múltiplos caixas por filial.
- **RF-133** — Abrir caixa por administrador.
- **RF-134** — Registrar fundo e sangria.
- **RF-135** — Fechar caixa por administrador.
- **RF-136** — Contar valores por meio e registrar divergência.
- **RF-137** — Concluir venda e efetivar baixa.
- **RF-138** — Cancelar venda em andamento.
- **RF-139** — Expirar reserva abandonada.
- **RF-140** — Cancelar venda concluída com justificativa.
- **RF-141** — Registrar devolução integral ou parcial.
- **RF-142** — Inspecionar produto devolvido antes de reposição.
- **RF-143** — Emitir comprovante não fiscal white-label.

#### Regras de negócio

- **RN-145** — Venda pertence à filial ativa.
- **RN-146** — Vendedor é identificado.
- **RN-147** — A identificação do cliente é opcional em todas as etapas da venda, inclusive na conclusão. Quando informada, exige CPF ou CNPJ válido.
- **RN-148** — Nome.
- **RN-149** — Telefone do cliente não são obrigatórios na venda.
- **RN-150** — Busca por CPF ou CNPJ de cliente de venda é restrita ao tenant.
- **RN-151** — Reserva ocorre ao iniciar venda.
- **RN-152** — Reserva impede outras vendas do mesmo saldo.
- **RN-153** — Conclusão deduz estoque uma única vez.
- **RN-154** — Cancelamento em andamento libera reserva.
- **RN-155** — Expiração usa prazo configurado pelo administrador.
- **RN-156** — Expiração funciona mesmo com interface fechada.
- **RN-157** — Reserva expirada não pode concluir venda.
- **RN-158** — Caixas são independentes por filial.
- **RN-159** — Somente administrador abre caixa.
- **RN-160** — Somente administrador fecha caixa.
- **RN-161** — Operacional seleciona caixa aberto.
- **RN-162** — Movimentos financeiros vinculam-se ao caixa escolhido.
- **RN-163** — PIX e cartão são confirmados manualmente.
- **RN-164** — Parcelas registram número e total, sem contas a receber.
- **RN-165** — Pagamento misto admite meios aprovados.
- **RN-166** — Desconto/sobretaxa respeita limite configurado.
- **RN-167** — Excesso exige aprovação administrativa em fila.
- **RN-168** — Aprovação é vinculada à venda e valores.
- **RN-169** — Fundo e sangria exigem ator e motivo.
- **RN-170** — Fechamento registra contagem e diferença.
- **RN-171** — Cancelamento de venda concluída exige justificativa.
- **RN-172** — Devolução liga-se à venda original.
- **RN-173** — Devolução não excede itens vendidos.
- **RN-174** — Condição do item devolvido antecede reposição.
- **RN-175** — Comprovante não possui validade fiscal.

#### Requisitos não funcionais

- **RNF-082** — Reservas e baixas são transacionais.
- **RNF-083** — Impedir venda duplicada sob concorrência.
- **RNF-084** — Liberar reserva uma única vez.
- **RNF-085** — Expirar reserva no backend.
- **RNF-086** — Validar caixa aberto antes de concluir.
- **RNF-087** — Vincular movimentos ao caixa correto.
- **RNF-088** — Auditar aprovações e cancelamentos.
- **RNF-089** — Restringir CPF e CNPJ de clientes de vendas por tenant.
- **RNF-090** — Proteger dados pessoais de cliente.
- **RNF-091** — Não criar recebíveis de cartão.
- **RNF-092** — Preservar histórico de venda cancelada.
- **RNF-093** — Impedir devolução excessiva.
- **RNF-094** — Testar limites de desconto no servidor.
- **RNF-095** — Garantir integridade de fechamento.
- **RNF-096** — Separar receita de venda e serviço.
- **RNF-097** — Evitar confirmação dupla de pagamento.

#### Critérios de aceite

- **CA-62** — Perfis e caixa respeitam permissões.
- **CA-63** — Venda reserva e conclui estoque.
- **CA-64** — Meios de pagamento e troco funcionam.
- **CA-65** — Desconto excedente exige aprovação.
- **CA-66** — Admin fecha caixa com diferenças.
- **CA-67** — Cancelamento preserva histórico.
- **CA-68** — Devolução parcial/integral respeita quantidade.
- **CA-69** — Venda sem cliente conclui; identificação informada por CPF ou CNPJ válido permanece isolada por empresa.
- **CA-70** — Comprovante não fiscal emitido.
- **CA-71** — Consulta por filial e período funciona.
- **CA-72** — Cancelamento e expiração liberam uma vez.
- **CA-73** — Caixa é selecionado antes da venda.
- **CA-74** — Fila de desconto é auditada.

#### Adendo normativo VND-01–VND-09 — vendas e caixa (MVP-02, 05/12/2026)

Matheus Pereira da Silva (@omaatheus) aprovou expressamente as decisões funcionais VND-01 a VND-09 em 05/12/2026; a revisão cruzada de Pedro Hayashida (@Hayasshida) foi confirmada pelo responsável funcional nesta solicitação. O núcleo de vendas e caixa permanece neutro quanto ao segmento comercial, sem mudar o público-alvo nem ampliar formalmente o MVP. Este adendo detalha o Domínio 08 e prevalece nos pontos em que sua redação específica esclarece os requisitos resumidos acima; preserva os demais IDs e decisões. O Documento 03 v1.8 define as garantias técnicas. A aprovação é documental, sem código, migrações, testes de implementação ou homologação atestados.

##### 1. Aprovação, alcance e precedência

As decisões funcionais aprovadas são VND-01 a VND-09. Rotas auxiliares, nomes de campos/DTOs, ordenação técnica de resíduos e adaptação do executor automático são detalhamentos de compatibilidade que não constituem aprovações humanas independentes. As fontes preservadas são o Documento 01 v1.0, o Documento 02 v1.4, o Documento 03 v1.7, LF-01, RC-01, DC-01 e DC-03. A neutralidade comercial não altera a visão formal do produto ou o alcance do MVP; expansão comercial futura requer deliberação própria.

Ficam fora deste adendo: implementação de código ou migrations, emissão fiscal, gateway/TEF, recebíveis, comissões, lucro/margem, custeio contábil, compras, novos perfis, CRM completo, módulo geral de avarias, infraestrutura externa obrigatória e funcionalidades de outros segmentos não aprovadas.

##### 2. Princípios de neutralidade comercial

- A entidade de venda referencia produtos genéricos, sem categorias fixas ou condicionais por nome de categoria, marca ou tipo de estabelecimento.
- Produtos com controle QUANTIDADE são movimentados por quantidade inteira positiva; produtos UNIDADES exigem identificação individual explícita, independentemente do segmento.
- IMEI é um identificador opcional da unidade física conforme DC-01; não é requisito genérico de venda, nem representa a identidade primária da unidade. Dois IMEIs associados à mesma unidade não podem produzir duas reservas. Código de barras existente pode ser usado para busca; não criar geração de códigos nesta entrega.
- O núcleo não depende da OS, não duplica catálogo, estoque, cliente ou caixa quando já houver contratos reutilizáveis compatíveis e não pressupõe dados de aparelho. Vendas e OS compartilham serviços fundamentais, mantendo regras e lançamentos distintos.
- Não introduzir estoque fracionário, variantes de varejo, balanças, lotes, validade, fidelidade, integração fiscal ou um motor genérico de plugins apenas por possibilidade futura. A neutralidade é obtida pela separação de responsabilidades e uso dos conceitos existentes, não por abstrações preventivas.

##### 3. VND-01 e VND-09 — estados e reservas

###### 3.1. Estados persistidos da venda

| Estado | Semântica |
|---|---|
| EM_ANDAMENTO | Carrinho editável; reservas ativas quando houver itens |
| AGUARDANDO_APROVACAO_DESCONTO | Ajuste comercial exige decisão administrativa |
| CONCLUIDA | Estoque baixado e pagamentos registrados atomicamente |
| CANCELADA | Carrinho cancelado ou venda concluída integralmente estornada por cancelamento |
| EXPIRADA | Prazo de reserva encerrado sem conclusão |
| DEVOLVIDA_PARCIAL | Parte da quantidade vendida foi devolvida |
| DEVOLVIDA_INTEGRAL | Todas as quantidades vendidas foram devolvidas |

RESERVADA descreve a existência de reserva ativa; não é um estado adicional persistido da venda. A devolução financeira e a inspeção física são fatos distintos. Cancelamento, expiração e devolução integral são terminais para operações comerciais, sem impedir inspeção posterior de devolução registrada.

| Origem | Destino | Condição |
|---|---|---|
| Criação | EM_ANDAMENTO | Caixa aberto autorizado, vendedor autenticado |
| EM_ANDAMENTO | AGUARDANDO_APROVACAO_DESCONTO | Solicitação de ajuste excedente |
| AGUARDANDO_APROVACAO_DESCONTO | EM_ANDAMENTO | Aprovação, rejeição ou revisão do ajuste; rejeição não autoriza concluir com os valores rejeitados |
| EM_ANDAMENTO | CONCLUIDA | Versão válida, itens reservados, prazo vigente, documento válido quando houver cliente identificado, caixa aberto, ajuste permitido e pagamento integral (ou total zero autorizado) |
| EM_ANDAMENTO / AGUARDANDO_APROVACAO_DESCONTO | CANCELADA | Cancelamento autorizado; liberação das reservas |
| EM_ANDAMENTO / AGUARDANDO_APROVACAO_DESCONTO | EXPIRADA | Prazo vencido; liberação idempotente |
| CONCLUIDA | CANCELADA | Administrador, justificativa, sem devolução anterior, estorno integral e destinação dos itens |
| CONCLUIDA | DEVOLVIDA_PARCIAL / DEVOLVIDA_INTEGRAL | Devolução válida |
| DEVOLVIDA_PARCIAL | DEVOLVIDA_PARCIAL / DEVOLVIDA_INTEGRAL | Nova devolução dentro dos limites |

Nenhuma outra transição é permitida. A venda não pode ser reaberta. Nova tentativa cria nova venda. A consulta deve preservar a distinção entre cancelamento prévio à conclusão e cancelamento pós-conclusão mediante histórico, conclusão e movimentos originais.

###### 3.2. Estados e efeitos da reserva

ATIVA → CONSUMIDA, LIBERADA ou EXPIRADA. Os três destinos são terminais. Remoção/redução libera a quantidade correspondente; adição/aumento reserva exclusivamente o incremento autorizado. A representação física do fracionamento do registro deve preservar os eventos e efeitos anteriores. Não reutilizar reservas terminais.

Reserva identifica venda, item, produto, empresa, filial, local, quantidade e unidades específicas quando aplicável; mantém instantes de criação, expiração e resolução. Só estoque próprio na loja, produto elegível, local ativo e disponibilidade suficiente podem ser utilizados. Estoque em trânsito ou em terceiros não é vendável neste fluxo. Produtos UNIDADES precisam estar reconciliados, com unidades conferidas, compatíveis com produto e local e sem reserva ativa concorrente.

| Operação | Disponível agregado | Reservado agregado | Quantidade física local |
|---|---:|---:|---:|
| Reserva de q | −q | +q | sem alteração |
| Consumo de q | sem alteração | −q | −q |
| Liberação/expiração de q | +q | −q | sem alteração |
| Reposição apta de q | +q | sem alteração | +q |

Em cada local, físico = disponível + reservado; disponível local = físico menos reservas ativas do local. A soma dos saldos físicos locais corresponde a disponível + reservado da classificação PROPRIO_LOJA. A quantidade reservada agregada deve refletir reservas ativas persistidas. Nunca descontar duas vezes o mesmo saldo. Preservar as quantidades em trânsito separadas. SaldoLocal.quantidade permanece físico; representação do reservado local poderá ser derivada ou materializada, desde que a consistência e concorrência sejam demonstradas. Não alterar silenciosamente a semântica dos contratos existentes de saldo por local: suas consultas e consumidores precisam ser compatibilizados para retornar disponibilidade real e reservas.

Todas as saídas, ajustes, OS, transferências, movimentações internas, exclusões, reconciliações e mudanças de estado de local que possam afetar itens reservados devem respeitar a disponibilidade e os vínculos das unidades. A reserva não pode ser contornada por outro módulo. A inativação de local observa seu saldo físico, inclusive reservado. Não liberar estoque por mera desconexão do navegador.

###### 3.3. Expiração

- Prazo padrão 15 minutos; mínimo 5, máximo 120, em minutos inteiros. Política configurável pelo administrador: padrão da empresa, sobrescrita da filial. Alterações não afetam reservas existentes.
- O primeiro item efetivamente reservado fixa o prazo da venda; a inclusão posterior de itens, remoções, edição, aprovação ou atividade de sessão não prorroga o prazo. Se todos os itens forem removidos, não reiniciar um prazo que já foi fixado. Carrinho nunca reservado não possui reserva a expirar; não instituir limpeza de carrinhos vazios sem regra própria.
- Processo periódico no backend, a cada 60 segundos, recuperável após indisponibilidade, sem depender do navegador nem exigir fila externa. Venda com prazo vencido não pode concluir mesmo se o processo estiver atrasado.
- Considerar vencida quando o instante autoritativo do backend for igual ou posterior à expiração. Revalidar depois dos bloqueios necessários. Liberação e consumo disputam as mesmas reservas, e uma operação vencedora impede efeito duplicado. Se uma conclusão identificar vencimento, não consumir nem registrar pagamento; a liberação deve ocorrer em transação autorizada recuperável, sem confundir rollback com persistência da expiração.
- Em filial inativa ou empresa bloqueada, as pendências ficam congeladas. O relógio não é prorrogado; após reativação/desbloqueio, processar reservas vencidas sem permitir sua conclusão. Não criar exceção geral para operações em filial inativa.
- Aprovação funcional da capacidade automática restrita: executar como SISTEMA, sem inventar identidade ou sessão humana, sem BYPASSRLS e sem acesso operacional geral. A infraestrutura existente de transações deve ser aproveitada, com contexto de tenant/filial validado por fonte confiável, revalidação de estado, grants mínimos e auditoria atômica. O mecanismo de descoberta autorizada de trabalho e a adaptação concreta do executor ainda precisam ser revisados tecnicamente. InternalTenantTransactionExecutor não pode ser reutilizado fora de seu escopo por simples conveniência; GlobalTransactionExecutor não é bypass.

##### 4. VND-02 — política comercial e aprovações

Administrador define limites de desconto e acréscimo sem aprovação, com padrão seguro de 0% para cada tipo e sobrescrita por filial. Limite absoluto aprovado: 100% para cada tipo, sem permitir total negativo. Aceitar ajuste fixo em moeda ou percentual sobre o subtotal do carrinho, mas não combinar desconto com acréscimo ou ajustes por item com ajustes no carrinho neste MVP. O limite de um ajuste fixo é comparado ao valor monetário correspondente ao percentual configurado, usando cálculo decimal; política deve ser revalidada no servidor.

Uma solicitação excedente registra venda, versão comercial, itens, quantidades, unidades, preços, subtotal, tipo e valor do ajuste, total resultante, política vigente, solicitante e justificativa. A decisão registra ator administrador, instante e aprovação/rejeição. A decisão é vinculada à fotografia exata, não uma permissão genérica. O administrador pode autorizar seu próprio ajuste com registro explícito e auditado. Não compartilhar senha administrativa.

Mudança de itens, unidades, preços, quantidades, ajuste ou política invalida a aprovação anterior. Rejeição devolve o carrinho à edição sem permitir conclusão com aquele ajuste rejeitado. Expiração/cancelamento invalida aprovações pendentes. Histórico permanece preservado. Aprovação não prolonga a reserva.

A política da empresa deve ser administrada por caso de uso administrativo autorizado, não por escrita no contexto consolidado Todas as filiais; a sobrescrita de filial exige filial ativa selecionada. O contrato concreto de administração da política deve respeitar a matriz vigente.

##### 5. VND-03 — pagamentos e conclusão

Meios: DINHEIRO, PIX, CARTAO_DEBITO, CARTAO_CREDITO. PIX e cartões exigem confirmação manual; o sistema não alega confirmação bancária. Cartão de crédito registra número de parcelas e valor total, sem gerar recebíveis. Permitir pagamentos mistos, inclusive mais de um lançamento do mesmo meio. Não armazenar números de cartão, CVV ou credenciais de pagamento.

Todos os pagamentos da venda pertencem ao caixa selecionado na abertura. Não registrar pagamentos de venda antecipadamente ou em caixas distintos. A conclusão é o único comando que registra pagamentos da venda, consome reservas e grava snapshots. Sem caixa aberto, conclusão é rejeitada. Não reabrir caixa fechado.

Valores monetários são decimais exatos, transmitidos como strings, com duas casas e HALF_UP nos pontos de arredondamento. Calcular subtotal pela soma dos produtos de preço unitário e quantidade. Calcular ajuste monetário e total no backend; não aceitar totais autoritativos do cliente.

Se T é o total e E a soma dos pagamentos eletrônicos, exigir 0 ≤ E ≤ T. Dinheiro recebido D deve cobrir T − E quando necessário. Troco = D − (T − E); exigir que não seja negativo e que apenas dinheiro gere troco. Entrada líquida em dinheiro = T − E. Total líquido das formas = T. Não gravar movimentos fictícios de valor zero; venda de total zero autorizada conclui sem pagamentos financeiros. Registrar dinheiro recebido e troco para histórico. Exemplo: T=3000, E=2200, D=1000: troco=200, entrada líquida=800.

A conclusão deve validar sessão, escopo, perfil, idempotência, estado, versão, prazo, documento do cliente quando houver identificação, política/aprovação, caixa, itens e pagamentos. A ausência de cliente nunca impede a conclusão. Consumir reservas, registrar pagamentos, movimentos financeiros, snapshots e evento de auditoria e alterar estado na mesma transação. Nenhum pagamento ou saída de estoque parcial em caso de falha.

A confirmação manual externa não é transacional com PostgreSQL. Se resultado interno for incerto, recuperar resultado pela mesma chave antes de repetir cobrança externa. Uma cobrança externa sem venda concluída exige tratamento manual pelo estabelecimento; rollback interno não estorna PIX/cartão. Não criar integração financeira implícita.

##### 6. VND-04 — cliente e vendedor

A identificação do cliente é opcional desde a abertura até a conclusão da venda, sem exceção neste fluxo. Um único campo e o mesmo modal aceitam CPF ou CNPJ; não há segundo campo obrigatório. Se informado, o documento deve ser válido: CPF normalizado para 11 dígitos e verificado pelos dois dígitos verificadores; CNPJ normalizado e validado conforme o contrato alfanumérico já adotado no Korus. Documento incompleto ou inválido não pode ser vinculado. Nome ou razão social e telefone continuam opcionais. Antes da conclusão, o operador autorizado pode substituir a identificação vinculada ou removê-la, com versão, idempotência e auditoria. A busca exata por tipo e número do documento permanece restrita à empresa; reutilizar o cadastro identificado por unicidade de tipo e número dentro dela, sem duplicá-lo. Não alegar consulta à Receita Federal nem identidade verificada; não presumir unificação com o cadastro de OS. A regra de identificação obrigatória da OS não é alterada.

Identidade histórica do vendedor corresponde ao usuário autenticado que iniciou a venda. Outros atores (administrador que aprova, cancela, estorna ou conclui) são registrados separadamente. Empresa e filial autoritativas provêm da sessão/contexto, nunca do corpo. Proteger dados pessoais em respostas, comprovantes, buscas, logs e auditoria.

##### 7. VND-05 — cancelamentos, devoluções e inspeções

Cancelamento pré-conclusão: vendedor proprietário ou administrador autorizado; libera reservas, invalida aprovações e preserva histórico, sem movimentos financeiros internos.

Cancelamento pós-conclusão: somente administrador, justificativa obrigatória, nenhuma devolução anterior, estorno integral, destinação registrada para cada item. Não editar ou excluir a venda/pagamentos originais. Não permitir cancelamento pós-devolução parcial para repetir estorno.

Devolução: somente administrador, registro independente vinculado à venda original, itens, quantidades, unidades e pagamentos estornados. Pode ser parcial ou integral; somatório por item nunca excede o vendido; unidade individualizada deve ser exatamente a vendida e não ter sido devolvida anteriormente. O valor de referência é o líquido histórico da quantidade devolvida, não o preço atual. Após devolução parcial, novas devoluções são admitidas até os limites remanescentes.

Inspeção e destinação por item/unidade:

| Resultado | Efeito |
|---|---|
| APTO_REVENDA | Reposição única em local ativo explicitamente selecionado, com movimento vinculado e coerência da unidade |
| NAO_APTO_REVENDA | Registrar condição e destinação, sem crédito vendável |
| PENDENTE_INSPECAO | Registrar devolução financeira sem reposição; permitir resolução posterior pelo administrador |

A inspeção pendente é resolvida uma vez, com resultado e destinação auditados. Nenhum crédito físico ou disponível antes da inspeção favorável. Não introduzir classificação geral de avaria; itens sem reposição são rastreados no registro da devolução/cancelamento. A unidade mantém identidade original. Se a reposição exigir resolver produto excluído ou outra incompatibilidade de cadastro, não fabricar produto/unidade ou repor silenciosamente: registrar impedimento e tratar pelo fluxo autorizado existente antes da reposição.

Quando o estorno e a destinação estão sendo registrados no mesmo comando, todo efeito desse comando (financeiro, venda, estoque quando apto, auditoria) é atômico. Inspeção posterior é outro comando atômico, sem novo estorno financeiro.

##### 8. VND-06 — integração de caixa e estornos

Reutilizar Caixa, CaixaMovimento e contratos existentes. Estender tipos com PAGAMENTO_VENDA e ESTORNO_VENDA; preservar FUNDO, SANGRIA e PAGAMENTO_OS. Valores do ledger permanecem positivos; o tipo determina sinal. Cada entrada/estorno possui vínculo inequívoco com venda e pagamento original, e estorno também com cancelamento/devolução correspondente. FKs compostas devem impedir relações cruzadas; movimentos de OS e venda são mutuamente exclusivos. Não disponibilizar endpoint de pagamento de venda avulso no caixa.

A venda original permanece no caixa original. Estorno em caixa aberto da mesma filial, explicitamente escolhido pelo administrador; pode ser o original se aberto ou outro aberto. Não modificar/reabrir fechamento anterior. Estorno reflete o instante real de registro no novo caixa e mantém referência ao movimento original.

Devolver pelo mesmo meio original, com confirmação manual para meios eletrônicos; cada parcela do estorno identifica o pagamento original e respeita seu saldo ainda não estornado. A soma de estornos deve corresponder ao valor líquido histórico devolvido/cancelado. Pagamentos mistos admitem alocação explícita entre os pagamentos originais, respeitando meio e teto de cada um. Dinheiro exige saldo físico suficiente no caixa selecionado. Estornos eletrônicos podem resultar em valor líquido esperado negativo naquele meio; não interpretar como retirada física de dinheiro.

Apuração: entradas de vendas menos estornos de vendas, separadas das entradas de OS. Fundo e sangria não são receitas. Fechamento por administrador preserva contagens e divergências conforme contratos existentes. Compatibilizar constraints, triggers, projeções e relatórios, incluindo valores eletrônicos esperados negativos e múltiplos movimentos por comando (o schema atual possui unicidade da chave no movimento). Não reescrever migrations aplicadas; o desenho de chaves-filhas ou registros equivalentes deverá manter rastreabilidade e idempotência sem quebrar OS.

##### 9. VND-07 — snapshots e rateio

Capturar preço de venda ao adicionar item e preservar durante a validade da reserva; consolidar na conclusão. Registrar produtoId, nome, preço unitário de venda, quantidade, desconto/acréscimo rateados, líquido histórico, local de origem e unidade física quando aplicável. Capturar precoCusto cadastrado na conclusão, opcional e nulo quando ausente; somente administrador consulta custo no módulo de vendas. Não presumir custo contábil, lucro, margem ou comissão. Nenhuma alteração cadastral modifica snapshots concluídos.

Ratear ajuste proporcionalmente ao subtotal de cada item e às unidades, com decimal exato, HALF_UP e distribuição determinística de resíduos de centavos. A soma dos valores líquidos dos itens deve ser exatamente o total da venda; valores líquidos não podem ser negativos. Devoluções usam os valores históricos, sem exceder quantidade nem valor original. A última unidade devolvida absorve o residual de centavos remanescente.

Para desempatar resíduos de centavos, usar ordem estável de criação e, em empate, ID do item; dentro do item UNIDADES, ordenar pelo UUID canônico da unidade. Registrar a alocação por quantidade/unidade e distribuir o resíduo sem ultrapassar o líquido de cada item, independentemente da ordem da consulta ou do preço atual. Testar explicitamente subtotais iguais a zero e ajustes integrais.

##### 10. VND-08 — autorização

| Operação | ADMINISTRADOR | OPERACIONAL |
|---|---|---|
| Iniciar venda, reservar, editar e concluir carrinho próprio | Sim | Sim |
| Gerenciar carrinho de outro vendedor na filial | Sim | Não |
| Consultar vendas da filial ativa | Sim | Sim |
| Solicitar ajuste / aplicar dentro do limite | Sim | Sim |
| Aprovar/rejeitar ajuste excedente, configurar políticas | Sim | Não |
| Cancelar carrinho próprio | Sim | Sim |
| Cancelar venda concluída, devolver, estornar, autorizar reposição | Sim | Não |
| Consultar snapshot de custo | Sim | Não |
| Abrir/fechar caixa, fundo/sangria | Sim | Não |
| Consultar vendas consolidadas de filiais ativas | Sim | Não |

SUPER_ADMIN não acessa qualquer dado ou operação operacional de vendas, estoque, clientes ou caixa, inclusive agregados. Operacional restrito à filial ativa vinculada; administrador escreve somente na filial ativa selecionada, salvo casos administrativos de configuração de empresa já autorizados. Todas as filiais é somente leitura. Auditoria central e histórico de venda respeitam suas permissões próprias. Não criar novos perfis.

##### 11. VND-09 — contratos HTTP

Base aprovada: `/empresas/:empresaId/filiais/:filialId/vendas`. IDs da rota são confrontados com contexto derivado da sessão. Sessão opaca, guards, proteção de Origin/CSRF conforme implementação vigente e revalidação na mesma transação. DTOs rejeitam campos não autorizados; empresa, filial, ator, preço calculado e saldo não vêm do cliente como autoridade.

A tabela consolida as rotas deliberadas e especifica campos conceituais mínimos para revisão técnica. Os nomes exatos de DTOs, limites de tamanho e formatos de resposta devem seguir os contratos vigentes; não são prova de endpoints implementados. Em toda mutação usar chaveIdempotencia (UUID); para venda existente, versaoEsperada. DELETE de item utiliza cabeçalhos explicitamente documentados para ambos. Mutações retornam resultado autorizado, versão atual e indicador de repetição quando aplicável.

| Método e rota relativa | Entrada específica | Resultado |
|---|---|---|
| POST / | caixaId | 201; venda EM_ANDAMENTO, vendedor, caixa, versão, prazo inicialmente nulo |
| GET / | estado, período, pagina, limite | 200; lista paginada autorizada |
| GET /:vendaId | — | 200; estado, versão, cliente permitido, itens, reservas, totais e pagamentos permitidos |
| POST /:vendaId/itens | produtoId, localId, quantidade, unidadesIds quando UNIDADES | 201; item, preço capturado, reserva e nova versão |
| PATCH /:vendaId/itens/:itemId | quantidade e seleção de unidades aplicável | 200; alteração/reserva recalculada |
| DELETE /:vendaId/itens/:itemId | chave e versão em cabeçalhos | 200; liberação e carrinho atualizado |
| PUT /:vendaId/cliente | documento CPF ou CNPJ, nome?, telefone?; remoção explícita do vínculo antes da conclusão | 200; vínculo atualizado ou removido com versão e auditoria |
| PUT /:vendaId/ajuste-comercial | tipo desconto/acréscimo/sem ajuste, modalidade percentual/fixo, valor | 200; totais e elegibilidade/aprovação requerida |
| GET /aprovacoes | estado, pagina, limite | 200; fila administrativa da filial |
| POST /:vendaId/aprovacoes | justificativa | 201; solicitação vinculada à versão exata |
| POST /:vendaId/aprovacoes/:id/decisao | decisão aprovar/rejeitar, justificativa quando pertinente | 200; decisão e nova versão |
| POST /:vendaId/conclusao | pagamentos[] | 200; venda concluída e registros financeiros autorizados |
| POST /:vendaId/cancelamento | justificativa (obrigatória pós-conclusão); se concluída: caixaId, estornos[], destinações[] | 200; venda cancelada e efeitos registrados |
| POST /:vendaId/devolucoes | justificativa/motivo, caixaId, itens[], estornos[] | 201; devolução vinculada, novo estado e efeitos |
| GET /:vendaId/devolucoes | pagina, limite | 200; devoluções autorizadas |
| POST /:vendaId/devolucoes/:id/inspecoes | itens/unidades, resultado, condição, local de destino quando apto, destinação | 201; inspeção e reposição quando aplicável |
| POST /:vendaId/cancelamento/inspecoes | itens/unidades pendentes, resultado, condição, local de destino quando apto, destinação | 201; resolução posterior da inspeção do cancelamento, sem novo estorno |
| GET /:vendaId/comprovante | — | 200; comprovante não fiscal white-label, baseado no histórico |
| GET /:vendaId/historico | pagina, limite | 200; linha do tempo autorizada e redigida |

A retirada de vínculo usa `documento: null` com a chave de idempotência e a versão esperada. O campo `cpf` legado continua aceito para CPF. O campo `documento` aceita CPF ou CNPJ.

Pagamentos eletrônicos: meio, valor decimal, confirmadoManualmente=true, parcelas para crédito. Dinheiro: meio e valorRecebido; backend calcula troco e valor líquido. Estornos: pagamentoOriginalId, valor e confirmação manual quando eletrônico; o meio é derivado do original. Itens devolvidos: itemVendaId, quantidade, unidadesIds quando aplicável, condição/resultado de inspeção e destinação; local obrigatório quando apto. A inspeção posterior abrange também destinações pendentes de cancelamento concluído pela rota de inspeções do cancelamento, sem duplicar o estorno. A consulta da venda, do histórico e das devoluções expõe pendências e resoluções autorizadas com dados sensíveis protegidos.

Consultas auxiliares: `GET /politica` retorna política efetiva e versões da empresa/filial; `PUT /politica` recebe escopo `EMPRESA` ou `FILIAL`, limiteDescontoPercentual, limiteAcrescimoPercentual e versaoEsperada, somente de administrador em contexto de escrita de filial ativa. A política de empresa é administrada nesse caso de uso autorizado, sem escrita em Todas as filiais. `POST /clientes/busca` consulta CPF ou CNPJ validado no corpo e devolve somente o cliente do tenant autorizado ou resultado vazio, sem documento em URL. A leitura consolidada usa `GET /empresas/:empresaId/vendas` com filial, estado, período, pagina e limite, somente para administrador em `READ_ONLY` e filiais ativas. Seleção de caixa usa `GET /empresas/:empresaId/filiais/:filialId/caixas?estado=ABERTO`, já existente. Busca de produtos usa `GET /empresas/:empresaId/filiais/:filialId/produtos`; busca de unidades usa `GET /empresas/:empresaId/filiais/:filialId/unidades-fisicas`, com filtro de IMEI a ser integrado ao contrato existente; disponibilidade por local deve adaptar a consulta existente `GET /empresas/:empresaId/filiais/:filialId/locais/saldos` para descontar reservas ativas, preservando o saldo físico separado. Sem endpoint paralelo de catálogo, caixa ou estoque. Os nomes finais dos campos de resposta, limites e filtros seguem a revisão de contrato da #84 sem alterar a semântica aprovada.

Respostas: 200 sucesso/consulta; 201 criação; 400 entrada inválida; 401 sessão inválida; 403 não autorizado; 404 inexistente ou fora de escopo conforme política existente; 409 conflito de estado, versão, saldo, caixa, expiração, aprovação ou idempotência. Mensagens seguras, sem revelar existência de recursos de outros tenants. Usar categorias de erro e envelope HTTP existentes, sem criar contrato paralelo.

Idempotência: mesma chave, ator, escopo e conteúdo normalizado recuperam resultado original autorizado, sem duplicar efeitos; mesma chave com conteúdo/ator incompatível retorna conflito. Verificar autorização também em replay. Versão esperada protege alterações concorrentes; replay válido não falha apenas porque a versão já avançou em consequência do próprio comando. Não armazenar ou retornar dados sensíveis desnecessários em registros de idempotência.

##### 12. Fronteiras transacionais e segurança

Preservar monólito modular NestJS 12/FastifyAdapter, PostgreSQL 18 compartilhado, Prisma, migrations versionadas, Next.js App Router, RLS ENABLE/FORCE e perfis existentes. Operações autenticadas utilizam AuthorizedTenantTransactionExecutor, com contexto derivado da sessão, mesma conexão e transação. Sem Prisma irrestrito, BYPASSRLS, contexto de sessão persistente no pool ou transação independente de participante.

Vendas coordena casos de uso; estoque, locais/unidades, caixa e auditoria participam por contratos transacionais com o cliente já recebido pela infraestrutura. Não duplicar motores. Observar ordem de locks existente nos módulos, e formalizar ordem global compatível para chaves, venda, caixa, produto, local, unidade e saldo; não impor ordem isolada que cause inversão em OS, estoque ou fechamento. Serializar conclusão, cancelamento, expiração, devolução, inspeção e fechamento nos recursos compartilhados. Falha de auditoria implica rollback de todos os efeitos do comando. Cada mutação persiste auditoria.append na mesma transação, com ator real, instante, escopo, ação, estado/valores relevantes e dados sensíveis redigidos.

##### 13. Evidências exigidas nas issues de implementação

| Cenário | Resultado |
|---|---|
| Duas reservas da última quantidade ou da mesma unidade (inclusive por IMEIs diferentes) | Uma única reserva bem-sucedida |
| Saldo físico suficiente na filial mas insuficiente no local | Rejeição |
| Saída/OS/transferência/ajuste sobre reservado | Rejeição da operação incompatível |
| Corrida conclusão × expiração × cancelamento | Um único efeito terminal, sem saldo negativo |
| Venda expirada com processo periódico atrasado | Não conclui |
| Reinício/duas instâncias do processo periódico | Liberação única recuperável |
| Filial inativa/empresa bloqueada e posterior reativação | Congelamento; prazo vencido não permite conclusão |
| Ajuste excedente, rejeição, mudança de versão ou política | Exige autorização exata válida |
| CPF inválido/ausente ou busca cruzada | Rejeição segura |
| PIX, débito, crédito parcelado, dois cartões, dinheiro e pagamentos mistos | Soma exata, troco líquido correto, sem recebíveis |
| Pagamentos/conclusão repetidos e fechamento concorrente | Ledger e estoque únicos; nenhum movimento após fechamento |
| Estorno em caixa aberto distinto, original fechado | Fechamento original intacto, apuração do novo caixa correta |
| Estorno eletrônico líquido negativo/dinheiro insuficiente | Primeiro permitido com apuração correta; segundo rejeitado |
| Devoluções concorrentes/excessivas/identidade incorreta | Limites de quantidade, unidade e valores preservados |
| Inspeção pendente/inapta e posterior inspeção apta | Nenhuma reposição prematura; crédito único quando apto |
| Preços alterados ou custo ausente | Histórico estável, custo null, acesso restrito |
| Rateios com resíduos, devoluções sucessivas, desconto integral | Conservação de centavos; sem movimento de valor zero |
| Falha em estoque, caixa, auditoria ou commit | Rollback conjunto |
| Outra empresa/filial, perfil vedado, contexto consolidado de escrita | Negação segura sob credencial runtime |
| Comprovante e consultas por filial/período | Histórico não fiscal, white-label e isolamento |

Validar com testes unitários, HTTP sobre Fastify, integração PostgreSQL real com migrations e credenciais restritas, incluindo concorrência e rollback. Esta issue é documental; nenhum desses testes de implementação é declarado executado.

##### 14. Rastreabilidade e registro

| Decisão | Referências principais |
|---|---|
| VND-01 | RF-118, 121, 137–139; RN-151–157; RNF-082–085; CA-63, 72; LF-01, RC-01, DC-01 |
| VND-02 | RF-122, 129–130; RN-166–168; RNF-088, 094; CA-65, 74 |
| VND-03 | RF-123–128, 131, 137; RN-161–165; RNF-086–087, 091, 097; CA-64, 73; DC-03 |
| VND-04 | RF-119–120; RN-145–150; RNF-089–090; CA-69 |
| VND-05 | RF-138, 140–142; RN-154, 171–174; RNF-088, 092–093; CA-67–68, 72; RF-116/RN-143 apenas como vínculo transversal de estoque |
| VND-06 | RF-131–136, 140–141; RN-158–162, 169–174; RNF-086–087, 095–097; CA-62, 66–68 |
| VND-07 | RF-122, 141, 143; RN-109, 116, 168, 172–175; RNF-092–093; CA-67–70; DC-03 |
| VND-08 | Domínio 01, matriz de permissões, RN-145, 159–161, 167; CA-62, 71, 73–74 |
| VND-09 | Domínios 08 e 10; RF-118–143; RN-145–175; RNF-082–097; CA-62–74; Documento 03 §§7, 8.4, 12, 14 |

A tabela de rastreabilidade acima relaciona grupos de requisitos, não encerra P-09/P-10. P-04 fica resolvida documentalmente pela aprovação funcional e revisão cruzada aqui registradas; DC-05 é tratada no Documento 03 v1.8. Registro formal na issue e revisão humana do diff precedem seu encerramento. As incompatibilidades técnicas do estoque, da expiração sem sessão e do ledger são obrigações da #84, não mudanças silenciosas desta regra funcional.

### Domínio 09 — Ordens de serviço

`ORDENS_SERVICO` requer Clientes, Estoque e Vendas e Caixa conforme MOD-01-R01. Permanecem a identificação própria da OS, suas regras de custódia, os contratos de peças/pagamentos e as permissões vigentes. Os links públicos obedecem também à configuração atual de OS conforme MOD-01-R06.

#### Requisitos funcionais

- **RF-144** — Cadastrar OS por filial.
- **RF-145** — Registrar cliente e contato.
- **RF-146** — Registrar aparelho e identificadores disponíveis.
- **RF-147** — Registrar checklist e condições de entrada.
- **RF-148** — Emitir recibo único evolutivo não fiscal.
- **RF-149** — Registrar diagnóstico e orçamento.
- **RF-150** — Solicitar autorização presencial ou por link.
- **RF-151** — Dispensar orçamento formal se preço previamente acordado.
- **RF-152** — Atribuir técnico pelo administrador.
- **RF-153** — Restringir execução ao técnico atribuído e administrador.
- **RF-154** — Registrar execução interna ou terceirizada.
- **RF-155** — Rastrear envio e retorno de prestador externo.
- **RF-156** — Registrar peças efetivamente utilizadas.
- **RF-157** — Registrar sinal e saldo.
- **RF-158** — Definir garantia individual da OS.
- **RF-159** — Registrar recusa do orçamento.
- **RF-160** — Cobrar diagnóstico somente quando autorizado previamente.
- **RF-161** — Concluir OS e registrar retirada.
- **RF-162** — Consultar OS no escopo autorizado.
- **RF-163** — Selecionar caixa aberto em cada pagamento.
- **RF-164** — Permitir sinal e saldo em caixas distintos.
- **RF-165** — Emitir link individual de autorização com expiração; Exigir confirmação explícita da versão exata.

#### Regras de negócio

- **RN-176** — OS pertence à filial e exige CPF/nome/telefone do cliente.
- **RN-177** — Registrar dispositivo, defeito e identificador disponível.
- **RN-178** — Checklist padronizado admite fotos e observações.
- **RN-179** — Dispositivo do cliente é custódia, não estoque.
- **RN-180** — Recibo lógico único evolui e preserva histórico.
- **RN-181** — Diagnóstico e orçamento precedem execução.
- **RN-182** — Orçamento formal pode ser dispensado com preço acordado.
- **RN-183** — Autorização do cliente é sempre obrigatória.
- **RN-184** — Autorização antecede execução interna.
- **RN-185** — Autorização antecede execução externa.
- **RN-186** — Autorização presencial ou link individual.
- **RN-187** — Abertura do link não é autorização.
- **RN-188** — Confirmação explícita vincula versão exata.
- **RN-189** — Mudança material exige nova autorização.
- **RN-190** — Link expira individualmente.
- **RN-191** — Link não concede acesso ao sistema.
- **RN-192** — Sem código adicional de confirmação no MVP.
- **RN-193** — Link não comprova identidade forte.
- **RN-194** — Administrador atribui técnico operacional.
- **RN-195** — Apenas técnico atribuído e administrador atualizam execução.
- **RN-196** — Terceirização registra prestador e custódia.
- **RN-197** — Peça deve estar cadastrada e recebida antes do uso.
- **RN-198** — Peça é baixada no uso real após autorização.
- **RN-199** — Não permitir baixa duplicada ou negativa.
- **RN-200** — Sinal e saldo são vinculados à OS.
- **RN-201** — Cada pagamento escolhe caixa aberto da filial.
- **RN-202** — Sinal e saldo podem usar caixas diferentes.
- **RN-203** — Cada caixa recebe apenas seu pagamento.
- **RN-204** — Garantia é individual por OS; Recusa impede reparo e permite retirada; Diagnóstico só é cobrado se autorizado antes; Conclusão e retirada preservam histórico de custódia; Super Admin não acessa OS.

#### Requisitos não funcionais

- **RNF-098** — Isolar OS por tenant e filial.
- **RNF-099** — Restringir execução por atribuição.
- **RNF-100** — Preservar versões de autorização.
- **RNF-101** — Impedir execução sem autorização válida.
- **RNF-102** — Impedir decisões contraditórias de link.
- **RNF-103** — Proteger link individual e expiração.
- **RNF-104** — Preservar histórico de custódia.
- **RNF-105** — Controlar estoque de peças atomicamente.
- **RNF-106** — Auditar mudanças de OS.
- **RNF-107** — Preservar recibo evolutivo.
- **RNF-108** — Proteger dados do cliente.
- **RNF-109** — Vincular cada pagamento ao caixa correto.
- **RNF-110** — Registrar método, valor, ator e momento do pagamento.
- **RNF-111** — Evitar contagem financeira duplicada.
- **RNF-112** — Não alegar autenticação forte pelo link.
- **RNF-113** — Impedir alteração silenciosa de versão autorizada.

#### Critérios de aceite

- **CA-75** — Entrada e custódia documentadas.
- **CA-76** — Diagnóstico e autorização precedem execução.
- **CA-77** — Técnico atribuído controla execução.
- **CA-78** — Terceirização rastreia custódia.
- **CA-79** — Peça exige estoque e uso real.
- **CA-80** — Sinal e saldo vinculados à OS.
- **CA-81** — Garantia individual registrada.
- **CA-82** — Recusa impede reparo e diagnóstico não autorizado.
- **CA-83** — Recibo evolutivo preserva histórico.
- **CA-84** — Retirada registra entrega.
- **CA-85** — Sinal e saldo em caixas diferentes contam uma vez.
- **CA-86** — Link expira e exige confirmação da versão.

#### Consolidação normativa S04-01 — Ordem de Serviço (04–05/11/2026)

Esta seção consolida o fluxo funcional da Ordem de Serviço a partir de `S04-01-OS-v0.2.md`, preservando integralmente RF-144–165, RN-176–204, RNF-098–113 e CA-75–86.

**Registro histórico de aceite e readequação processual:**
- Em **04/11/2026**, Matheus Pereira da Silva, responsável pela definição funcional do módulo, declarou expressamente *"Aprovo esse documento"* para a especificação `S04-01-OS-v0.2.md`.
- Em **05/11/2026**, Matheus orientou formalmente que sua aprovação constitui a decisão funcional necessária para a especificação da S04-01 e que Moretto e Hayashida não precisam aprovar novamente a especificação, substituindo a exigência anterior de nova rodada de aprovação coletiva na S04-01.
- Em **05/11/2026**, Matheus aprovou expressamente os cinco parâmetros residuais registrados na subseção 3 abaixo, completando a decisão funcional da S04-01. A revisão técnica pelos demais desenvolvedores poderá ocorrer diretamente nas futuras issues de implementação, sem configurar condição adicional de aprovação desta especificação. Não se atribui aprovação da especificação aos demais integrantes, e o aceite funcional não comprova código, migrações ou testes executados.

##### 1. Decomposição de estados e ciclo obrigatório aprovados (OS-D01)

O ciclo da OS é representado em três eixos articulados por invariantes, evitando misturar andamento técnico, decisão comercial e posse física em um único campo:

- **Ciclo operacional da OS (`situacao_os`):** `RECEBIDA`, `EM_DIAGNOSTICO`, `AGUARDANDO_DECISAO`, `AUTORIZADA`, `EM_EXECUCAO`, `EM_TERCEIRO`, `PRONTA_PARA_RETIRADA`, `RECUSADA_AGUARDANDO_RETIRADA` e `ENCERRADA`. Como `ENCERRADA` representa o término administrativo do atendimento e não comprova reparo por si só, a OS preserva o **motivo de encerramento** em dimensão própria (distinguindo, no mínimo, encerramento com reparo realizado de encerramento após orçamento recusado).
- **Decisão da proposta versionada (`situacao_proposta` por versão `vN`):** `RASCUNHO`, `AGUARDANDO_DECISAO`, `AUTORIZADA`, `RECUSADA` e `SUBSTITUIDA`.
- **Custódia física do equipamento:** eventos cronológicos verificáveis de recebimento na filial, envio a prestador terceiro, retorno do terceiro à filial e entrega ao cliente na retirada.

| Origem | Evento | Destino | Ator autorizado | Pré-condições e efeitos obrigatórios |
|---|---|---|---|---|
| — | Receber equipamento e abrir OS | `RECEBIDA` | Administrador / operacional da filial ativa | Filial ativa; CPF, nome e telefone do cliente; aparelho, identificador disponível, defeito relatado e checklist inicial (com observações/fotos opcionais); abre custódia na filial, emite comprovante único evolutivo não fiscal e audita. |
| `RECEBIDA` | Iniciar avaliação técnica | `EM_DIAGNOSTICO` | Técnico atribuído / Administrador | Equipamento sob custódia da filial; diagnóstico técnico, inclusive abertura para inspeção, restrito a esses atores. Vedado executar reparo ou consumir peça antes da autorização. |
| `RECEBIDA` ou `EM_DIAGNOSTICO` | Publicar proposta versionada `vN` (ou termo versionado de preço fechado) | `AGUARDANDO_DECISAO` | Administrador / operacional da filial ativa | Registra versão imutável `vN` (`AGUARDANDO_DECISAO`) com diagnóstico, serviços, peças previstas, valores, eventual taxa de diagnóstico previamente autorizada e condições; disponibiliza para decisão e audita. |
| `AGUARDANDO_DECISAO` | Autorizar explicitamente a versão vigente `vN` | `AUTORIZADA` | Cliente (via link válido) ou registro presencial por usuário da filial ativa | Versão `vN` vigente (não `SUBSTITUIDA`), escolha explícita vinculada a `vN` e link dentro da validade/não consumido quando remoto; marca `vN` como `AUTORIZADA` e audita. |
| `AGUARDANDO_DECISAO` | Recusar explicitamente a versão vigente `vN` | `RECUSADA_AGUARDANDO_RETIRADA` | Cliente (via link válido) ou registro presencial por usuário da filial ativa | Marca `vN` como `RECUSADA`; bloqueia qualquer reparo ou baixa de peça, mantém custódia na filial para devolução, preserva eventual cobrança de diagnóstico apenas se previamente autorizada e audita. |
| `AUTORIZADA` | Iniciar execução interna | `EM_EXECUCAO` | Técnico operacional atribuído / Administrador | Proposta `vN` vigente e `AUTORIZADA`; equipamento sob custódia na filial; registra início da execução técnica e audita. |
| `AUTORIZADA` ou `EM_EXECUCAO` | Enviar equipamento a prestador externo | `EM_TERCEIRO` | Administrador na filial ativa / técnico operacional atribuído à OS | Autorização vigente cobre o serviço; identifica prestador externo, registra evento de transferência física de custódia para o terceiro e audita. |
| `EM_TERCEIRO` | Receber equipamento do prestador externo | `EM_EXECUCAO` | Administrador na filial ativa / técnico operacional atribuído à OS | Registra evento de retorno físico à custódia da filial e conferência; nenhum serviço ou custo material adicional pode ser aplicado sem nova versão autorizada. |
| `EM_EXECUCAO` | Concluir serviço técnico | `PRONTA_PARA_RETIRADA` | Técnico operacional atribuído / Administrador | Registra resultado técnico, condição final, peças efetivamente utilizadas (já baixadas) e garantia individual da OS; equipamento permanece sob custódia da filial aguardando retirada. |
| `RECUSADA_AGUARDANDO_RETIRADA` | Entregar equipamento sem reparo ao cliente | `ENCERRADA` | Administrador / operacional da filial ativa | Registra data/hora, responsável pela entrega e identificação do recebedor; encerra custódia, atualiza recibo evolutivo com motivo de recusa (sem garantia de reparo) e audita. |
| `PRONTA_PARA_RETIRADA` | Entregar equipamento reparado ao cliente | `ENCERRADA` | Administrador / operacional da filial ativa | Registra data/hora, responsável pela entrega e identificação do recebedor; encerra custódia, emite recibo evolutivo e documento de garantia individual e audita. |
| `AGUARDANDO_DECISAO`, `AUTORIZADA` ou `EM_EXECUCAO` | Alterar materialmente a proposta | `AGUARDANDO_DECISAO` | Administrador / operacional da filial ativa | Cria nova versão imutável `vN+1`, marca `vN` como `SUBSTITUIDA`, invalida links anteriores e impede iniciar ou prosseguir execução técnica das etapas afetadas até autorização explícita de `vN+1`. |

##### 2. Decisões funcionais consolidadas (OS-D02 a OS-D10)

- **OS-D02 — Atores e atribuição de execução:** Super Admin não consulta nem opera OS (`RN-204`, `RNF-098`). O Administrador atua na filial ativa selecionada (contexto `Todas as filiais` é exclusivamente de leitura). Somente o Administrador atribui o técnico operacional (`RF-152`, `RN-194`). Diagnóstico técnico, inclusive abertura do aparelho para inspeção, execução técnica e requisição de baixa de peças são restritos ao técnico atribuído ou Administrador (`RF-153`, `RN-195`, `RNF-099`). Atendimento, abertura da OS (`RECEBIDA`), checklist inicial, registro dos demais eventos de custódia, publicação administrativa de proposta, registro de decisão presencial e entrega final na retirada (`ENCERRADA`) podem ser feitos por usuário operacional vinculado à filial ativa ou Administrador, observadas as demais pré-condições do fluxo. O envio físico ao prestador externo e o retorno físico à filial são permitidos exclusivamente ao Administrador no contexto da filial ativa ou ao técnico operacional atribuído à OS, com as demais pré-condições e auditoria aplicáveis.
- **OS-D03 — Versionamento imutável e mudança material:** versões publicadas da proposta são imutáveis (`RNF-100`, `RNF-113`). Qualquer alteração de preço, inclusão ou troca de serviço que altere escopo/resultado, troca de peça com impacto de custo ou condição aprovada, inclusão/alteração de terceirização ou mudança desfavorável nas condições de garantia caracteriza **mudança material**, exigindo publicação de nova versão (`vN+1`), transição de `vN` para `SUBSTITUIDA` e nova autorização explícita do cliente (`RN-189`). O sistema jamais executa ação técnica nova amparada apenas em versão `SUBSTITUIDA` (`RNF-101`).
- **OS-D04 — Mecânica de link individual, invalidação, reemissão e concorrência:** o link público tem validade de **48 horas a partir da emissão** e é limitado ao escopo da OS e da versão exata, sem login no Korus e sem código adicional no MVP (`RN-191`–`RN-193`, `RNF-112`). A simples abertura (`GET`) não decide (`RN-187`). A confirmação explícita consome o link uma única vez para a versão exata (`RN-188`, `RNF-102`). O link é invalidado imediatamente quando uma decisão é registrada, quando a versão é substituída (`SUBSTITUIDA`), quando a OS é encerrada, quando seu prazo expira ou por revogação explícita. A proposta não expira automaticamente pelo tempo: permanece `AGUARDANDO_DECISAO` até autorização, recusa ou substituição. Caso o link expire enquanto a versão continuar vigente e `AGUARDANDO_DECISAO`, é possível reemitir link para essa mesma versão, sem revalidar links anteriores. Decisões simultâneas conflitantes ou tentativas de reuso de link consumido são rejeitadas.
- **OS-D05 — Registro de decisão presencial e de retirada:** na decisão presencial, o registro estruturado exige usuário autenticado da filial que coletou a manifestação, identificação do cliente, versão exata `vN`, data/hora, tipo de decisão (`AUTORIZADA` ou `RECUSADA`) e referência/observação auditável da confirmação explícita do cliente, com comprovante evolutivo. Na retirada (`ENCERRADA`), exige data/hora, usuário autenticado responsável pela entrega, identificação do cliente/recebedor, encerramento da custódia e emissão do recibo evolutivo (acompanhado do documento de garantia quando houver reparo concluído). Assinatura, fotos e anexos são opcionais no MVP, sem substituir o registro estruturado obrigatório.
- **OS-D06 — Preço previamente acordado e diagnóstico cobrável:** diagnóstico e orçamento precedem a execução (`RN-181`). Quando houver preço previamente acordado (`RF-151`, `RN-182`), dispensa-se orçamento discriminado formal, registrando-se proposta/termo versionado de preço fechado que continua exigindo confirmação explícita da versão pelo cliente antes da execução (`RN-183`). Eventual taxa de diagnóstico só pode ser exigida na recusa se tiver sido expressamente autorizada pelo cliente antes da avaliação (`RF-160`, `RN-204`).
- **OS-D07 — Custódia física e terceirização:** o equipamento do cliente é bem sob custódia da OS e nunca integra o cadastro ou o saldo de produtos/estoque da loja, nem mesmo como estoque de terceiros (`RN-179`, `RNF-104`). A terceirização exige autorização vigente da proposta, identificação do prestador externo e registros cronológicos separados de saída física (`EM_TERCEIRO`) e retorno físico (`EM_EXECUCAO`), com responsável, conferência e auditoria (`RF-155`, `RN-196`).
- **OS-D08 — Garantia individual:** a garantia é definida individualmente em cada OS concluída com reparo (`RF-158`, `RN-204`), sem presumir prazo único global fixo no sistema, com início na entrega efetiva do aparelho ao cliente (`ENCERRADA`), respeitados os direitos legais aplicáveis. Fica vinculada ao histórico e ao documento obrigatório de garantia entregue na retirada (`CA-81`, `CA-83`). OS encerrada é terminal: retorno em garantia gera nova OS vinculada à original. OS encerrada por recusa não gera garantia de reparo. Não se cria cancelamento administrativo sem tratamento da custódia física.
- **OS-D09 — Fronteira com estoque e consumo de peças:** peças utilizadas em reparo são produtos próprios previamente cadastrados e recebidos no estoque da filial (`RN-197`). Não há reserva antecipada de peças no MVP. A baixa ocorre exclusivamente no uso real durante `EM_EXECUCAO` sob autorização vigente (`RN-198`), efetuando uma única saída atômica e idempotente no módulo de estoque (informando OS, versão autorizada, produto/unidade, local físico elegível da filial, quantidade, ator e referência idempotente do uso), vedado saldo negativo ou duplicidade (`RN-199`, `RNF-105`, `CA-79`). Falha no estoque ou na auditoria reverte integralmente a operação. Estorno de baixa por apontamento incorreto ou interrupção é auditado e idempotente; a devolução ao saldo disponível depende de conferência física e condição adequada da peça, respeitadas as permissões do módulo de estoque.
- **OS-D10 — Fronteira com caixa, sinal e saldo:** sinal e saldo vinculam-se à OS, e cada pagamento efetivo seleciona um caixa aberto da filial, admitindo caixas distintos para sinal e saldo e contabilizando uma única vez no caixa escolhido (`RF-157`, `RF-163`, `RF-164`, `RN-200`–`RN-203`, `RNF-109`–`RNF-111`, `CA-80`, `CA-85`). A regra de eventual bloqueio financeiro da retirada após integração com caixa pertence à issue específica. Enquanto o módulo de caixa não estiver implementado e integrado, o módulo de OS registra apenas a referência/condição financeira da proposta, sem simular pagamento quitado, sem criar movimentação financeira fictícia e sem bloquear a retirada apenas pela ausência do módulo.
- **Contratos semânticos e casos de falha obrigatórios:** os nove comandos lógicos (`Registrar recebimento/OS`, `Registrar diagnóstico e proposta vN`, `Emitir link de decisão`, `Decidir proposta presencialmente`, `Decidir pelo link`, `Iniciar/atualizar execução`, `Registrar terceirização`, `Consumir peça` e `Registrar retirada`) e os casos de falha da seção 7 de `S04-01-OS-v0.2.md` integram os requisitos de verificação das issues de implementação da OS.

##### 3. Parâmetros complementares aprovados em 05/11/2026 — resolução documental de P-05

Matheus Pereira da Silva aprovou expressamente os cinco parâmetros residuais abaixo em 05/11/2026. Eles completam a especificação funcional da S04-01, sem atestar implementação ou testes de código.

| Item | Decisão funcional aprovada | Rastreabilidade |
|---|---|---|
| 1. Link e proposta | Link válido por 48 horas a partir da emissão; proposta sem expiração temporal automática, aguardando decisão até autorização, recusa ou substituição; reemissão para a versão vigente sem revalidar links anteriores. | OS-D04; CA-86 |
| 2. Permissões | Operacional da filial ativa realiza atendimento, demais eventos de custódia e publicação administrativa de proposta; envio e retorno de prestador externo, diagnóstico técnico (inclusive abertura para inspeção) e execução técnica ficam com técnico atribuído ou Administrador no contexto da filial ativa. Somente Administrador atribui técnico. | OS-D02/OS-D06/OS-D07; CA-76–78 |
| 3. Peças | Sem reserva antecipada no MVP; baixa só no uso efetivo após autorização válida; estorno auditado e idempotente; retorno ao saldo disponível condicionado à conferência física, condição adequada e permissões de estoque. | OS-D03/OS-D09; CA-79 |
| 4. Garantia | Início na entrega efetiva, respeitados direitos legais; OS encerrada terminal; retorno em garantia abre nova OS vinculada; nenhum cancelamento administrativo sem tratamento da custódia física. | OS-D01/OS-D08; CA-81/CA-84 |
| 5. Evidência presencial e caixa | Registro estruturado por usuário autenticado, identificação do cliente/recebedor e comprovante evolutivo; assinatura, fotos e anexos opcionais. Bloqueio financeiro na retirada após integração com caixa fica para a issue específica; até lá, sem pagamento fictício nem bloqueio apenas pela ausência do módulo. | OS-D05/OS-D10; CA-80/CA-83–85 |

##### 4. Complemento aprovado para peças da OS — D13-01 a D13-06 (13/11/2026)

- **D13-01 — Peça recebida:** saldo próprio disponível na filial e no local físico, sustentado por entrada ou ajuste positivo válido e auditado, comprova o recebimento para consumo. Produtos controlados por quantidade não exigem identificação de uma entrada específica por unidade. Produtos individualizados continuam sujeitos à identidade física, ao produto e à localização corretos.
- **D13-02 — Estorno:** o Administrador pode estornar parcial ou integralmente uma aplicação, com quantidade positiva, justificativa e chave idempotente. Cada estorno é um novo registro ligado ao uso e à saída originais; o consumo e o movimento de saída permanecem imutáveis. A soma estornada não excede a consumida, nem uma unidade individualizada pode ser estornada duas vezes. Repetição idêntica não causa novo efeito; chave com conteúdo ou ator divergente é rejeitada. Concorrência, histórico e auditoria devem preservar essas invariantes.
- **D13-03 — Conferência e devolução:** estorno deixa a quantidade pendente de conferência e não repõe estoque. Conferência `APTA` de peça fisicamente recuperada exige local ativo da mesma filial e cria nova entrada pelo motor de estoque, na mesma transação da conferência e auditoria. Conferência `INAPTA` registra a destinação e não gera saldo. A quantidade estornada pode ser dividida entre conferências aptas, inaptas e pendentes, sem dupla destinação de quantidade ou unidade física.
- **D13-04 — Permissões:** somente `ADMINISTRADOR` em filial ativa da própria empresa estorna, confere e devolve. Super Admin, usuário operacional comum e contexto consolidado não executam correções. O consumo segue OS-D02; até a integração real da #93, permanece restrito ao Administrador, sem atribuição técnica paralela.
- **D13-05 — Estados e versões:** estorno é permitido enquanto a OS estiver aberta e sem conclusão técnica definitiva, inclusive para uso de versão histórica durante nova proposta aguardando autorização. É bloqueado em `PRONTA_PARA_RETIRADA` e `ENCERRADA`. O estorno não altera proposta histórica nem exige nova autorização do cliente; nova aplicação com mudança material segue OS-D03 e exige autorização da nova versão.
- **D13-06 — Consulta:** leitura paginada das peças de uma OS apresenta uso, produto, local, versão autorizada, quantidades original, estornada, aplicada, devolvida, inapta e pendente, unidades físicas, saídas, devoluções, estornos, motivos, conferências, atores e horários. Administradores e operacionais com acesso à OS podem consultar apenas sua filial e empresa; Super Admin não acessa. A consulta não altera estoque ou estado e não expõe dados pessoais desnecessários nem segredos.

##### 5. Evidências privadas da OS — decisão de 03/12/2026

Por autorização expressa do responsável, o escopo funcional da [issue #66](https://github.com/korus-erp/korus-erp/issues/66), migrada da [issue acadêmica #119](https://github.com/STATURETECH/LTD.2026.2.031/issues/119), substitui o documento indisponível `Korus-S04-16-99-decisao-funcional-anexos-OS-2026-11-14.md`. Este adendo complementa RF-147, RN-178, RNF-104, RNF-108 e OS-D01–D10.

- A finalidade é documentar a condição do aparelho e os eventos da OS nas etapas de recepção, diagnóstico, terceirização e entrega. As evidências são opcionais. Checklist estruturado, custódia, autorização do cliente e comprovantes continuam a seguir seus contratos próprios.
- Cada OS admite até 15 anexos ativos. Uma reserva de upload ou uma exclusão pendente ocupa vaga até a resolução. Cada requisição envia um arquivo JPG/JPEG, PNG, WebP ou PDF de até 10.000.000 bytes. O objeto armazenado também deve respeitar esse teto.
- Administrador na filial ativa selecionada e operacional autorizado dessa filial podem adicionar, listar, visualizar imagens, baixar e excluir, inclusive arquivos de outro operacional da mesma filial, enquanto a OS não estiver encerrada. Em `ENCERRADA`, ambos podem consultar, visualizar imagens e baixar; nenhum perfil pode adicionar anexos. Somente o administrador da filial autorizada pode excluir excepcionalmente, com justificativa e auditoria, respeitando obrigações de conservação de evidências. Cada ação exige sessão válida e vínculo com a OS. Super Admin, outras empresas, outras filiais e filial inativa ficam fora do escopo de acesso. No consolidado, a operação de anexos requer selecionar a filial. Anexar evidências de diagnóstico ou terceirização não concede permissão de execução técnica ou de movimentação de custódia.
- Imagens mantêm orientação, resolução e detalhes relevantes, com conversão de cor para sRGB e remoção de metadados desnecessários, inclusive GPS. Preferir WebP lossless quando vantajoso e permitir JPEG de qualidade 92 quando as alternativas sem perdas forem inviáveis dentro de 10.000.000 bytes. Informar compressão com perdas ao usuário e não afirmar igualdade de pixels nesses casos. Armazenar uma única representação recodificada; não reutilizar segmentos binários da entrada. PDFs aceitos conservam os bytes integralmente e são oferecidos exclusivamente por download autenticado, nunca inline. A inspeção estrutural não substitui antimalware, que continua pendente para produção.
- A exclusão manual requer justificativa e auditoria. O conteúdo fica indisponível ao iniciar a exclusão. A confirmação da ausência física permite finalizar o registro e liberar a vaga. O histórico lógico da OS e da custódia permanece consultável.
- Conforme decisões D01–D05 de 05/12/2026, não se estabelece prazo automático de exclusão: retenção definitiva, preservação jurídica dos originais e eventual transferência internacional aguardam validação. Cada anexo tem `criadoEm` persistido no PostgreSQL, gerado pelo servidor e disponível na listagem autorizada. A aprovação local cobre implementação e testes com arquivos sintéticos. Não implementar backup, replicação, restauração de anexos nem expurgo automático. A ausência de backup é risco operacional aceito nesta etapa; isso não significa retenção indefinida juridicamente aprovada. Os backups do PostgreSQL permanecem inalterados. Upload concluído, exclusão solicitada/concluída e download exigem auditoria persistente; visualizações de imagens geram logs estruturados e acessos indevidos geram logs de segurança, sem conteúdo ou segredos.

### Domínio 10 — Auditoria e histórico

#### Requisitos funcionais

- **RF-166** — Auditar todas as alterações de dados, inclusive simples.
- **RF-167** — Registrar ator, data/hora, ação, empresa, filial, entidade, resultado e alterações.
- **RF-168** — Permitir consulta administrativa da auditoria da própria empresa dentro do escopo autorizado.
- **RF-169** — Disponibilizar tela central de auditoria operacional com autorização.
- **RF-170** — Filtrar eventos por período, usuário, ação, entidade e filial.
- **RF-171** — Permitir Super Admin consultar somente auditoria administrativa autorizada.
- **RF-172** — Registrar valores anteriores e novos relevantes com mascaramento.
- **RF-173** — Registrar logins e bloqueios como eventos de segurança.
- **RF-174** — Impedir edição/exclusão de auditoria pela interface.
- **RF-175** — Registrar correções como novos eventos.
- **RF-176** — Exibir linha do tempo de venda, transferência e OS.
- **RF-177** — Oferecer tela central e linha do tempo no escopo operacional.
- **RF-178** — Preservar registros conforme política de retenção aprovada.

#### Regras de negócio

- **RN-205** — Toda alteração persistida produz evento.
- **RN-206** — Evento contém contexto e resultado.
- **RN-207** — Administrador consulta auditoria da empresa exceto comercial SaaS.
- **RN-208** — Operacional consulta só operações autorizadas.
- **RN-209** — Tela central não amplia permissões.
- **RN-210** — Super Admin vê auditoria administrativa sem operações de tenants.
- **RN-211** — Evento não pode ser editado pela interface.
- **RN-212** — Correção acrescenta evento relacionado.
- **RN-213** — Valores anteriores e novos apenas de campos relevantes.
- **RN-214** — Nunca armazenar senhas, tokens e segredos.
- **RN-215** — Eventos de segurança específicos são login e bloqueio.
- **RN-216** — Demais alterações continuam auditadas.
- **RN-217** — A solicitação histórica de retenção indefinida é substituída pelos prazos funcionais de AUD-01; validação jurídica e de privacidade permanece obrigatória antes da produção (P-01).
- **RN-218** — MVP oferece consulta e filtros sem exportação.
- **RN-219** — Venda tem linha do tempo.
- **RN-220** — Transferência tem linha do tempo.
- **RN-221** — OS tem linha do tempo.

#### Requisitos não funcionais

- **RNF-114** — Aplicar autorização no backend.
- **RNF-115** — Relacionar alteração persistida e evento.
- **RNF-116** — Preservar ator e contexto.
- **RNF-117** — Excluir segredos inclusive de estruturas aninhadas.
- **RNF-118** — Proteger contra edição/exclusão por API.
- **RNF-119** — Correções não sobrescrevem.
- **RNF-120** — Super Admin não acessa dados operacionais.
- **RNF-121** — Filtros não ampliam acesso.
- **RNF-122** — Ordenar eventos por operação.
- **RNF-123** — Não eliminar registros sem política validada.
- **RNF-124** — Minimizar dados pessoais.
- **RNF-125** — Evitar duplicidade e contradição.

#### Critérios de aceite

- **CA-87** — Alterações simples são auditadas.
- **CA-88** — Evento registra contexto e campos relevantes sem segredo.
- **CA-89** — Admin vê só empresa autorizada.
- **CA-90** — Operacional vê apenas operações autorizadas.
- **CA-91** — Super Admin não vê operações tenant.
- **CA-92** — Correções acrescentam evento.
- **CA-93** — Logins e bloqueios são registrados.
- **CA-94** — Retenção depende de validação antes de produção.
- **CA-95** — Consulta e filtros sem exportação.
- **CA-96** — Linhas do tempo mostram só eventos autorizados.

#### Adendo normativo AUD-01–AUD-06 — MVP-10 (11/12/2026)

**Aprovação e precedência.** Matheus Pereira da Silva (@omaatheus) aprovou
expressamente as seis decisões abaixo em 11/12/2026. Este adendo complementa
RF-166–178, RN-205–221 e RNF-114–125, substituindo somente a solicitação histórica
de retenção indefinida de RN-217. Não presume revisão cruzada de Pedro Hayashida,
aprovação jurídica, homologação ou conclusão das issues de implementação.

**AUD-01 — Retenção.** Auditoria de negócio, vendas, caixa, estoque, administração
e assinaturas SaaS: **5 anos**. Eventos de segurança e autenticação: **12 meses**.
Logs técnicos: **30 dias**. Registros sujeitos a obrigações legais específicas
exigem classificação separada; anexos de OS aguardam deliberação própria. Os
prazos são decisões funcionais aprovadas, ainda sujeitos à validação jurídica e
de privacidade antes da produção. Esta entrega não implementa expurgo automático
de auditoria. Antes do vencimento dos prazos, deverá existir procedimento
específico autorizado de eliminação ou anonimização, incluindo backups, exceções
legais e rastreabilidade da autorização. Preservar a política técnica própria de
expurgo da telemetria agregada do limitador de login.

**AUD-02 — Acesso.** SUPER_ADMIN acessa exclusivamente auditoria administrativa e
comercial autorizada; não acessa vendas, estoque, caixa, clientes finais, OS ou
outros dados operacionais dos tenants. ADMINISTRADOR acessa a auditoria da própria
empresa no contexto autorizado, sem auditoria comercial das assinaturas SaaS.
OPERACIONAL acessa exclusivamente históricos autorizados de sua filial, sem
auditoria administrativa, comercial SaaS ou eventos de outra filial. As telas
centrais #99 e #100 permanecem adiadas.

**AUD-03 — Minimização e mascaramento.** Nunca registrar senhas, hashes de
credenciais, tokens, cookies, credenciais, segredos ou dados sensíveis de
pagamento. Omitir CPF, telefone, e-mail, endereço e outros dados pessoais quando
desnecessários; quando indispensáveis à rastreabilidade, mascará-los. Preferir
IDs internos de clientes e colaboradores, preservando a identificação necessária
do ator. Nunca gravar IMEI completo na auditoria. Restringir custos nas projeções
de auditoria e históricos de vendas conforme as permissões aprovadas. Selecionar
explicitamente os campos por caso de uso e tratar justificativas, motivos e
observações para reduzir exposição incidental, na gravação e na leitura. Regex e
listas de exclusão são defesa adicional, sem garantia absoluta de detecção de
PII ou segredos sob nomes arbitrários. Não mascarar globalmente os cadastros,
documentos e identificadores necessários às operações autorizadas.

**AUD-04 — Histórico operacional.** OPERACIONAL consulta as vendas autorizadas
da própria filial, inclusive de outros colaboradores: estados, responsáveis,
solicitações/decisões de desconto, cancelamentos, devoluções e valores comerciais
autorizados. Não recebe snapshot de custo, dados pessoais completos, JSON bruto
de auditoria, histórico administrativo do caixa nem eventos de outra
empresa/filial. Aplicar princípios equivalentes às OS autorizadas. Consultar um
evento não concede autorização para executar a operação correspondente.

**AUD-05 — Privacidade.** A contratante é controladora dos dados de seus clientes
conforme as atividades efetivamente realizadas; Korus é operador desses dados e
controlador de seus próprios tratamentos administrativos e comerciais. Acesso
técnico deve ser restrito, justificado e rastreável. Desenvolvimento usa somente
dados sintéticos. Solicitações de titulares serão atendidas administrativamente,
sem novo módulo ou portal. Bases legais, responsabilidades contratuais, política
de privacidade e validação jurídica continuam condicionantes de produção.

**AUD-06 — Imutabilidade.** As APIs não editam nem excluem auditoria; correções
produzem novos eventos relacionados. Preservar ausência de UPDATE, DELETE,
TRUNCATE e SELECT irrestrito de eventos_auditoria para korus_runtime, RLS ENABLE +
FORCE e auditoria na mesma transação da operação. Segregar eventos comerciais
antes de filtros, contagens, buscas, agregações e paginação. Sem exportação de
auditoria no MVP. Não modificar destrutivamente eventos históricos nesta entrega;
qualquer tratamento posterior depende de autorização específica.

**Dependências e aceite.** As issues de implementação de vendas/PDV (#84 e #89,
conforme o adendo VND) devem nascer aderentes a AUD-02, AUD-03, AUD-04 e AUD-06:
projeções explícitas por perfil, responsáveis identificáveis, nenhuma PII
desnecessária, nenhum snapshot de custo para OPERACIONAL ou JSON bruto, isolamento
de empresa/filial, segregação comercial anterior à contagem e rollback conjunto
em falha de auditoria. Esta entrega não implementa vendas ou PDV. A frente de
infraestrutura deverá garantir os 30 dias de logs técnicos na topologia real,
classificando separadamente registros de acesso sujeitos a obrigações legais;
limitar tamanho/quantidade de arquivos Docker não comprova retenção temporal.
Exportação CSV de produtos permanece distinta de exportação de auditoria.

**Estado de P-01/DC-08.** Decisão funcional aprovada; adequações técnicas e testes
locais são registrados separadamente no [relatório da MVP-10](../testes/mvp-10-auditoria-privacidade.md).
Validação jurídica/de privacidade permanece pendente e a condicionante de produção
continua aberta. Não há expurgo automático, procedimento de eliminação aprovado
ou revisão cruzada presumida.

### Domínio 11 — Assinaturas SaaS e condições comerciais

Os requisitos deste domínio, seus IDs e as regras de segregação permanecem como referência administrativa própria. A #137 e a #138 tratam da habilitação técnica por empresa. A contratação ou cobrança de módulos, os pacotes por segmento e a definição comercial permanecem fora desse recorte.

#### Requisitos funcionais

- **RF-179** — Cadastrar planos reutilizáveis.
- **RF-180** — Associar plano à empresa.
- **RF-181** — Configurar condições individuais.
- **RF-182** — Registrar mensalidade fixa e valor por usuário.
- **RF-183** — Contar todos os usuários cadastrados inclusive bloqueados/desativados.
- **RF-184** — Fotografar usuários no fechamento do ciclo.
- **RF-185** — Configurar ciclo mensal e vencimento por empresa.
- **RF-186** — Calcular primeiro período proporcional.
- **RF-187** — Registrar composição de valores contratados.
- **RF-188** — Alterar plano e preço com vigência no próximo ciclo.
- **RF-189** — Preservar histórico comercial.
- **RF-190** — Configurar descontos fixos ou percentuais com vigência.
- **RF-191** — Restringir gestão e consulta ao Super Admin.
- **RF-192** — Exibir empresas por plano, usuários cobráveis e valores contratados.

#### Regras de negócio

- **RN-222** — Só Super Admin administra planos.
- **RN-223** — Planos podem ser reutilizados.
- **RN-224** — Empresa admite condição individual.
- **RN-225** — Mensalidade é fixo mais preço por usuário e descontos.
- **RN-226** — Todos usuários cadastrados entram na contagem.
- **RN-227** — Bloqueio/desativação não reduz cobrança.
- **RN-228** — Fotografia no fechamento, sem proporcionalidade de usuários.
- **RN-229** — Ciclo mensal individual.
- **RN-230** — Vencimento definido pelo Super Admin.
- **RN-231** — Cobrança comercial inicia no cadastro com primeiro período proporcional.
- **RN-232** — Mudanças de plano/preço valem no ciclo seguinte.
- **RN-233** — Preservar histórico de vigências.
- **RN-234** — Desconto fixo/percentual por empresa com vigência e auditoria.
- **RN-235** — Admins e operacionais não consultam assinatura.
- **RN-236** — Indicadores somente dados reais.
- **RN-237** — Sem boleto, gateway ou bloqueio por inadimplência.
- **RN-238** — Sem registro de pagamentos SaaS.
- **RN-239** — Sem geração de cobranças.
- **RN-240** — Indicadores só três aprovados.
- **RN-241** — Não classificar inadimplência.
- **RN-242** — Preservar condições anteriores; Valor contratado não é receita recebida.

#### Requisitos não funcionais

- **RNF-126** — Restringir backend ao Super Admin.
- **RNF-127** — Auditar alterações comerciais.
- **RNF-128** — Usar dados reais em cálculos.
- **RNF-129** — Preservar fotografia do ciclo.
- **RNF-130** — Não sobrescrever vigências anteriores.
- **RNF-131** — Isolar empresas.
- **RNF-132** — Aplicar desconto sem duplicação.
- **RNF-133** — Usar decimal para moeda.
- **RNF-134** — Não expor dados operacionais.
- **RNF-135** — Indicadores derivados de registros reais.
- **RNF-136** — Interface não confunde contratado e recebido.
- **RNF-137** — Preservar histórico de condições.

#### Critérios de aceite

- **CA-97** — Planos reutilizáveis funcionam.
- **CA-98** — Mensalidade combina fixo e usuário.
- **CA-99** — Usuários bloqueados/desativados entram na foto.
- **CA-100** — Primeiro período proporcional e ciclo próprio.
- **CA-101** — Mudanças valem no ciclo seguinte.
- **CA-102** — Desconto respeita vigência.
- **CA-103** — Só Super Admin acessa.
- **CA-104** — Dashboard mostra três indicadores.
- **CA-105** — Sem pagamentos nem cobrança financeira.
- **CA-106** — Dashboard não exibe receitas recebidas.
- **CA-107** — Histórico comercial preserva vigências.

### Complementos RN-037–040 do Domínio 01 (numeração preservada)

- **RN-037** — Inativar filial revoga sessões dos usuários operacionais vinculados.
- **RN-038** — Usuário operacional de filial inativa não pode autenticar ou operar até transferência/reativação.
- **RN-039** — Reativação não restaura sessões antigas.
- **RN-040** — Exceção de transferência preexistente não reativa filial nem sessão operacional.

### Adendo transversal aprovado — segregação comercial e transferência excepcional

- **RN-243** — Eventos comerciais de assinatura são consultáveis exclusivamente pelo Super Admin, ainda que vinculados a uma empresa.
- **RN-244** — Consultas de auditoria dos demais perfis excluem eventos comerciais e detalhes inclusive por filtros, contagens e API.
- **RN-245** — Somente administrador da própria empresa confirma ou recusa por fluxo excepcional transferência enviada antes da inativação e pendente de recebimento.
- **RN-246** — Exceção não permite reativação implícita, acesso geral nem novas transferências envolvendo filial inativa.
- **RNF-138** — Segregação comercial é aplicada pelo backend antes de resultados, filtros e contagens.
- **RNF-139** — Fluxo excepcional valida empresa, transferência, estado e envio anterior à inativação no backend.
- **RNF-140** — Decisão excepcional preserva atomicidade, idempotência e rastreabilidade.
**CA-108 — Exclusividade da auditoria comercial:** Super Admin consulta alterações comerciais; Admin e operacional não veem evento ou detalhe, nem por API; Filtros e contagens não revelam eventos; Alterações continuam auditadas.
**CA-109 — Transferência excepcional:** Admin da própria empresa confirma/recusa transferência enviada antes da inativação e pendente; Operacional e administrador de outro tenant são rejeitados; Não há novas transferências envolvendo filial inativa; Confirmação movimenta uma vez; recusa mantém trânsito; Filial continua inativa; evento é auditado.

### Identificadores fora do MVP

- **RF-193** — reservado/cancelado: controle de pagamentos de assinaturas.
- **RF-194** — reservado/cancelado: indicadores de cobranças emitidas, recebidas e pendentes.

## 4. Matriz de permissões — referência normativa

| Capacidade | Super Admin | Administrador da empresa | Operacional |
|---|---|---|---|
| Cadastrar empresas | Sim | Não | Não |
| Consultar e administrar a configuração de módulos por empresa (MOD-01-R04) | Sim, no escopo administrativo | Não | Não |
| Criar administradores | Sim | Não | Não |
| Cadastrar/editar usuários operacionais | Não | Própria empresa | Não |
| Bloquear/desbloquear contas administrativas | Sim | Não | Não |
| Bloquear/desbloquear usuários operacionais | Não | Somente da própria empresa na filial ativa selecionada | Não |
| Desativar contas (fora do fluxo de bloqueio/desbloqueio) | Sim | Não | Não |
| Administrar filiais | Não; sem cadastro individual | Própria empresa | Não |
| Selecionar filial de escrita | Não | Ativa da própria empresa | Filial vinculada |
| Todas as filiais | Não | Leitura de filiais ativas | Não |
| Abrir/fechar caixa | Não | Sim | Não |
| Vender e operar estoque | Não | Filial ativa selecionada | Filial vinculada e ativa |
| Administrar cadastro e estado de locais (LF-01) | Não | Filial ativa selecionada | Não |
| Consultar/utilizar locais nas operações autorizadas (LF-01) | Não | Filial ativa selecionada | Filial vinculada e ativa |
| Confirmar reconciliação de estoque individualizado (RC-01) | Não | Filial ativa selecionada | Não; apenas consulta autorizada |
| Aprovar desconto excedente | Não | Sim | Não |
| Gerenciar venda própria e consultar vendas da filial ativa | Não | Sim, na filial ativa selecionada | Sim, na filial vinculada e ativa |
| Gerenciar carrinho de outro vendedor | Não | Sim, na filial ativa selecionada | Não |
| Cancelar venda concluída, devolver, estornar e autorizar reposição | Não | Sim, na filial ativa selecionada | Não |
| Configurar políticas comerciais e consultar custo histórico de venda | Não | Sim, no escopo autorizado | Não |
| Consultar vendas consolidadas de filiais ativas | Não | Somente leitura | Não |
| Executar OS | Não | Sim | Apenas técnico atribuído |
| Consultar auditoria operacional | Não | Própria empresa, exceto comercial SaaS | Operações autorizadas |
| Consultar auditoria comercial SaaS | Sim | Não | Não |
| Gerenciar planos e condições SaaS | Sim | Não | Não |
| Confirmar/recusar transferência preexistente com filial inativa | Não | Somente fluxo excepcional | Não |

**Invariantes:** permissões sempre no backend; Super Admin não vê dados operacionais nem cadastro individual de filiais; técnico não é novo perfil; filial inativa só admite exceção pontual de transferência preexistente.

Operações de módulos habilitáveis também exigem a capacidade aplicável conforme MOD-01. As permissões de perfil e as restrições de filial da matriz continuam cumulativas.

### 4.1. Matriz de campos cadastrais editáveis por perfil — decisão da Sprint 02

Esta matriz formaliza a decisão aprovada pela equipe para os campos cadastrais do MVP. “Criar” indica preenchimento na criação; “editar” indica alteração posterior autorizada; “visualizar” indica leitura autorizada. Os controles devem ser aplicados no backend.

| Entidade | Campo | Obrigatoriedade no cadastro | Super Admin | Administrador da Empresa |
|---|---|---|---|---|
| Empresa | `razaoSocial` | Obrigatório | Criar, visualizar e editar | Visualizar; não editar |
| Empresa | `nomeFantasia` | Obrigatório | Criar, visualizar e editar | Visualizar; não editar |
| Empresa | `cnpj` da Empresa (matriz) | Obrigatório | Criar, visualizar e editar conforme as regras de integridade do onboarding | Visualizar; nunca editar |
| Empresa | `status` | — | Administrar | Somente visualizar |
| Empresa | `id`, `createdAt`, `updatedAt` | — | Técnicos; não são livremente editáveis | Técnicos; não são livremente editáveis |
| Filial | `nome` | Obrigatório | Criar somente a primeira Filial durante o onboarding; não administrar individualmente após o onboarding | Administrar, limitado à própria empresa |
| Filial | `cnpj` | Obrigatório | Criar somente a primeira Filial durante o onboarding; não administrar individualmente após o onboarding | Administrar, limitado à própria empresa e à mesma raiz da Empresa |
| Filial | `endereco` | Obrigatório | Criar somente a primeira Filial durante o onboarding; não administrar individualmente após o onboarding | Administrar, limitado à própria empresa |
| Filial | `contato` | Obrigatório | Criar somente a primeira Filial durante o onboarding; não administrar individualmente após o onboarding | Administrar, limitado à própria empresa |
| Filial | `ativa` | — | Criar somente a primeira Filial durante o onboarding; não administrar individualmente após o onboarding | Administrar conforme as regras de estado e da última filial ativa |
| Filial | `id`, `empresaId`, `createdAt`, `updatedAt` | — | Técnicos; não são livremente editáveis | Técnicos; não são livremente editáveis |

### 4.2. Onboarding da Empresa e da primeira Filial

A Empresa e sua primeira Filial são criadas atomicamente. Durante o onboarding, o Super Admin informa razão social, nome fantasia e CNPJ da Empresa, além de nome, definição de CNPJ, endereço e contato da primeira Filial.

Para o CNPJ da primeira Filial, o Super Admin pode:

1. usar exatamente o mesmo CNPJ da Empresa; nesse caso, somente uma Filial pode compartilhar exatamente esse CNPJ e a unidade representa operacionalmente a matriz; ou
2. usar CNPJ próprio de Filial; nesse caso, o CNPJ deve possuir a mesma raiz de CNPJ da Empresa.

As Filiais com CNPJ próprio sempre preservam a raiz da Empresa. A mesma regra de raiz vale para qualquer edição autorizada: o Administrador da Empresa pode editar o CNPJ de uma Filial, mas não pode alterá-lo para outra raiz e nunca pode alterar o CNPJ da Empresa. Havendo Filiais com CNPJ próprio, o CNPJ da Empresa não pode ser alterado para outra raiz.

A criação da Empresa com a unidade-matriz que compartilha seu CNPJ, bem como a alteração conjunta desses dados quando aplicável, ocorre atomicamente. As regras de integridade do CNPJ devem ser validadas no backend durante a criação e nas alterações autorizadas. Durante o onboarding, o Super Admin manipula os dados da primeira Filial; após o onboarding, não possui gestão individual de Filial. O Administrador da Empresa administra os dados cadastrais das filiais exclusivamente dentro do próprio tenant.

## 5. Matriz de rastreabilidade

### 5.1. Rastreabilidade integral por domínio e faixa

A matriz a seguir vincula todos os RFs ativos ao conjunto de regras, RNFs e critérios de seu domínio. Trata-se de cobertura por fluxo/domínio, **não prova de correspondência um-a-um entre itens**. A associação individual deverá ser conferida na revisão editorial; não se presume que cada CA isolado valide todos os RFs.

| Domínio | RFs ativos | RNs | RNFs | CAs |
|---|---|---|---|---|
| 01 — Multi-tenancy, hierarquia e permissões | RF-001–018 | RN-001–018; RN-037–040 | RNF-001–009 | CA-01–08 |
| 02 — Autenticação e sessões | RF-019–035 | RN-019–036 | RNF-010–017 | CA-09–18 |
| Adendo LOGIN-RL-01 (MVP-03A → MVP-03B #71) | RF-019 | LOGIN-RL-01-R01–R10; preserva RN-023–025 | RNF-010/015/016/017 | LOGIN-RL-01-CA01–CA27 |
| 03 — Super Admin | RF-036–051 | RN-041–059 | RNF-018–030 | CA-19–28 |
| 04 — Empresas e filiais | RF-052–067 | RN-060–083 | RNF-031–044 | CA-29–35 |
| 05 — White-label | RF-068–083 | RN-084–100 | RNF-045–056 | CA-36–44 |
| 06 — Produtos e categorias | RF-084–097 | RN-101–119 | RNF-057–067 | CA-45–51 |
| 07 — Estoque e transferências | RF-098–117 | RN-120–144 | RNF-068–081 | CA-52–61 |
| 08 — Vendas e caixa | RF-118–143 | RN-145–175 | RNF-082–097 | CA-62–74 |
| Adendo VND-01–VND-09 (MVP-02) | RF-118–143; LF-01/RC-01/DC-01/DC-03 conforme o vínculo | RN-145–175 e invariantes VND | RNF-082–097 | CA-62–74; cenários de verificação do adendo |
| 09 — Ordens de serviço | RF-144–165 | RN-176–204 | RNF-098–113 | CA-75–86 |
| 10 — Auditoria e histórico | RF-166–178 | RN-205–221 | RNF-114–125 | CA-87–96 |
| 11 — Assinaturas SaaS e condições comerciais | RF-179–192 | RN-222–242 | RNF-126–137 | CA-97–107 |
| Adendo CT-01 | RF-168–171; RF-191 | RN-243–244 | RNF-138 | CA-108 |
| Adendo CT-02 | Domínios 04 e 07 | RN-245–246 | RNF-139–140 | CA-109 |
| Adendo LF-01 | RF-098–105; LF-01-R01–R12 | RN-120–127; LF-01-R01–R10 | RNF-068–069/072/076–079; LF-01-R11–R12 | LF-01-CA01–CA10 |
| Adendo RC-01 (#55) | RF-094/098–103/117; RC-01-R01–R07 | RN-125/141–142; RC-01-R01–R07 | RNF-064/068–069/076–079/081 | RC-01-CA01–CA06 |

### 5.2. Relações críticas verificáveis

- RF-166/167 → RN-205/206 → RNF-114/115/117 → CA-87/88: registro e conteúdo de auditoria.
- RF-168/169/170/171/191 → RN-207–210/243/244 → RNF-114/120/121/138 → CA-89–91/103/108: segregação de auditoria comercial.
- RF-184 → RN-226–228 → RNF-129 → CA-99: fotografia de usuários.
- RF-192 → RN-235/239/242 → RNF-135/136 → CA-104/106: indicadores contratados sem pagamentos.
- RF-098–117 → RN-120–144/245/246 → RNF-068–081/139/140 → CA-52–61/109: transferência excepcional e trânsito.
- RF-118–143 → RN-145–175 → RNF-082–097 → CA-62–74: reservas, caixa e devolução.
- VND-01–VND-09 → RF/RN/RNF/CA discriminados na tabela de rastreabilidade do adendo do Domínio 08; P-09/P-10 permanecem abertas para revisão editorial individual.
- RF-144–165 → RN-176–204 → RNF-098–113 → CA-75–86: OS, autorização, peças e pagamentos.

## 6. Dependências e sequência de implementação

1. Fundação: empresas/filiais, isolamento, perfis, autenticação e sessões; infraestrutura de auditoria desde o início.
2. Super Admin, convites, white-label e contratos SaaS (sem faturamento).
3. Categorias, produtos, unidades físicas, estoque e transferências.
4. Vendas, reservas, caixas, cancelamentos e devoluções.
5. OS, autorização por versão, terceirização, peças, pagamentos e custódia.

Essa sequência registra o encadeamento do MVP acadêmico. Para habilitação por empresa, a matriz do MOD-01 rege as dependências efetivas. As issues #139–141 podem avançar nos recortes independentes e integram a autorização modular para o aceite das capacidades afetadas.

## 7. Pendências explícitas — não são novas decisões aprovadas

| ID | Pendência | Marco |
|---|---|---|
| P-01 | AUD-01–06 aprovadas funcionalmente; implementação/testes locais registrados na MVP-10; validação jurídica/de privacidade e procedimento autorizado de término de tratamento pendentes | Condicionante de produção aberta; antes da implantação |
| P-02 | Definir fórmula proporcional, arredondamento e vencimento em meses curtos | Antes do cálculo SaaS |
| P-03 | Definir correspondência de produtos independentes e deduplicação em transferências | Antes de transferências |
| P-04 | **Resolvida documentalmente em 05/12/2026:** VND-01–VND-09 consolidam estados, reservas, expiração, conclusão, ajustes, pagamentos, cancelamentos e devoluções no adendo do Domínio 08, com aprovação funcional de Matheus Pereira da Silva e revisão cruzada de Pedro Hayashida confirmada pelo responsável. | Implementar e validar na #84 (MVP-15) e integrar interface na #89 (MVP-20A); resolução documental não comprova implementação |
| P-05 | **Resolvida documentalmente em 05/11/2026:** estados OS, versões de autorização, peças e custódia consolidados em OS-D01–OS-D10; Matheus Pereira da Silva aprovou expressamente os cinco parâmetros complementares da subseção 3 do Domínio 09. A regra de bloqueio financeiro após integração com caixa pertence à issue específica. | Implementar e validar nas issues de OS; resolução documental não atesta implementação |
| P-06 | **Parcialmente resolvida documentalmente em 05/12/2026 (revisada em 12/12/2026 para dev local isolado):** LOGIN-RL-01 define rate limit de login e requisitos de topologia confiável aprovados por Matheus, com `LOGIN_RATE_LIMIT_ENABLED=false` restrito a desenvolvimento local isolado sem proxy externo e proteção habilitada por padrão e obrigatória em homologação/produção; revisão cruzada de Pedro prevista. Preservadas as decisões implementadas/registradas nos contratos de autenticação, convites, recuperação e Minha Conta, sem reabri-las ou declarar todas as políticas de segurança encerradas. | Implementar/testar na MVP-03B (#71); comprovar topologia antes da homologação; demais parâmetros de segurança seguem seus marcos, com revisão antes de produção |
| P-07 | Formalizar matriz de campos cadastrais editáveis por perfil | Resolvida em 04/10/2026; aplicar antes das APIs cadastrais |
| P-08 | Escopo de unicidade IMEI e identidade de unidade física | Resolvida em 23/10/2026 pela complementação da DC-01; aplicar antes do estoque de aparelhos |
| P-09 | Conferir associação individual RF → RN/RNF/CA, sem criar requisitos artificiais | Revisão de rastreabilidade com a equipe, antes de considerar a matriz individual completa |
| P-10 | Conferir redação individual reconstruída dos Domínios 01–09 contra registros aprovados | Revisão editorial com a equipe; registrar eventuais correções em versão posterior |
| P-11 | Procedimento de reconciliação de unidades e saldos sem presumir vínculos, inclusive permissões e tratamento de divergências | Resolvida documentalmente em 23/10/2026 por RC-01; implementar e validar na #55 antes de liberar produtos divergentes |

## 8. Registro de aprovação e controle de pendências

**Decisão:** Documento 02, versão 1.1, aprovado pela equipe LTD.2026.2-031, incorporando em 04/10/2026 a resolução da P-07 conforme confirmação comunicada nesta conversa.

**Adendo DC-01:** em 23/10/2026, a equipe aprovou para a Issue #53 as convenções de identidade da unidade física e de representação, normalização, validação, opcionalidade, unicidade e confidencialidade do IMEI registradas neste documento e no Documento 03 vigente.

**Revisão 1.2 — LF-01 e RC-01:** incorpora as decisões sobre locais físicos aceitas pela equipe em 23/10/2026, conforme confirmação de Pedro e comentário na #62, e o procedimento de reconciliação da #55 confirmado por Pedro nesta revisão. Mantém os IDs e as aprovações anteriores; adiciona LF-01-R01–R12, LF-01-CA01–CA10, RC-01-R01–R07 e RC-01-CA01–CA06. P-11 fica resolvida documentalmente no alcance de RC-01; execução e validação pertencem à #55. Aprovação documental não comprova implementação, migração ou testes executados.

**Consolidação normativa S04-01 (04–05/11/2026):** incorpora no Domínio 09 as regras funcionais, a decomposição de estados, a matriz de transições obrigatórias, o versionamento imutável da proposta, a mecânica de invalidação/reemissão de links, o rastreamento de custódia/terceirização, as fronteiras com estoque e caixa e os contratos semânticos aprovados por Matheus Pereira da Silva em 04/11/2026 (`S04-01-OS-v0.2.md`), com a readequação explícita do processo de aceite orientada pelo responsável em 05/11/2026 (dispensando nova rodada de aprovação por Moretto e Hayashida e remetendo a revisão técnica às issues de implementação, sem atribuir aprovação aos demais integrantes). Em 05/11/2026, Matheus aprovou expressamente os cinco parâmetros complementares da subseção 3 do Domínio 09; P-05 fica resolvida documentalmente e a S04-01 concluída em especificação, sem comprovar implementação ou testes executados.

**Alcance histórico até a versão 1.4:** aprovação do catálogo consolidado, da matriz normativa de permissões, da matriz de campos cadastrais da seção 4.1 e das correções transversais CT-01 e CT-02. P-07, P-08 e P-05 foram resolvidas nos alcances e datas acima. A referência histórica à P-04 como pendente foi substituída pela revisão 1.5; P-01 a P-03, P-06, P-09 e P-10 permanecem explícitas nos marcos da seção 7. A aprovação não equivale à validação jurídica da retenção, à definição das demais convenções pendentes ou à comprovação de rastreabilidade individual integral.

**Revisão 1.4 — permissões da terceirização (13/11/2026):** por decisão expressa do responsável pelo projeto nesta solicitação de finalização do PR #117 / Issue #93, o envio físico a prestador externo e o retorno à filial passam a exigir Administrador no contexto da filial ativa ou técnico operacional atribuído à OS. Atualizados apenas OS-D02, as duas linhas correspondentes de OS-D01 e o parâmetro 2 da subseção 3. A publicação administrativa por operacional da filial ativa, a atribuição exclusiva pelo Administrador, a restrição de diagnóstico/execução e a vedação de acesso ao Super Admin permanecem. Esta revisão substitui apenas a permissão anterior de logística física por qualquer operacional; as demais decisões S04-01 de 04–05/11/2026 continuam vigentes.

**Revisão 1.5 — MVP-02 (05/12/2026):** Matheus Pereira da Silva (@omaatheus) aprovou expressamente VND-01 a VND-09 e a neutralidade comercial do núcleo de vendas e caixa. A revisão cruzada de Pedro Hayashida (@Hayasshida) foi confirmada pelo responsável funcional nesta solicitação, sem link, assinatura ou horário informado. P-04 fica resolvida apenas em especificação. O adendo do Domínio 08 e o Documento 03 v1.8 registram as decisões e as incompatibilidades técnicas a resolver na #84; a #89 depende dos contratos implementados. Não se atribui aprovação de código, migrations, testes ou homologação a essa deliberação.

**Controle de mudanças:** preservar esta versão como referência funcional. Registrar decisões sobre pendências e alterações posteriores em revisão versionada, sem sobrescrever silenciosamente requisitos aprovados.

**Revisão 1.6 — MVP-03A/P-06 (05/12/2026):** incorpora LOGIN-RL-01 no Domínio 02, com aprovação funcional e técnica de Matheus Pereira da Silva (@omaatheus) e revisão cruzada de Pedro Hayashida (@Hayasshida) prevista, sem aprovação atribuída. P-06 fica parcialmente resolvida somente no recorte efetivamente especificado. A auditoria estática e as ressalvas estão em [Autenticação — auditoria MVP-03A](../../backend/src/auth/AUTENTICACAO.md#auditoria-mvp-03a--05122026). Meios técnicos no Documento 03 v1.9. Implementação/testes na #71; nenhum código ou ambiente foi alterado por esta atividade, nem implementação ou homologação atestada. Permanecem as resoluções e os adendos anteriores, inclusive MVP-02, S04-01 e anexos privados.

**Revisão 1.7 — MVP-10 (12/12/2026):** consolida AUD-01–06 aprovadas por Matheus em 11/12/2026, sem alterar requisitos alheios. P-01 mantém aberta a validação jurídica/de privacidade e a condicionante de produção. Adequações e testes locais são evidências técnicas, não homologação nem revisão cruzada de Pedro.

**Revisão 1.8 — Desenvolvimento local isolado em LOGIN-RL-01 (12/12/2026):** registra a autorização de Matheus Pereira da Silva (@omaatheus) para a configuração privada `LOGIN_RATE_LIMIT_ENABLED` restrita ao desenvolvimento local isolado (serviços HTTP locais e banco `korus_dev` local), eliminando a exigência de proxy reverso externo na rotina local sem inventar endereços IP e sem flexibilizar homologação, ambientes compartilhados ou produção. P-06 continua parcialmente resolvida.

**Revisão 1.9 — Identificação em vendas (16/12/2026):** registra a decisão do responsável nesta sessão de permitir venda sem cliente até a conclusão e, quando houver identificação, aceitar CPF ou CNPJ válido no mesmo campo. O contrato HTTP está em `backend/src/vendas/CONTRATOS.md`. A regra da OS permanece própria.

## Adendo MOD-01 — Contrato prioritário da Issue 138

A [#137](https://github.com/korus-erp/korus-erp/issues/137) consolida as decisões da [minuta histórica v0.5](Korus-consolidacao-modular-v0.5.md) e as oito propostas aprovadas por Matheus Pereira da Silva em 21/12/2026. A revisão técnica de Pedro Hayashida e o aceite conjunto registrado na issue permanecem pendentes. A [#138](https://github.com/korus-erp/korus-erp/issues/138) implementará a fundação modular conforme o [Documento 03](../arquitetura/03-arquitetura-tecnica-v1.4.md#17-garantias-técnicas-do-mod-01).

### Catálogo, disponibilidade e dependências

**MOD-01-R01 — Matriz.** Plataforma agrega autenticação, sessões, multi-tenancy, empresas, filiais, usuários, permissões, auditoria, Super Admin e gestão de módulos. A fundação é obrigatória e todo módulo habilitável depende dela implicitamente. White-label pertence à Plataforma como capacidade transversal habilitável. Negócio reúne as demais capacidades da tabela. Integrações comporta serviços externos, incluindo websites exclusivamente desenvolvidos pela Fluxo, cuja integração fica fora da sprint (D09). Agrupamentos orientam a organização do produto. A habilitação é individual por módulo, sem pacotes por segmento.

| Agrupamento | Capacidade | Código canônico | Default para nova empresa | Dependências obrigatórias adicionais | Integração opcional aprovada | Referência de disponibilidade para a #138 | Superfície a proteger |
|---|---|---|---|---|---|---|---|
| Plataforma | Fundação | — | Obrigatória | — | — | Fundação vigente. Gestão modular na #138 | Autorização vigente e gestão modular restrita ao Super Admin |
| Negócio | Catálogo | `CATALOGO` | true | Nenhuma | — | Produtos, categorias e importação existentes | Produtos, categorias, importação, exportação e seus consumidores |
| Negócio | Estoque | `ESTOQUE` | true | Catálogo | — | Estoque, locais, reservas e unidades existentes | Locais, unidades, saldos, movimentos, transferências e agregados |
| Negócio | Clientes | `CLIENTES` | true | Nenhuma | — | Cadastro integrado ao PDV existente. Capacidade autônoma na #139 | Cadastro, consulta, busca e vínculo no PDV conforme a operação autorizada |
| Negócio | Vendas e Caixa | `VENDAS_CAIXA` | true | Catálogo e Estoque | Clientes | Núcleos de venda e caixa existentes | PDV, políticas, históricos, comprovantes, pagamentos, pós-venda e caixa |
| Negócio | Ordens de Serviço | `ORDENS_SERVICO` | false | Clientes, Estoque e Vendas e Caixa | — | Fluxos de OS existentes | OS, documentos, anexos e links públicos conforme MOD-01-R06 |
| Negócio | Orçamentos | `ORCAMENTOS` | false | Catálogo | Clientes, Estoque e White-label | Rascunhos após prova da #160 | Lista, detalhe e edição. Demais superfícies conforme entrega da #141 |
| Negócio | Encomendas | `ENCOMENDAS` | false | A especificar | — | Prevista | A especificar |
| Negócio | Entregas | `ENTREGAS` | false | A especificar | — | Prevista | A especificar |
| Negócio | Fiscal | `FISCAL` | false | A especificar | — | Prevista | A especificar |
| Plataforma | White-label | `WHITE_LABEL` | false | Nenhuma | — | A verificar na #140 antes de habilitar para a piloto | Administração do tema e projeções autorizadas no sistema autenticado, documentos não fiscais e página externa de autorização de OS |

O backend valida a configuração integral, com grafo explícito e acíclico. Rejeita ativação sem pré-requisito e retirada de pré-requisito de dependente que permaneça ativo. Alterações em conjunto exigem seleção explícita e estado final válido. Dependências e dependentes jamais sofrem alteração automática em cascata. Vendas e Caixa compartilham uma habilitação por empresa, com responsabilidades técnicas próprias.

O PDV continua operando sem identificação, inclusive na conclusão. Quando Clientes estiver habilitado e a operação for autorizada, VND-04 rege o vínculo opcional por CPF ou CNPJ válido, inclusive alfanumérico. Quando estiver desabilitado, o PDV mantém os fluxos permitidos sem cliente e bloqueia cadastro, busca e demais funções exclusivas de Clientes, inclusive por rotas de Vendas. Preservar vínculos, dados e fotografias históricas necessárias aos documentos próprios autorizados de Vendas, com minimização e sem oferecer acesso indireto ao cadastro. VND-03 mantém pagamento integral na conclusão.

A dependência de OS foi conferida no [contrato vigente](../../backend/src/ordens-servico/CONTRATOS.md). OS guarda identificação própria do cliente (CPF, nome e telefone) como fotografia. Peças usam o participante do Estoque e recebimentos e devoluções usam o Caixa nas fronteiras transacionais existentes. A dependência sobre Clientes é condição de habilitação do produto e preserva a fotografia própria. A dependência sobre Vendas e Caixa dá acesso ao participante de Caixa sem exigir que uma OS origine uma venda ou siga as regras de pagamento de VND.

**MOD-01-R02 — Identidade e disponibilidade.** Códigos da tabela são canônicos e independem de idioma, rótulo e segmento. Catálogo normativo, disponibilidade efetiva no produto e habilitação por empresa são informações distintas. Confirmar a disponibilidade da superfície entregue antes de habilitar um módulo. Um default `true` só se aplica a capacidades disponíveis. Preservar os fluxos existentes no backfill, inclusive a integração de Clientes já utilizada pelo PDV, sem expor capacidades autônomas ainda indisponíveis.

### Configuração, sessão e autorização

**MOD-01-R03 — Segmento cadastral.** A #138 inclui campo opcional e exclusivamente informativo. Segmento não determina disponibilidade, defaults, habilitação, permissão, navegação, regra de negócio, validação de produto ou pacote comercial. Tipo, tamanho e representação dependem da modelagem da #138.

**MOD-01-R04 — Gestão e auditoria.** Somente Super Admin consulta e administra a configuração modular da empresa. A habilitação é booleana por empresa e vale para todas as filiais, sem ajustes por menu, filial, usuário ou operação. Perfis e permissões são independentes. Alterações efetivas exigem justificativa textual, validação integral no servidor e proteção contra concorrência. Configuração e auditoria são persistidas atomicamente. O evento identifica ator, empresa, módulos efetivamente alterados, configuração anterior/posterior, justificativa, instante, escopo e metadados vigentes, com a minimização de AUD-01–06. A operação administrativa permanece restrita à configuração e não dá acesso a dados operacionais. Planos, preços, assinaturas, mensalidades e cobrança seguem deliberação própria.

**MOD-01-R05 — Fotografia modular.** Capturar a configuração coerente e válida no login individual, na mesma transação que cria a sessão opaca. Persistir no servidor uma fotografia imutável durante a sessão, consistente após reinício e sob concorrência com a gestão modular. Alteração de módulos aplica-se aos novos logins. Sessões ativas conservam a fotografia e não são revogadas por essa alteração. A regra vigente de sessão única continua aplicável ao novo login. Revogação, expiração, inatividade, bloqueio pessoal e empresarial, estado de filial, escopo, perfil e permissões seguem as verificações vigentes, inclusive Origin/CSRF, isolamento tenant e LOGIN-RL-01. A projeção ao frontend contém somente as capacidades autorizadas da sessão. Cookies, headers e demais entradas do cliente não definem a fotografia.

**MOD-01-R06 — Desativação, reativação e obrigações internas.** Permitir desativação mesmo com operações pendentes, respeitada a matriz. Preservar dados, histórico, relacionamentos, saldos, movimentações, documentos, vínculos referenciais e auditoria. Para sessões às quais a alteração já se aplica, negar listagens, buscas, consultas, históricos, detalhes, escritas, exportações, documentos, URLs, APIs e dados em widgets ou agregados, inclusive acesso indireto por outros módulos. Pendências de operação humana podem exigir reativação. Reativar sem recriar registros, duplicar efeitos ou reabrir operações finalizadas.

Manter expiração automática de reservas vencidas, auditoria, segurança e manutenção estritamente necessárias à integridade, conforme os contratos técnicos existentes. A desativação por si não fecha caixa, cancela venda, descarta pendência, estorna valores ou ajusta estoque. Estoque, vendas, caixa e OS conservam suas invariantes transacionais. Processos internos usam capacidades restritas e preservam o escopo e as regras de integridade. Os links públicos de proposta de OS, sem sessão autenticada equivalente, observam imediatamente a configuração atual de `ORDENS_SERVICO` nas consultas e comandos. A resposta permanece neutra e a reativação não restaura links expirados, consumidos ou revogados.

**MOD-01-R07 — Implantação incremental.** Fazer backfill explícito para empresas existentes, preservando capacidades disponíveis e histórico. Aplicar defaults de novas empresas na criação transacional, junto com a empresa e a primeira filial. Ausência, inconsistência ou invalidade da configuração esperada bloqueia a concessão de acesso modular. A #138 define e testa a transição controlada de sessões preexistentes, sem concessão implícita, e um plano de implantação e rollback que preserve os controles de segurança. Usar migrations versionadas. Preservar bancos, tabelas, empresas, históricos e registros de teste. Reset, drop, exclusão, limpeza automática e soft delete sem autorização específica ficam vedados.

**MOD-01-R08 — Contrato HTTP.** Em operação autenticada, com contexto empresarial válido e demais autorizações aplicáveis satisfeitas, módulo necessário desabilitado retorna HTTP 403 com `code: MODULE_DISABLED` e `message: Este módulo não está habilitado para a empresa.` Preservar `{ statusCode, code, message, requestId }` e o código no BFF. Manter erros vigentes de autenticação, perfil, escopo, filial e estado operacional. A resposta não revela outro tenant ou recurso fora da autorização. Rotas públicas preservam respostas neutras conforme sua política.

**MOD-01-R09 — Neutralidade e evolução.** Usar catálogo universal, mecanismos compartilhados onde houver compatibilidade e fluxos próprios por módulo. O dono de cada entidade realiza suas mutações por contrato interno, com adaptação incremental da organização existente. Um único frontend deriva as páginas e navegação das capacidades autorizadas. Telefonia e assistência técnica preservam seus fluxos. A loja de móveis fornece necessidades verificáveis como cliente piloto.

### Critérios de aceite da fundação modular

| ID | Evidência requerida na #138 |
|---|---|
| **MOD-01-CA01** | Duas empresas com configurações independentes. A mesma configuração vale em todas as suas filiais. Novas empresas recebem defaults disponíveis no commit de criação. Fundação permanece ativa e catálogo futuro indisponível não é ativável. |
| **MOD-01-CA02** | Rejeitar grafo inválido, dependência ausente, retirada de pré-requisito e escrita concorrente incompatível. Confirmar uma única habilitação de Vendas e Caixa e venda sem cliente com Clientes desligado. Preservar VND-03/04, histórico de venda e regras próprias de OS. |
| **MOD-01-CA03** | Somente Super Admin altera a configuração com justificativa e sem acesso operacional. Antes/depois e ator registrados apenas em alteração efetiva. Falha na auditoria ou na persistência reverte ambas. Segmento cadastral não muda o comportamento. |
| **MOD-01-CA04** | Duas sessões de usuários distintos da mesma empresa podem ter fotografias válidas diferentes. Novo login recebe configuração coerente mesmo sob concorrência e reinício. Sessão única, revogação, bloqueios, inatividade, perfil, filiais e expiração continuam efetivos. |
| **MOD-01-CA05** | API, BFF, URL direta, documentos, navegação, outras funcionalidades e agregações respeitam o módulo e o escopo autorizado. Resposta 403 com envelope e mensagem aprovados quando aplicável. Acesso fora de escopo não revela recurso ou empresa. |
| **MOD-01-CA06** | Desativação com pendência preserva registros, saldo e ledger, sem fechamento de caixa nem estorno automático. A expiração técnica de reservas continua. Link público de OS é bloqueado imediatamente de forma neutra, e links inválidos não revivem. Reativar sem duplicar efeitos. |
| **MOD-01-CA07** | Migrations limpas e incrementais preservam capacidades e vínculos, com backfill das empresas existentes, controle das sessões legadas, negação segura de configuração inválida e rollback compatível com a segurança. |

### Cliente piloto e decisões pendentes

Os identificadores a seguir ligam o levantamento a requisitos existentes e aos objetivos a especificar. A piloto exemplifica o uso do ERP. Seus fluxos não criam um catálogo, estoque ou caixa separado.

| Origem na v0.5 | Proposta complementar | Destino e referência normativa | Issue relacionada | Estado e critério ou decisão ainda necessária |
|---|---|---|---|---|
| MOV-01 | 1 | 02 Domínios 07/08, VND-01–09, MOD-01-R01 | #84–92, #138 | Preservada. Demonstrar PDV de produto genérico com reservas, pagamento integral, estoque, caixa e histórico coerentes. |
| MOV-02, M08 | 1 | 02 Domínio 08, VND-04, MOD-01-R10 | #139 | Incorporada. Um endereço completo por cliente, com bairro. Exigir deliberação sobre campos/obrigatoriedade, ausência de número, matriz de autorização e dados pessoais, correção de CPF/CNPJ e fotografias em documentos. Preservar a venda sem cliente ou endereço. |
| MOV-03 | — | 02 Domínio 06, DC-01, MOD-01-R09/R10 | #137, #138 | Incorporada. Reutilizar produtos, categorias e escopos vigentes, com QUANTIDADE inteira ou UNIDADES por UUID e IMEI opcional. Cadastrar produto de móveis sem campos de telefonia obrigatórios. |
| MOV-04, M04 | — | 02 MOD-01-R10, MOV-P02 | #141, #142 | Frete estimado manual único na proposta (ORC-05). Frete financeiro por entrega, cobrança e rateio ficam na #142. |
| MOV-05, M09 | — | 01 §11.4, 02 MOD-01-R10, MOV-P04 | #142 | Incorporada como objetivo. Vincular NF-e e NFC-e à venda. Tipo aplicável, integração, emissão, falhas, contingência, cancelamento e homologação dependem de especificação fiscal com responsável, loja e contador. |
| MOV-06, M01 | — | 02 MOD-01-R10, MOV-P03 | #141 | Bloco A conforme adendo ORC. M01 permanece parcial até a integração independente de conversão no Bloco B. |
| MOV-07, M06, M07 | — | 02 MOD-01-R10, MOV-P02/P05 | #142 | Incorporada. Agendamento, acompanhamento e romaneio imprimível para controle de carga e conferência no recebimento. Validar estados, transições, campos, agrupamento, vias, assinatura e reimpressão. |
| MOV-08, M02 | — | 02 MOD-01-R10, MOV-P01/P03 | #142 | Incorporada. Registrar e acompanhar produtos sob encomenda conforme ciclo a especificar, preservando saldo e as pré-condições vigentes de pagamento e conclusão. |
| WL-01, M10 | 1, 2, 5 | 02 Domínio 05, MOD-01-R02/R05/R06/R10 | #76, #140, #141, #142 | Incorporada com a decisão da #76. Marca Korus no login e no ambiente do Super Admin. Tema publicado por empresa no ambiente autenticado, nos documentos não fiscais autorizados, incluindo orçamento e romaneio quando disponíveis, e na página externa da OS com link válido. |
| M03 | — | 02 VND-03, MOD-01-R10, MOV-P01 | #142 | Pendente. Confirmar condições e formas de pagamento da piloto. |
| M05 | — | 02 MOD-01-R10, MOV-P02 | #142 | Pendente. Confirmar uma ou várias entregas por venda. |

**MOD-01-R10 — Alcance da piloto.** Adotar os objetivos e limites da tabela. A jornada da v0.5 é candidata para validação. A ordem de conclusão da venda, baixa física, emissão fiscal e entrega exige especificação. Enquanto isso, VND-01–09 continuam aplicáveis, sem crediário, pagamento posterior, estoque negativo ou reserva fictícia na venda. Frete é requisito próprio e fica fora do ajuste comercial VND-02 até decisão específica.

| Pendência | Situação e marco |
|---|---|
| MOV-P01 | Aberta na #142. M03, formas de pagamento, sinal/saldo, parcelamento próprio, cobrança e compatibilidade com VND-03 antes dos fluxos afetados. |
| MOV-P02 | ORC-05 resolve o frete estimado da proposta. M05, entregas, composição financeira, cobrança e estornos da venda seguem na #142. |
| MOV-P03 | Orçamentos no Bloco A conforme adendo ORC. Conversão depende de B. Encomendas seguem na #142. |
| MOV-P04 | Aberta na #142. Especificação, infraestrutura e homologação fiscal antes de emissão real ou substituição do ERP da piloto. |
| MOV-P05 | Clientes conforme #139 e ADR 0003. Projeções do orçamento em ORC-20 e ORC-23–31, 36. Entrega e romaneio seguem na #142. |
| MOV-P06 | Resolvida no alcance funcional de MOD-01-R01–R08. A #138 verifica disponibilidade por superfície, escolhe representação relacional e da fotografia, mecanismo de concorrência, DTOs e rotas, migração/backfill, transição legada, rollback e provas de autorização e auditoria. ORC-18 define Orçamentos. As dependências de Encomendas, Entregas e Fiscal permanecem abertas nas issues próprias. |
| MOV-P07 | Aberta para deliberação comercial e jurídica. Preços, pacotes e titularidade fora da habilitação. A exclusividade de websites Fluxo em D09 não implica cessão de direitos. |

### Rastreabilidade e diferenças da v0.5

A v0.5 é um registro de levantamento e deliberação. Mantém-se a indicação histórica de D19 sobre a ausência de clientes produtivos segundo o responsável, sem tratá-la como inventário atual. MOD-01-R07 torna explícitos backfill, preservação de capacidades e transição de sessões, sem autorizar descarte de dados ou soft delete. A matriz candidata da v0.5 cede à matriz aprovada. Clientes passa a integração opcional explícita de Vendas e Caixa. As oito propostas completam o contrato de sessão, disponibilidade, auditoria, desativação e HTTP. Políticas aprovadas após as revisões usadas na v0.5, inclusive AUD-01–06 e identificação opcional por CPF/CNPJ, continuam vigentes. O recorte da #111 é histórico. O marco de 23/12 é demonstração local e 25/12 encerra a sprint, sem constituir liberação de produção ou revogar os gates de segurança e release das #108–110.

Os IDs R e CA na tabela pertencem ao prefixo `MOD-01-`. As colunas 01, 02 e 03 remetem aos Documentos 01, 02 e 03. A tabela acima mapeia os itens MOV, WL e M01–M10.

| Decisão original | Proposta complementar | Documento e seção de destino | ID de destino | Issue | Estado |
|---|---|---|---|---|---|
| D01 | — | 01 §2, 02 MOD-01 §Configuração | R09 | 137 | Incorporada |
| D02 | 1 | 01 §5, 02 MOD-01 §Catálogo | R01 | 137 | Substituída pela confirmação Q01 |
| D03 | 3 | 02 MOD-01 §Configuração | R03 | 138 | Substituída por Q03 e detalhada pela proposta 3 |
| D04 | 4 | 01 §15, 02 Domínio 11 e §Pendências | R04, MOV-P07 | 137 | Pendente |
| D04-A | 4 | 02 MOD-01 §Configuração, 03 §17.1 | R04 | 138 | Incorporada |
| D05 | 4 | 02 MOD-01 §Configuração, 03 §17.1 | R04 | 138 | Incorporada |
| D06 | — | 01 §§2/9, 02 MOD-01 §Configuração | R09 | 137 | Incorporada |
| D07 | — | 03 §§4/17.1 | R09 | 138 | Incorporada |
| D08 | 6 | 02 MOD-01 §Configuração | R06 | 138 | Preservada quanto a dados e histórico |
| D09 | — | 01 §5, 02 MOD-01 §Catálogo | R01 | 137 | Incorporada |
| D10 | 7 | 02 MOD-01 §Configuração, 03 §17.4 | R07 | 138 | Incorporada |
| D11 | 1 | 01 §5, 02 MOD-01 §Catálogo | R01 | 138 | Incorporada |
| D12 | 4 | 02 Domínio 03, §4 e MOD-01 §Configuração | R04 | 138 | Incorporada |
| D13 | 1 | 02 MOD-01 §Catálogo, 03 §17.1 | R01 | 138 | Incorporada |
| D14 | 8 | 02 MOD-01 §Configuração, 03 §17.3 | R06, R08 | 138 | Preservada com alcance de D25 |
| D15 | 6 | 02 MOD-01 §Configuração, 03 §17.3 | R06 | 138 | Preservada com alcance de D25 |
| D16 | 1 | 02 MOD-01 §Catálogo | R01, R02 | 138 | Incorporada conforme D23 e Q02 |
| D17 | 1, 4 | 02 Domínio 08 e MOD-01 §§Catálogo/Configuração | R01, R04 | 138 | Incorporada |
| D18 | 5 | 02 MOD-01 §Configuração, 03 §17.2 | R05 | 138 | Incorporada |
| D19 | 7 | 02 MOD-01 §Configuração, 03 §17.4 | R07 | 138 | Substituída quanto à estratégia de migração. Manter declaração histórica sem presumir inventário atual |
| D20 | 1 | 02 MOD-01 §Catálogo | R01 | 138 | Incorporada |
| D21 | — | 01 §9, 02 Domínio 06 | R09 | 137 | Incorporada |
| D22 | — | 03 §§4/17.1 | R09 | 138 | Incorporada |
| D23 | 1, 2 | 02 MOD-01 §Catálogo | R01, R02 | 138 | Incorporada |
| D24 | 3 | 02 MOD-01 §Configuração | R03 | 138 | Substituída por Q03 e detalhada pela proposta 3 |
| D25 | 6 | 02 MOD-01 §Configuração, 03 §17.3 | R06 | 138 | Incorporada |
| D26 | 5, 6 | 02 MOD-01 §Configuração, 03 §§17.2–17.3 | R05, R06 | 138 | Incorporada |
| D27 | 5, 8 | 03 §§4/17.3, frontend/AGENTS | R05, R08, R09 | 138 | Incorporada |
| D28 | — | 03 §4, backend/AGENTS | R09 | 137 | Preservada |
| Q01 | 1 | 01 §5, 02 MOD-01 §Catálogo | R01 | 137 | Incorporada |
| Q02 | 1 | 02 MOD-01 §Catálogo | R01, R02 | 138 | Incorporada |
| Q03 | 3 | 02 MOD-01 §Configuração | R03 | 138 | Incorporada |
| Q04 | 1, 4 | 02 Domínio 08 e MOD-01 §§Catálogo/Configuração | R01, R04 | 138 | Incorporada |
| Q05 | 1 | 02 MOD-01 §Catálogo | R01 | 138 | Incorporada |
| Q06 | 5, 6, 8 | 02 MOD-01 §Configuração, 03 §§17.2–17.3 | R05, R06, R08 | 138 | Incorporada |
| — | 1 | 02 MOD-01 §Catálogo, 03 §17.1 | R01, CA01–02 | 138 | Incorporada |
| — | 2 | 02 MOD-01 §Catálogo, 03 §17.1 | R02, CA01 | 138 | Incorporada |
| — | 3 | 02 MOD-01 §Configuração | R03, CA03 | 138 | Incorporada |
| — | 4 | 02 MOD-01 §Configuração, 03 §17.1 | R04, CA03 | 138 | Incorporada |
| — | 5 | 02 MOD-01 §Configuração, 03 §17.2 | R05, CA04 | 138 | Incorporada |
| — | 6 | 02 MOD-01 §Configuração, 03 §17.3 | R06, CA06 | 138 | Incorporada |
| — | 7 | 02 MOD-01 §Configuração, 03 §17.4 | R07, CA07 | 138 | Incorporada |
| — | 8 | 02 MOD-01 §Configuração, 03 §17.3 | R08, CA05 | 138 | Incorporada |

## Adendo ORC — Orçamentos comerciais, Bloco A

O [aceite da #159](https://github.com/korus-erp/korus-erp/issues/159) prevalece nas pendências de MOV acima no alcance do Bloco A. Consulte o [fluxo e os DTOs de A01](../../backend/src/orcamentos/CONTRATOS.md). Super Admin configura o módulo e não opera propostas. Não expor ações futuras. A referência ao Bloco B delimita sua dependência, sem alterar VND.

### Fundamentos comerciais e ciclo de vida

| ID | Decisão aprovada |
|---|---|
| ORC-01 | Cliente opcional até a emissão. Permitir vincular, trocar ou remover na edição. Sem cadastro fictício. |
| ORC-02 | Empresa e filial de origem imutáveis. Vendedor original é quem cria na sessão, inclusive Administrador. Registrar cada interveniente separadamente. |
| ORC-03 | Qualquer produto vigente do catálogo da filial pode ser orçado, inclusive sem saldo suficiente. QUANTIDADE e UNIDADES por quantidade inteira, sem selecionar local, UUID físico ou IMEI nesta etapa. |
| ORC-04 | Capturar nome e preço de venda cadastral na inclusão. Sem preço digitado, desconto ou acréscimo no orçamento. Mudanças cadastrais preservam o histórico. |
| ORC-05 | Frete estimado único, manual, inicialmente R$ 0,00, sempre discriminado. Linha = quantidade × preço autorizado. Subtotal = soma das linhas. Total comercial = subtotal + frete. Sem reserva, baixa, cobrança, entrega ou lançamento de caixa. |
| ORC-06 | Salvar e emitir são ações distintas. Emissão explícita fixa versão comercial imutável. Baixar novamente preserva a versão. |
| ORC-07 | RASCUNHO, EMITIDO, EXPIRADO e CANCELADO no bloco A. CONVERTIDO e situação intermediária de conversão dependem de B. Sem aceite, recusa ou envio como estados adicionais. |
| ORC-08 | No primeiro salvamento, gerar número sequencial único por empresa, como ORC-000123, sem reinício anual ou reutilização. Lacunas permitidas. UUID interno e versão comercial separados. |
| ORC-09 | Validade obrigatória na emissão, sugerida para a data de emissão + 7 dias corridos. Editável entre a data de emissão e +90 dias, inclusive. Válida até o fim do dia em Brasília. Servidor verifica vencimento independentemente de rotina periódica. Rascunho não expira. Reimpressão não renova. |
| ORC-10 | Uma revisão em elaboração por orçamento. A versão anterior continua vigente até a substituição ou o vencimento. Nova emissão substitui a anterior, conserva histórico e recebe validade própria. |
| ORC-11 | Na revisão, escolher entre preço anterior e vigente conforme autorização. Preservar a versão anterior integralmente. |
| ORC-12 | Cancelamento definitivo de rascunho ou proposta emitida antes da conversão, com confirmação, justificativa, autor e instante. Histórico preservado. Sem exclusão, reabertura, edição, nova emissão ou conversão após cancelamento. Ver ORC-50. |
| ORC-13 | Salvar exige ao menos um produto com quantidade positiva. Cliente e observações opcionais. Validade pode ficar indefinida no rascunho. |

### Atendimento, módulos e autorização

| ID | Decisão aprovada |
|---|---|
| ORC-14 | Escolher preço por produto, com o vigente pré-selecionado, diferenças destacadas e opção de preservar todos os anteriores elegíveis. Produto novo usa preço vigente. Backend verifica e registra origem. |
| ORC-15 | Vendedor pode preservar preço da proposta durante a validade autorizada. Após vencimento, somente Administrador com justificativa auditada, sem fila de aprovação própria de Orçamentos. |
| ORC-16 | Qualquer vendedor autorizado da filial pode consultar, retomar, editar, alterar cliente e frete, emitir e revisar. Manter vendedor original e autoria de cada intervenção. |
| ORC-17 | Administrador em Todas as filiais pode consultar lista, detalhes, histórico e baixar documentos emitidos de filiais ativas. Escrita exige selecionar a filial de origem. |
| ORC-18 | ORCAMENTOS desligado por padrão. Plataforma obrigatória e CATALOGO como única dependência funcional adicional. CLIENTES, ESTOQUE e WHITE_LABEL opcionais. VENDAS_CAIXA exigido para converter. Independente de OS, Encomendas, Entregas e Fiscal. |
| ORC-19 | Com Estoque autorizado, exibir saldo próprio livre na loja da filial, descontadas reservas, com indicação de disponibilidade suficiente, parcial ou ausente. Sem bloqueio da proposta. Ocultar o saldo sem autorização e no PDF. |
| ORC-20 | Busca exata de CPF/CNPJ no corpo de POST de seleção da #139. Cliente empresarial por ID. Se ausente, oferecer cadastro pelo fluxo de Clientes sem perder a proposta, com vínculo após sucesso. |
| ORC-21 | Produto excluído logicamente permanece na versão histórica. Sinalizar e exigir remoção ou substituição explícita antes de nova emissão. Falta de saldo tem tratamento distinto. |
| ORC-22 | Cancelar o orçamento é exclusivo do vendedor original ainda autorizado na filial e do Administrador da filial ativa selecionada. Descartar revisão segue ORC-62. |

### Documento comercial

| ID | Decisão aprovada |
|---|---|
| ORC-23 | Título “Orçamento — documento não fiscal”. Logo, nome fantasia da empresa, nome, CNPJ, endereço e contato da filial. Número, versão, emissão e validade. Sem razão social adicional da empresa nem IDs técnicos. |
| ORC-24 | Identificar vendedor original e responsável pela emissão de cada versão. Omitir contatos pessoais dos colaboradores. |
| ORC-25 | Cliente com nome ou razão social quando houver e CPF/CNPJ mascarado. Exibir “Cliente identificado” se não houver nome e “Cliente não identificado” sem vínculo. Omitir telefone, bairro e endereço do cliente. |
| ORC-26 | Fixar dados comerciais do emissor, cliente autorizado, vendedor, responsável, produtos, quantidades, preços, frete, totais, observações e validade na emissão. Reimpressão mostra situação atual e tema publicado vigente. PDF já exportado conserva a aparência original. |
| ORC-27 | Tabela com descrição comercial e atributos pertinentes, quantidade, unitário e total por linha. Discriminar subtotal, frete estimado e total. Omitir custo, margem, saldos, locais, IMEIs, IDs e dados internos de autorização. |
| ORC-28 | Campo opcional “Observações para o cliente”, texto simples multilinha até 2.000 caracteres normalizados. Avisar que aparece integralmente no PDF. Preservar por versão, sem reproduzir na auditoria. |
| ORC-29 | Condições padronizadas com validade, confirmação de disponibilidade e de frete estimado, ausência de reserva, confirmação de pagamento ou valor fiscal. Sem condições financeiras ou prazos de entrega presumidos. |
| ORC-30 | Reimprimir versões históricas com “ORÇAMENTO EXPIRADO”, “VERSÃO SUBSTITUÍDA”, “ORÇAMENTO CANCELADO” ou “ORÇAMENTO CONVERTIDO”, conforme aplicável. Preservar legibilidade e valores. |
| ORC-31 | Visualização, download autenticado de PDF real e impressão A4. Nome como ORC-000123-v2.pdf. Compartilhamento manual do arquivo pelo vendedor. Sem link público. |

**Texto aprovado para o rodapé**, com data da versão em DD/MM/AAAA.

> Orçamento válido até [data]. A disponibilidade dos produtos será confirmada no momento da compra. O frete apresentado é estimado e está sujeito à confirmação. Este orçamento não representa reserva de estoque, confirmação de pagamento ou documento fiscal.

### Operação, preços e PDF

| ID | Decisão aprovada |
|---|---|
| ORC-32 | Se o preço mudou entre inclusão e emissão, alertar e permitir escolher o atual ou o capturado. Vendedor pode preservar o capturado por sete dias corridos desde a captura. Depois, exigir Administrador e justificativa. |
| ORC-33 | Rastrear origem e prazo de autorização do preço. Revisões sucessivas não prorrogam automaticamente preço histórico. Preço vigente inicia nova referência. |
| ORC-34 | Uma linha por produto no orçamento. Inclusões repetidas somam quantidades e preservam o preço autorizado, sujeito à revalidação na emissão. Permitir alterar quantidade e remover. |
| ORC-35 | Até 200 produtos distintos. Quantidade de 1 a 2.147.483.647. Unitário e frete não negativos até R$ 999.999.999,99. Totais NUMERIC(30,2). Justificativas de 1 a 500 caracteres. Página padrão 20, máximo 100. Sem teto comercial arbitrário para versões. |
| ORC-36 | Sem CLIENTES na sessão, bloquear busca, cadastro e acesso cadastral. Preservar no documento histórico nome e documento mascarado da emissão. Em rascunho vinculado, manter o vínculo interno até remoção explícita para emitir sem cliente ou recuperação do acesso autorizado. |
| ORC-37 | Listar por criação decrescente, uma linha por orçamento com número, cliente autorizado, vendedor original, validade, total, situação, versão e indicação de revisão. Filtrar por número, nome autorizado, CPF/CNPJ exato protegido, vendedor, situação, criação, validade e filial no consolidado. Preservar filtros e paginação no retorno. |
| ORC-38 | Salvamento explícito, sem autosave. Versão técnica de edição separada da versão comercial. Rejeitar concorrência obsoleta com 409, preservar entrada e oferecer revisão. Confirmar saída com alterações pendentes. Prevenir repetição de comandos. |
| ORC-39 | Gerar PDF no backend sob demanda com dados persistidos, sem arquivar cada arquivo. Avaliar pdf-lib existente com acentos, caracteres, textos longos, paginação, cabeçalho de tabela repetido e número de página. Respostas privadas sem cache. |
| ORC-40 | Se persistência ou auditoria da emissão falhar, reverter tudo. Se a emissão confirmou e a renderização ou o download falhou, informar o resultado e repetir a obtenção do PDF sem nova emissão. |
| ORC-41 | Testar por comportamento observável com domínio, Fastify, PostgreSQL real, autorização modular, PDF, BFF, UI, regressões e inspeção visual. Evidências detalhadas abaixo. |
| ORC-61 | Os sete dias de captura regem o rascunho. Na emissão inicial autorizada, o preço vale pela validade formal, inclusive se superior a sete dias. Na revisão, estender preço histórico além do prazo original exige Administrador e justificativa. |
| ORC-62 | Qualquer vendedor autorizado da filial pode descartar revisão com confirmação, justificativa e registro de autoria. Preservar histórico, número e validade anterior, sem gerar versão emitida. |
| ORC-63 | Ações distintas de salvar, visualizar prévia e emitir. Prévia com tema autorizado e indicação RASCUNHO, sem download oficial, emissão, início da validade ou conversão. |
| ORC-64 | Entrega e aceite independentes de A e B. Sem provas de B, registrar a pendência de M01 e replanejar na #141. |

## Adendo ORC — Conversão integral em venda (Bloco B)

As decisões da [#159](https://github.com/korus-erp/korus-erp/issues/159) incorporadas pela #169 complementam MOV-06/M01. Prevalecem sobre o adendo do Domínio 08 apenas nos pontos discriminados abaixo e apenas para vendas com essa origem. O aceite funcional não atesta implementação.

| ID | Decisão aprovada |
|---|---|
| ORC-42 | Preparar venda real em andamento no PDV, com caixa aberto da filial e reservas na inclusão. Conclusão, meios de pagamento, parcelas, troco, baixa e movimentos permanecem no motor de Vendas. |
| ORC-43 | Converter integralmente os produtos e quantidades da proposta. Para reduzir, retirar ou substituir, revisar e emitir antes de converter. Sem saldo comercial parcial. |
| ORC-44 | Qualquer vendedor autorizado da filial ou Administrador na filial ativa pode iniciar. O iniciador é vendedor da venda conforme VND-04. Preservar separadamente vendedor original, conversor e autor da conclusão. |
| ORC-45 | Converter somente versão emitida vigente e elegível, sem substituição, cancelamento ou conversão definitiva. Proposta expirada exige revisão e nova emissão. |
| ORC-46 | Preservar o preço unitário de cada item da versão autorizada. Backend obtém os preços diretamente da origem. Estender VND-07 antes da implementação. Sem envio arbitrário de preços ou simulação por desconto global. |
| ORC-47 | Nesta entrega, somente converter com frete zero. Se houver retirada sem frete, revisar e emitir a proposta correspondente. Não zerar silenciosamente, usar produto fictício ou acréscimo. Evolução financeira própria vinculada à #142. |
| ORC-48 | Insuficiência de qualquer item impede a conversão inteira. Informar solicitado e disponível no escopo autorizado. Não deixar venda, vínculo ou reserva parcial. |
| ORC-49 | Reutilizar automaticamente cliente vinculado se autorizado. Sem vínculo, manter venda sem cliente. Com CLIENTES desabilitado ou cadastro indisponível, informar e permitir revisar ou prosseguir sem identificação. VND-04 permite substituir ou remover antes da conclusão. |
| ORC-50 | CONVERTIDO somente quando a venda concluir. EM CONVERSÃO representa a tentativa ativa e pode derivar do vínculo com o PDV. Bloquear revisão, cancelamento do orçamento e segunda conversão enquanto ativa. Consulta e acesso ao carrinho respeitam as autorizações próprias. |
| ORC-51 | Uma tentativa ativa por orçamento, várias tentativas históricas e no máximo uma conclusão. Cancelamento pré-conclusão ou expiração da venda permite nova tentativa se a proposta continuar válida. Cada tentativa usa uma venda nova. |
| ORC-52 | Manter protegidos os produtos, quantidades e preços unitários de origem. Permitir adicionar produtos à venda. Edição e remoção no PDV restritas às linhas adicionais, conforme os bloqueios vigentes. Para mudar a composição orçada, cancelar a tentativa e revisar a proposta. |
| ORC-53 | Se algum preço de origem divergir do catálogo na conversão, qualquer desconto ou acréscimo adicional exige aprovação administrativa explícita. Sem divergência, aplicar política normal. Estender VND-02 sem dispensar limites, análise da fotografia ou invalidação. |
| ORC-54 | Verificar validade da proposta ao criar efetivamente a venda e reservar. A partir daí vale o prazo próprio da reserva. Permitir concluir após a data comercial se a reserva continuar válida. Não prorrogá-la. |
| ORC-55 | Conferir antes de reservar. Distribuir quantidade de uma linha entre locais ativos da mesma filial. Exigir seleção explícita e, em UNIDADES, UUIDs conferidos, livres e compatíveis. Preservar soma, preço e vínculo de cada linha física com a linha comercial. |
| ORC-56 | Revisão em elaboração bloqueia a conversão da versão anterior. Orientar a emitir ou descartar a revisão antes de prosseguir. |
| ORC-57 | Cancelamento pós-conclusão e devoluções preservam CONVERTIDO e vínculo original. Mostrar situação posterior da venda conforme autorização. Nova negociação requer outro orçamento. |
| ORC-58 | Desativar ORCAMENTOS preserva as obrigações da venda já aberta. Na sessão sem o módulo, negar orçamento, PDF e novas conversões. Vendas autorizada continua operando, com reservas, cancelamento, pagamentos e conclusão próprios. Preservar vínculo sem abrir acesso indireto. |
| ORC-59 | Unidades adicionais do mesmo produto entram em linha separada pelo preço vigente na inclusão, com reserva própria e sem renovar o prazo. Nunca estender o preço especial às unidades extras por agrupamento. |
| ORC-60 | Fixar a comparação com o catálogo na conversão. Alterações posteriores do catálogo não mudam essa referência. O ajuste global incide sobre o carrinho inteiro, inclusive adicionais. Ratear conforme VND-07. Alterações materiais invalidam aprovações conforme VND-02. |
| ORC-64 | Uma especificação, dois blocos independentes de implementação e aceite. O bloco B depende das normas e provas indicadas. Sem B, registrar pendência e replanejamento. M01 permanece parcialmente atendido. |

### Extensões do Domínio 08

- **VND-01 e VND-09 (ORC-42–45, 47–48, 50–52, 54–57).** Conferência sem efeitos, seguida de confirmação explícita e idempotente da versão integral. Criar venda EM_ANDAMENTO e reservas juntas. EM CONVERSÃO e CONVERTIDO qualificam o orçamento, sem novos estados da venda. Encerrada a tentativa sem conclusão, a proposta volta a EMITIDO ou EXPIRADO pela validade original. Pós-venda não reabre a proposta.
- **VND-04 e VND-08 (ORC-44, 49, 58).** Conferir e iniciar exigem a mesma autorização de origem e destino na filial ativa selecionada. Excluir Super Admin e consolidado. Reaproveitar o vínculo empresarial autorizado, sem reconstruir documentos. A colaboração na proposta não transfere acesso ao carrinho. Alterar, concluir ou cancelar antes da conclusão cabe ao iniciador autorizado ou ao Administrador na filial.
- **VND-07 (ORC-46, 52, 55, 59–60).** O preço fixado na emissão substitui o de catálogo somente nas linhas protegidas. A referência contemporânea do catálogo fica separada para comparação na confirmação. Manter rateio e precisão de DC-03 sobre o conjunto do carrinho.
- **VND-02 (ORC-53, 60).** O preço autorizado não é ajuste. Com divergência na confirmação, exigir aprovação administrativa para qualquer ajuste adicional, inclusive dentro da alçada comum, preservando limites e invalidação por alteração material.

Preservar VND-03/05/06, LF-01 e RC-01. Pagamento integral e baixa pertencem à conclusão. Frete financeiro continua na #142. Conforme ORC-41 e ORC-64, liberar a ação apenas em B06 após as provas integradas, inclusive concorrência, reversão, expiração e pós-venda. Ver Documento 03 §17.7.
