# Configuração global SMTP — Issue #61

Escopo definido pelo responsável em 25/10/2026: persistir os seis parâmetros SMTP
criptografados; permitir edição em execução por todos os Super Admins autorizados;
oferecer convite opcional no cadastro da Empresa e enviá-lo automaticamente pela API.
Recuperação de senha, múltiplos perfis e gestão de cofres pelo painel ficam fora desta entrega.

## Uso e contratos

Acesse **E-mail**, em `/admin/email`. A senha não é exibida. Para substituí-la,
marque **Substituir ou remover senha SMTP**. Senha vazia remove a credencial;
limpe também o usuário para desativar autenticação. Omitir a senha preserva a atual.
Salvar exige confirmação e não comprova conexão ou entrega por SMTP.

### Envio de teste — definição confirmada em 27/10/2026

Após salvar, informe um único endereço em **E-mail destinatário do teste** e
confirme **Enviar e-mail de teste**. Alterações não salvas desabilitam o teste.
`POST /super-admin/configuracao-smtp/teste` exige a mesma sessão global e Origin,
e aceita somente `{ destinatario, versao }`. Não aceita credenciais, conteúdo
arbitrário, lista de destinatários ou configuração ainda não persistida.
Configuração ausente ou versão divergente retorna 409; limite atingido retorna
429. O relay em `/api/super-admin/configuracao-smtp/teste` mantém essas proteções.

As janelas são móveis: uma tentativa nos últimos 60 segundos por Super Admin e
dez nos últimos 60 minutos em toda a plataforma. A reserva e seu evento
`SOLICITAR_TESTE_SMTP` são confirmados na mesma transação, serializada por lock
transacional. Os eventos imutáveis persistem o limite entre instâncias e reinícios;
falhas de envio também consomem a tentativa. Essa política usa a auditoria
existente com índices parciais; não há nova tabela de destinatários ou credenciais.
A migration aditiva `20261028010000_teste_smtp` deve ser aplicada antes de usar o teste.

Somente depois da reserva confirmada, o transporte envia uma mensagem fixa com o
snapshot cifrado da versão reservada. Usa a mesma proteção DNS/SSRF/TLS dos
convites, prazo DNS de cinco segundos e prazo total SMTP de trinta segundos.
O evento `CONCLUIR_TESTE_SMTP` registra sucesso/falha com ator, horário, ID de
tentativa e versão; não guarda destinatário, conteúdo, credenciais ou resposta
do servidor. Somente aceite SMTP seguido de auditoria confirmada retorna 200
`{ estado: "ACEITO_SMTP" }`. Esse estado não comprova entrega final.

Se houver interrupção, timeout ou falha de auditoria após o envio externo, o
resultado pode permanecer indeterminado e a mensagem pode ter sido aceita.
Consulte a caixa de entrada antes de repetir. Não há retomada ou reenvio automático
de testes, nem compensação do envio externo por rollback de banco. Uma mudança
de configuração após a reserva não muda o snapshot da tentativa em andamento.

`GET /super-admin/configuracao-smtp` e `POST /super-admin/configuracao-smtp`
exigem sessão global ativa de Super Admin. O POST exige Origin/CSRF e aceita
`SMTP_HOST`, `SMTP_PORT` (string decimal), `SMTP_SECURE` (booleano), `SMTP_USER`,
`SMTP_FROM`, `versao` e `SMTP_PASSWORD` opcional. Todos os Super Admins autorizados
possuem o mesmo acesso; outros perfis recebem 403.

As respostas 200 contêm os cinco campos não secretos, `senhaConfigurada`,
`origem: "AMBIENTE" | "BANCO"` e `versao`; nunca a senha ou ciphertext. São
`no-store`. O relay em `/api/super-admin/configuracao-smtp` projeta somente esses
campos. Versão desatualizada retorna 409; recarregue antes de salvar. Falhas
recuperáveis preservam o formulário e envios duplicados são bloqueados.

## Persistência e segurança

A migration `20261026010000_configuracao_smtp` cria o singleton global
`configuracao_smtp`, com `dados_cifrados`, `versao` e `updated_at`. Os seis valores
estão no payload AES-256-GCM, com nonce aleatório de 12 bytes, tag de 16 bytes,
AAD `korus.smtp.v1`, versão de envelope e identificador derivado da chave.
Nenhuma coluna contém valores SMTP em texto puro.

Provisione `SMTP_ENCRYPTION_KEY` no ambiente privado do backend: 32 bytes aleatórios,
codificados como 64 caracteres hexadecimais. Use gerador criptográfico ou gerenciador
de segredos, nunca senha humana ou chave de teste. Guarde backup seguro separado
do banco. Não publique a chave no repositório, logs ou capturas. Sua perda impede
decifrar a configuração: restaure a chave correspondente. Proteja também o acesso
ao ambiente/processo da API.

