# Korus — frontend

Aplicação Next.js 16.3.5, React 19.2.8 e TypeScript. O código está em `src/`, com páginas do Super Admin e do ambiente empresarial, rotas BFF para a API NestJS e componentes de sessão, catálogo, locais e estoque. Para configurar banco, backend e variáveis de ambiente, consulte o [README principal](../README.md#executando-localmente). Esta descrição registra presença de código, não validação integrada de produção.

## Desenvolvimento local

Na pasta `frontend/`, inicie o servidor de desenvolvimento:

```bash
npm run dev
```

Abra a porta apresentada pelo Next.js; o backend também usa 3000 por padrão, portanto configure portas distintas conforme o README principal.

Para alterações, consulte `AGENTS.md` e a documentação local de Next.js em `node_modules/next/dist/docs/`.

Comandos definidos em `package.json`: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build` e `npm run dev`.

## Apresentação e navegação do ambiente empresarial

Correções e padrões de interface solicitados em 24/10/2026:

- A navbar empresarial mostra somente o nome fantasia, sem prefixo e sem UUID.
  O Dashboard usa o mesmo nome abaixo de “Identificador da empresa”. Na ausência
  desse dado, a interface informa indisponibilidade; não inventa um nome nem
  apresenta o ID como substituto. A apresentação do Super Admin permanece igual.
- O contexto de filial do Dashboard acompanha `filialId` selecionado na navbar:
  o administrador vê o nome da filial ativa ou “Todas as filiais”; o operacional
  permanece na filial vinculada, independentemente de parâmetros manipulados.
  A URL só seleciona uma opção presente nas filiais autorizadas da sessão.
- O shell empresarial pertence a `src/app/app/layout.tsx`, que preserva a navbar
  entre páginas. O `template.tsx` e as páginas continuam validando acesso no
  servidor. Colocar o shell no template o remontava durante a navegação,
  descartando estado e provocando a mensagem “Carregando filiais…” novamente.
- `GET /auth/session` acrescenta, somente para usuários da empresa,
  `empresaNomeFantasia` e `filiaisAtivas: [{ id, nome }]`. São projeções de
  apresentação da própria empresa, lidas com credencial runtime e RLS na mesma
  transação/conexão. O operacional recebe apenas sua filial; o Super Admin mantém
  o contrato anterior. Login, tokens e regras de autorização não foram alterados.
- O seletor inicia com as opções já validadas pela sessão, evitando outra busca
  apenas para montar a navbar. A seleção continua sendo validada no backend;
  uma filial recusada provoca atualização das opções. Os dados apresentados
  não substituem autenticação ou autorização das consultas e mutações.
- Produtos e Categorias usam o título da página sem o rótulo superior “Catálogo”.
  As ações “Novo produto” e “Nova categoria” ficam abaixo da descrição, à esquerda,
  antes dos filtros/listagem, com o ícone `Plus` decorativo e nome textual acessível.
- No cadastro inline de locais, a ação passa a “Novo local”, também com `Plus`.
  Durante a edição, continua “Salvar descrição”. As ações usam a primitive `Button`
  existente, preservando altura, foco, loading e bloqueio de envios duplicados.
- Locais usa somente a filial da navbar. Sem seleção, apresenta o mesmo cartão
  de aviso de Produtos e não consulta dados. O cadastro vem antes da listagem;
  locais, saldos e histórico usam tabelas semânticas compartilhadas.
- As buscas de locais e saldos são aplicadas por “Buscar”; “Limpar Busca” restaura
  os filtros e a primeira página da respectiva consulta, preservando a filial e
  os campos de cadastro. “Confirmar movimentação” mantém a altura padrão dos botões.

Para conferir: iniciar backend e frontend conforme o README principal, entrar
como administrador de empresa, alternar a filial e navegar por Dashboard,
Produtos, Categorias e Locais. O nome fantasia e a seleção devem permanecer
coerentes, sem voltar ao loading do seletor a cada aba. Repetir como operacional
para verificar a filial fixa. As regressões são cobertas pelos scripts existentes
`npm test`, `npm run typecheck`, `npm run lint` e `npm run build` no frontend;
os testes HTTP/PostgreSQL de autenticação verificam a projeção e o isolamento.
