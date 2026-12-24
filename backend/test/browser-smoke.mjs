import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const frontend = fileURLToPath(new URL('../../frontend/', import.meta.url));
const windows = process.platform === 'win32';
const ambienteLocal = new Set([
  'PATH',
  'HOME',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'SYSTEMROOT',
  'SYSTEMDRIVE',
  'COMSPEC',
  'TEMP',
  'TMP',
  'TMPDIR',
  'LANG',
  'LC_ALL',
  'XDG_RUNTIME_DIR',
]);

async function prepararFrontend(temporario) {
  const destino = join(temporario, 'frontend');
  await mkdir(destino);
  const arquivos = [
    'src',
    'public',
    'next.config.ts',
    'postcss.config.mjs',
    'tsconfig.json',
    'package.json',
    'package-lock.json',
  ];
  await Promise.all(
    arquivos.map((arquivo) =>
      cp(join(frontend, arquivo), join(destino, arquivo), { recursive: true }),
    ),
  );
  await symlink(
    join(frontend, 'node_modules'),
    join(destino, 'node_modules'),
    windows ? 'junction' : 'dir',
  );
  return destino;
}

function navegadorInstalado() {
  const configurado = process.env.KORUS_BROWSER_EXECUTABLE;
  if (configurado) return configurado;
  const executaveis = windows
    ? [
        process.env.ProgramFiles,
        process.env['ProgramFiles(x86)'],
        process.env.LOCALAPPDATA,
      ]
        .filter(Boolean)
        .flatMap((base) => [
          join(base, 'Google/Chrome/Application/chrome.exe'),
          join(base, 'Microsoft/Edge/Application/msedge.exe'),
        ])
    : [
        '/usr/bin/google-chrome',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/usr/bin/microsoft-edge',
      ];
  const executavel = executaveis.find((arquivo) => existsSync(arquivo));
  if (!executavel) {
    throw new Error(
      'Defina KORUS_BROWSER_EXECUTABLE com o caminho de um navegador Chromium instalado.',
    );
  }
  return executavel;
}

function iniciar(executavel, args, opcoes) {
  const filho = spawn(executavel, args, {
    ...opcoes,
    detached: !windows,
    windowsHide: true,
  });
  let falha;
  filho.once('error', () => {
    falha = 'não foi possível iniciar o processo';
  });
  filho.once('exit', (status, signal) => {
    falha = `processo encerrado (${status ?? signal})`;
  });
  return {
    filho,
    get falha() {
      return falha;
    },
  };
}

function encerrar({ filho } = {}) {
  if (!filho?.pid || filho.exitCode !== null || filho.signalCode !== null)
    return;
  if (windows) {
    // A árvore pertence ao processo iniciado pelo smoke, inclusive os filhos do Next.
    const resultado = spawnSync(
      'taskkill.exe',
      ['/PID', String(filho.pid), '/T', '/F'],
      {
        stdio: 'ignore',
        windowsHide: true,
      },
    );
    if (resultado.status !== 0) filho.kill();
  } else {
    try {
      process.kill(-filho.pid, 'SIGTERM');
    } catch (erro) {
      if (erro.code !== 'ESRCH') throw erro;
    }
  }
}

async function aguardar(etapa, processo, verificar, segundos = 30) {
  const limite = Date.now() + segundos * 1000;
  while (Date.now() < limite) {
    if (processo?.falha) throw new Error(`${etapa}: ${processo.falha}.`);
    const resultado = await verificar();
    if (resultado) return resultado;
    await delay(250);
  }
  throw new Error(`Tempo esgotado em ${etapa}.`);
}

async function conectarNavegador(url) {
  const websocket = new WebSocket(url);
  const pendentes = new Map();
  let id = 0;
  let prazoConexao;
  try {
    await new Promise((aceitar, rejeitar) => {
      prazoConexao = setTimeout(
        () => rejeitar(new Error('O navegador não aceitou a conexão.')),
        10_000,
      );
      websocket.addEventListener('open', aceitar, { once: true });
      websocket.addEventListener(
        'error',
        () => rejeitar(new Error('Falha na conexão com o navegador.')),
        { once: true },
      );
    });
  } catch (erro) {
    websocket.close();
    throw erro;
  } finally {
    clearTimeout(prazoConexao);
  }

  websocket.addEventListener('message', ({ data }) => {
    const mensagem = JSON.parse(data);
    pendentes.get(mensagem.id)?.(mensagem);
  });

  return {
    fechar: () => websocket.close(),
    enviar(metodo, params) {
      const comando = ++id;
      return new Promise((aceitar, rejeitar) => {
        const prazo = setTimeout(() => {
          pendentes.delete(comando);
          rejeitar(new Error(`O navegador não respondeu a ${metodo}.`));
        }, 15_000);
        pendentes.set(comando, (mensagem) => {
          clearTimeout(prazo);
          pendentes.delete(comando);
          if (mensagem.error)
            rejeitar(new Error(`O navegador recusou ${metodo}.`));
          else aceitar(mensagem.result);
        });
        websocket.send(JSON.stringify({ id: comando, method: metodo, params }));
      });
    },
  };
}