RLS é habilitado e forçado. O runtime não tem acesso direto à tabela. Funções
administrativas revalidam Super Admin na mesma transação/conexão das operações.
Uma função interna restrita ao runtime fornece somente ciphertext ao processador;
ela não tem endpoint. Alteração e auditoria são atômicas. Eventos registram ator,
horário, entidade e versões anterior/nova, sem valores SMTP, chave ou ciphertext.

## Migração, atualização e recuperação

1. Aplicar/conferir migrations com os scripts existentes do backend.
2. Prover a chave no ambiente privado e manter `CONVITE_ACTIVATION_URL` apontando
   para `/ativar` (HTTPS em produção). Essa URL não integra os seis campos da tela.
3. Iniciar/reiniciar a API para carregar a chave e o código desta entrega.
4. Abrir **E-mail**, revisar os valores do ambiente e salvar para migrar a fonte
   para o banco. Não há importação automática de segredos.

Antes da primeira gravação, mantém-se `.env`/ambiente, com defaults históricos
587 e `SMTP_SECURE=false` quando ausentes. Depois, o banco tem precedência.
Falha de leitura, chave incorreta ou adulteração não provocam fallback silencioso.
O processador relê a configuração antes de cada mensagem; mudar os seis campos
não requer reiniciar a API. Envios em andamento podem terminar com a versão anterior.
Para rollback de credenciais, regrave no painel a configuração anterior conhecida;
a auditoria não guarda suas senhas. Não apague registros nem diminua versões.

Para rotação de chave: preserve backup da atual; configure a nova em
`SMTP_ENCRYPTION_KEY` e a antiga em `SMTP_ENCRYPTION_PREVIOUS_KEY`; reinicie as
instâncias com esse mesmo conjunto. A leitura aceita temporariamente a anterior;
novas gravações usam a atual. Salve novamente pelo painel para recifrar o singleton,
preservando a senha. Confirme leitura/envio e retire a chave anterior do ambiente,
reiniciando as instâncias. Não mantenha instâncias com conjuntos incompatíveis.
Backups antigos ainda exigem suas respectivas chaves. Antes de recifrar, pode-se
restaurar o conjunto anterior; após recifrar, a chave nova precisa ser preservada.

## Destinos e transporte

Destinos externos aceitam portas 25, 465, 587 e 2525. Todos os IPs DNS são
verificados; endereços internos, loopback, link-local, multicast e reservados são
rejeitados. O DNS possui prazo de cinco segundos. O transporte fixa o IP validado
e preserva o hostname para TLS, evitando nova resolução/DNS rebinding. IPv4 mapeado
em IPv6 é rejeitado. Somente fora de produção, `localhost`, `127.0.0.1` e `::1`
permitem caixa local com porta configurável. Não há exceção privada em produção.
`SMTP_SECURE=true` usa TLS direto; `false` continua exigindo STARTTLS fora da
exceção local. Certificados são validados; erros não expõem detalhes do provedor.

## Convites automáticos

No cadastro da Empresa, marque **Solicitar envio do convite após cadastrar**.
A revisão mostra o destinatário. Após confirmar o cadastro atômico de Empresa,
Filial e administrador, o frontend solicita o convite. Se essa segunda operação
falhar, informa o cadastro concluído e oferece acesso ao estado do convite,
sem permitir criação duplicada da Empresa.

Toda solicitação confirmada acorda o processador na API, sem comando no terminal.
202 `SOLICITADO` confirma somente intenção durável. O envio ocorre fora da
requisição/transação. O processador também inicia com a API e verifica pendências
a cada cinco segundos, em lotes de até 100, sem sobreposição na mesma instância.
Reservas no banco coordenam instâncias e o comando legado, agora opcional.
`ENVIADO` depende de aceite SMTP. Falhas são retomadas após um minuto; interrupções
respeitam lease de cinco minutos. Sem configuração válida, não se reserva nova
intenção, e a API continua disponível. Encerramento aguarda a entrega em andamento.
Ver [Convites](../administradores/CONVITES.md) para ativação e possíveis duplicatas
após falha de confirmação no banco.

## Validação

Usar scripts de testes, tipos, lint e build dos dois pacotes; no backend, também
`npm run test:e2e`, `npm run prisma:validate`, `npm run test:persistence:isolated`;
na raiz, `git diff --check`. Os testes cobrem criptografia, autorização, DNS/SSRF,
rotação, edição em execução, convites e retomada. PostgreSQL descartável verifica
migration, RLS, ciphertext, autoria e rollback por falha de auditoria.
SMTP TCP local não comprova entrega externa. Validar com o provedor escolhido
na implantação; nenhum provedor foi escolhido nesta entrega.
