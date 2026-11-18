# Minha conta — Issue #125

Os três perfis utilizam os mesmos comandos autenticados. A API obtém o titular da sessão e rejeita parâmetros de consulta e campos extras. No navegador, o prefixo é `/api/auth/minha-conta`; no NestJS, `/auth/minha-conta`.

| Método e sufixo | Campos JSON | Sucesso |
| --- | --- | --- |
| GET | — | 200 com `nome`, `email` e `pendente` |
| PATCH /nome | `nome` | 200 com nome normalizado. Preserva a sessão. |
| POST /trocas-email | `novoEmail`, `senhaAtual` | 202. O pedido fica registrado para entrega. |
| POST /trocas-email/confirmar | `confirmacaoAtual`, `confirmacaoNova` | 204, revoga sessões e limpa o cookie. |
| POST /senha | `senhaAtual`, `novaSenha` | 204, revoga sessões e limpa o cookie. |

Senha atual incorreta retorna 403 e permite corrigir o formulário. Sessão inválida retorna 401. Dados ou códigos inválidos retornam 400, conflito retorna 409 e limite excedido retorna 429. Em falha de comunicação, consulte o estado da conta antes de fazer outro pedido.

## Persistência e entrega

A migração `20261118010000_minha_conta` cria a tabela protegida por RLS, funções específicas e gatilhos de invalidação. O runtime recebe execução apenas das funções de que a aplicação precisa. A escrita revalida a sessão exata e a elegibilidade sob lock. A verificação scrypt ocorre fora desse lock. Para solicitar e-mail ou trocar senha, a escrita compara a revisão da credencial verificada.

O limite de reautenticação é persistido por conta e pelo IP observado no Fastify, em chaves separadas. Em instalações com relay, usuários que chegam pelo mesmo IP do relay compartilham esse limite de rede. A API não confia em IP declarado pelo navegador.

Cada titular pode ter um pedido vigente por 30 minutos. Nova emissão respeita intervalo mínimo de um minuto e substitui a anterior. O processador usa a configuração e o transporte SMTP existentes. Reserva os hashes de duas provas independentes e registra entrega após aceite das duas mensagens. Em falha parcial ou queda, uma nova tentativa gera duas novas provas. O usuário deve usar o par mais recente, inclusive se precisou fazer novo login.

Cinco confirmações incorretas esgotam o pedido. Confirmação válida muda o endereço sob a restrição de unicidade global, consome o pedido, invalida recuperações anteriores, revoga as sessões e grava o evento na mesma transação. Uma edição administrativa do e-mail também invalida a intenção antiga e renova a revisão usada na verificação da credencial. Os eventos de auditoria não contêm provas, credenciais nem endereços completos.

## QA funcional

1. Entre como Super Admin e abra Configurações na sidebar recolhida por teclado. Repita como administrador na visão consolidada e como operacional no menu mobile. Confira o perfil, o destino e o retorno de foco com Escape.
2. Salve um nome novo. Confira o nome e as iniciais no rodapé e recarregue a página. A sessão continua válida.
3. Use duas caixas de teste distintas. Solicite a troca de e-mail. Verifique que o endereço vigente continua sendo o antigo enquanto falta qualquer confirmação. Faça logout e novo login com o endereço antigo e conclua com o par de códigos recebido.
4. Confira o encaminhamento ao login e entre com o novo endereço. Teste a senha atual incorreta, a confirmação divergente e a troca válida. Verifique que a senha antiga é recusada, a nova funciona e o perfil e os vínculos foram preservados.
5. Em uma OS de QA, abra os comprovantes e valide o retorno de foco e a prévia A4. A entrega #98 também possui um roteiro próprio em `docs/testes/issue-98-operacao-os.md`.

Para a prova de persistência, use `npm run test:persistence:isolated` no backend. O script cria PostgreSQL descartável com papéis separados de migração e runtime. Para QA de entrega real, configure as caixas e o SMTP do ambiente autorizado.
