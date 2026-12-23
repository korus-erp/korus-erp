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
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const frontend = fileURLToPath(new URL('../../frontend/', import.meta.url));
const windows = process.platform === 'win32';
const cliente = 'Cliente demonstração do smoke';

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

async function cadastrarCliente({ origem, empresaId, filialId, email }) {
  const headers = { Origin: origem, 'Content-Type': 'application/json' };
  const login = await fetch(`${origem}/api/auth/login`, {
    method: 'POST',
    headers: {
      ...headers,
      'x-korus-local-ip': '127.0.0.1',
      'x-korus-local-secret': process.env.BFF_PROXY_SECRET,
    },
    body: JSON.stringify({ email, senha: 'senha-de-teste' }),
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

  const cadastro = await fetch(
    `${origem}/api/empresa/empresas/${empresaId}/filiais/${filialId}/clientes`,
    {
      method: 'POST',
      headers: { ...headers, Cookie: cookie },
      body: JSON.stringify({
        documento: '529.982.247-25',
        nome: cliente,
        endereco: {
          cep: '01310-100',
          logradouro: 'Avenida Paulista',
          numero: '12A',
          bairro: 'Bela Vista',
          cidade: 'São Paulo',
          uf: 'SP',
        },
      }),
    },
  );
  if (cadastro.status !== 201)
    throw new Error(`Cadastro sintético retornou HTTP ${cadastro.status}.`);
  return cookie.slice('korus_session='.length);
}

export async function smokeClientes({
  origem,
  backendUrl,
  empresaId,
  filialId,
  email,
}) {
  const executavel = navegadorInstalado();
  const temporario = await mkdtemp(join(tmpdir(), 'korus-clientes-smoke-'));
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
          ...process.env,
          NODE_ENV: 'development',
          KORUS_BACKEND_URL: backendUrl,
          AUTH_TRUSTED_ORIGINS: origem,
          BFF_IP_SOURCE: 'local-proxy',
          NEXT_TELEMETRY_DISABLED: '1',
        },
      },
    );
    await aguardar(
      'inicialização do frontend',
      next,
      async () => {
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
    const sessao = await cadastrarCliente({
      origem,
      empresaId,
      filialId,
      email,
    });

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
      { stdio: 'ignore' },
    );
    const devTools = await aguardar(
      'inicialização do navegador',
      browser,
      async () => {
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
    await cdp.enviar('Storage.setCookies', {
      cookies: [
        {
          name: 'korus_session',
          value: sessao,
          url: origem,
          httpOnly: true,
          sameSite: 'Lax',
        },
      ],
    });
    const socketPagina = await aguardar(
      'aba do navegador',
      browser,
      async () => {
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
    const pagina = (metodo, params) => cdpPagina.enviar(metodo, params);

    const capturas = [];
    for (const [nome, width, height] of [
      ['desktop', 1440, 1000],
      ['mobile', 390, 850],
    ]) {
      await pagina('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await pagina('Page.navigate', {
        url: `${origem}/app/clientes?filialId=${filialId}`,
      });
      const layout = await aguardar(
        `listagem de Clientes em ${nome}`,
        browser,
        async () => {
          const { result } = await pagina('Runtime.evaluate', {
            returnByValue: true,
            expression: `(() => {
            if (!document.body?.innerText.includes(${JSON.stringify(cliente)})) return null;
            const labels = ['Buscar', 'Localizar', 'Cadastrar cliente'];
            const botoes = [...document.querySelectorAll('button')];
            return {
              largura: window.innerWidth,
              cabe: document.documentElement.scrollWidth <= window.innerWidth,
              visiveis: labels.every((label) => botoes.some((botao) => {
                const area = botao.getBoundingClientRect();
                return botao.textContent.trim() === label && area.width > 0
                  && area.left >= 0 && area.right <= window.innerWidth
                  && area.top >= 0 && area.bottom <= window.innerHeight;
              }))
            };
          })()`,
          });
          return result.value;
        },
      );
      const largura =
        typeof layout.largura === 'number'
          ? `${layout.largura}px`
          : 'indisponível';
      if (layout.largura !== width || !layout.cabe || !layout.visiveis) {
        throw new Error(
          `Layout ${nome}: largura esperada ${width}px, medida ${largura}; página e ações devem caber na viewport.`,
        );
      }
      const { data } = await pagina('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: false,
      });
      capturas.push({ nome, bytes: Buffer.from(data, 'base64') });
    }

    const diretorio = process.env.KORUS_BROWSER_CAPTURES_DIR;
    await mkdir(diretorio, { recursive: true });
    for (const { nome, bytes } of capturas)
      await writeFile(join(diretorio, `${nome}.png`), bytes);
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