export async function autenticarNoBff(origem, email, senha = 'senha-de-teste') {
  const login = await fetch(`${origem}/api/auth/login`, {
    method: 'POST',
    headers: {
      Origin: origem,
      'Content-Type': 'application/json',
      'x-korus-local-ip': '127.0.0.1',
      'x-korus-local-secret': process.env.BFF_PROXY_SECRET,
    },
    body: JSON.stringify({ email, senha }),
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!login.ok) {
    const { code } = await login.json().catch(() => ({}));
    const categoria = [
      'ORIGIN_NOT_ALLOWED',
      'AUTHORIZATION',
      'SERVICE_UNAVAILABLE',
    ].includes(code)
      ? ' (' + code + ')'
      : '';
    throw new Error(
      'Login da conta sintética retornou HTTP ' +
        login.status +
        categoria +
        '.',
    );
  }
  const cookie = login.headers
    .getSetCookie()
    .find((valor) => valor.startsWith('korus_session='))
    ?.split(';')[0];
  if (!cookie)
    throw new Error('O login não retornou a sessão da conta sintética.');

  return cookie;
}

export async function comNavegadorDeTeste(
  { origem, backendUrl, signal },
  executar,
) {
  const executavel = navegadorInstalado();
  const ambiente = Object.fromEntries(
    Object.entries(process.env).filter(([chave]) =>
      ambienteLocal.has(chave.toUpperCase()),
    ),
  );
  const temporario = await mkdtemp(join(tmpdir(), 'korus-browser-smoke-'));
  if (dirname(resolve(temporario)) !== resolve(tmpdir())) {
    throw new Error(
      'O perfil do navegador precisa ficar no diretório temporário.',
    );
  }
  const perfil = join(temporario, 'browser');
  const endereco = new URL(origem);
  let next;
  let browser;
  let cdp;
  let cdpPagina;
  try {
    const frontendTemporario = await prepararFrontend(temporario);
    next = iniciar(
      process.execPath,
      [
        join(frontend, 'node_modules/next/dist/bin/next'),
        'dev',
        '--webpack',
        '--hostname',
        endereco.hostname,
        '--port',
        endereco.port,
      ],
      {
        cwd: frontendTemporario,
        stdio: 'inherit',
        env: {
          ...ambiente,
          NODE_ENV: 'development',
          KORUS_BACKEND_URL: backendUrl,
          KORUS_PUBLIC_BACKEND_URL: backendUrl,
          AUTH_TRUSTED_ORIGINS: origem,
          BFF_PROXY_SECRET: process.env.BFF_PROXY_SECRET,
          BFF_IP_SOURCE: 'local-proxy',
          NEXT_TELEMETRY_DISABLED: '1',
        },
      },
    );
    await aguardar(
      'inicialização do frontend',
      next,
      async () => {
        signal?.throwIfAborted();
        try {
          return (
            await fetch(`${origem}/login`, {
              signal: AbortSignal.timeout(5000),
            })
          ).ok;
        } catch {
          return false;
        }
      },
      90,
    );
    browser = iniciar(
      executavel,
      [
        '--headless=new',
        '--no-first-run',
        '--disable-background-networking',
        '--remote-debugging-port=0',
        `--user-data-dir=${perfil}`,
        'about:blank',
      ],
      { stdio: 'ignore', env: ambiente },
    );
    const devTools = await aguardar(
      'inicialização do navegador',
      browser,
      async () => {
        signal?.throwIfAborted();
        const [porta, caminho] = await readFile(
          join(perfil, 'DevToolsActivePort'),
          'utf8',
        ).then(
          (valor) => valor.trim().split(/\r?\n/),
          () => [],
        );
        return /^\d+$/.test(porta ?? '') &&
          caminho?.startsWith('/devtools/browser/')
          ? { porta, navegador: `ws://127.0.0.1:${porta}${caminho}` }
          : undefined;
      },
    );
    cdp = await conectarNavegador(devTools.navegador);
    const socketPagina = await aguardar(
      'aba do navegador',
      browser,
      async () => {
        signal?.throwIfAborted();
        const abas = await fetch(
          `http://127.0.0.1:${devTools.porta}/json/list`,
          {
            signal: AbortSignal.timeout(5000),
          },
        ).then((resposta) => (resposta.ok ? resposta.json() : []));
        return abas.find(
          (aba) => aba.type === 'page' && aba.url === 'about:blank',
        )?.webSocketDebuggerUrl;
      },
    );
    cdpPagina = await conectarNavegador(socketPagina);
    const pagina = (metodo, params) => {
      signal?.throwIfAborted();
      return cdpPagina.enviar(metodo, params);
    };

    return await executar({
      enviar: pagina,
      async definirSessao(cookie) {
        signal?.throwIfAborted();
        await cdp.enviar('Storage.clearCookies');
        await cdp.enviar('Storage.setCookies', {
          cookies: [
            {
              name: 'korus_session',
              value: cookie.slice('korus_session='.length),
              url: origem,
              httpOnly: true,
              sameSite: 'Lax',
            },
          ],
        });
      },
      aguardarPagina(etapa, expression) {
        return aguardar(
          etapa,
          browser,
          async () => {
            const { result, exceptionDetails } = await pagina(
              'Runtime.evaluate',
              {
                returnByValue: true,
                awaitPromise: true,
                expression,
              },
            );
            if (exceptionDetails)
              throw new Error(etapa + ': verificação do navegador inválida.');
            return result.value;
          },
          60,
        );
      },
      async capturar(nome) {
        const diretorio = process.env.KORUS_BROWSER_CAPTURES_DIR;
        await mkdir(diretorio, { recursive: true });
        const { data } = await pagina('Page.captureScreenshot', {
          format: 'png',
          captureBeyondViewport: false,
        });
        await writeFile(
          join(diretorio, nome + '.png'),
          Buffer.from(data, 'base64'),
        );
      },
    });
  } finally {
    cdpPagina?.fechar();
    cdp?.fechar();
    encerrar(browser);
    encerrar(next);
    await rm(temporario, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 250,
    });
  }
}
