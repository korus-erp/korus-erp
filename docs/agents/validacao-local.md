# Validação local

## PostgreSQL descartável

O CI de backend e frontend usa Node.js 24. Para reproduzir um resultado do CI, confira `node --version` e execute com a mesma versão principal. O runner isolado informa Node.js, plataforma, Docker Engine e Compose antes de provisionar o banco.

Em `backend/`, use o mesmo runner para uma suíte ou para um cenário:

```powershell
npm run test:persistence:isolated -- --test-file=./test/clientes.persistence.e2e-spec.ts
npm run test:persistence:isolated -- --test-file=./test/vendas.persistence.e2e-spec.ts '--test-name=fixa a identificação do comprovante'
```

`--test-file` filtra pelo caminho relativo a `backend/`. `--test-name` aceita um padrão de nome do Vitest. Combine os dois para reproduzir uma falha. Se houver timeout local, repita o cenário sem build ou outra suíte pesada concorrente e registre o comando e a saída de cada execução. O recorte aprovado comprova somente os testes selecionados.

Para diagnosticar deadlock após timeout, execute `npm run test:persistence:isolated -- --test-file=./test/persistence-lifecycle.persistence.e2e-spec.ts`. A prova reproduz o conflito entre uma transação pendente e a limpeza da fixture. Estoque, Vendas e OS aguardam as operações do caso anterior antes de limpar o banco de teste.

## Smoke de Clientes no navegador

Com as dependências do backend e do frontend já instaladas e Docker iniciado, execute em `backend/`:

```powershell
npm run test:browser:clientes
```

O runner aplica as migrations em PostgreSQL descartável, inicia Fastify e Next.js, cadastra um cliente sintético pelo BFF e verifica a listagem em um navegador Chromium com viewports de 1440 e 390 pixels. A checagem exige a largura efetiva esperada e os controles **Buscar**, **Limpar filtros** e **Cadastrar cliente** inteiros na área visível. As duas capturas ficam em um diretório temporário cujo caminho é exibido ao final.

Use `KORUS_BROWSER_EXECUTABLE` para apontar para um Chromium já instalado em local alternativo e `KORUS_BROWSER_OUTPUT_DIR` para escolher o diretório pai das capturas. A sessão, a cópia temporária do frontend, o perfil do navegador, os servidores e o banco descartável pertencem à execução.

## Smoke de White-label no navegador

Use Node 24, Docker, Chromium e as variáveis `WHITE_LABEL_R2_*` do bucket privado de **teste** de White-label. O runner lê essas variáveis do ambiente ou do `.env` central. Confirme explicitamente o nome do bucket antes de iniciar em `backend/`.

```powershell
$env:KORUS_WHITE_LABEL_TEST_R2_BUCKET = '<nome do bucket privado de teste>'
npm run test:browser:white-label
```

O smoke habilita White-label para uma empresa sintética, grava logo e favicon no R2, valida o contraste na prévia e confirma a publicação no Super Admin. Verifica os selects e aguarda o painel, o logo e o favicon carregarem antes de medir o layout e capturar a interface em desktop e mobile. O runner remove os objetos de mídia sintéticos desse ensaio ao terminar.
