import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import sharp from 'sharp';
import { AppModule } from '../src/app.module.js';
import { AuthConfig } from '../src/auth/auth.config.js';
import { configureAuthHttp } from '../src/auth/auth-http.js';
import { DatabaseConfig } from '../src/database/database-config.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { criarHashDeSenha } from '../src/identidades/domain/senha.js';
import { configurarWhiteLabelHttp } from '../src/white-label/white-label-http.js';
import { WhiteLabelStorage } from '../src/white-label/white-label.storage.js';
import { autenticarNoBff, comNavegadorDeTeste } from './browser-smoke.mjs';
import { cadastroPersistidoParaTeste } from './empresa-cadastro.fixture.js';

const tema = {
  nome: 'Loja Azul de Teste',
  primaria: '#38BDF8',
  secundaria: '#112244',
  cabecalho: 'SECUNDARIA',
  cantos: 'PADRAO',
};
const viewports = [
  { nome: 'desktop', width: 1440, height: 1000 },
  { nome: 'mobile', width: 390, height: 850 },
];

function validarBancoDescartavel(valor, usuario) {
  const url = URL.parse(valor ?? '');
  if (
    !url ||
    url.hostname !== '127.0.0.1' ||
    url.username !== usuario ||
    !/^\/korus_test_[a-f0-9]+$/.test(url.pathname)
  ) {
    throw new Error(
      'O smoke requer o PostgreSQL descartável do runner isolado.',
    );
  }
}

async function criarUsuarios(banco, empresaId) {
  const senhaHash = await criarHashDeSenha('senha-de-teste');
  const superior = `${randomUUID()}@white-label.test`;
  const administrador = `${randomUUID()}@white-label.test`;
  await banco.usuario.create({
    data: {
      nome: 'Super Admin sintético',
      email: superior,
      perfil: 'SUPER_ADMIN',
      estado: 'ATIVA',
      habilitada: true,
      credencial: { create: { senhaHash } },
    },
  });
  await banco.usuario.create({
    data: {
      nome: 'Administrador sintético',
      email: administrador,
      perfil: 'ADMINISTRADOR',
      empresaId,
      estado: 'ATIVA',
      habilitada: true,
      credencial: { create: { senhaHash } },
    },
  });
  return { superior, administrador };
}

function clienteBff(origem, cookie, signal) {
  return async (rota, { method = 'GET', body, arquivo = false } = {}) => {
    signal.throwIfAborted();
    const resposta = await fetch(new URL(rota, origem), {
      method,
      headers: {
        Origin: origem,
        Cookie: cookie,
        ...(body === undefined
          ? {}
          : { 'Content-Type': arquivo ? 'image/png' : 'application/json' }),
      },
      ...(body === undefined
        ? {}
        : { body: arquivo ? body : JSON.stringify(body) }),
      redirect: 'error',
      signal: AbortSignal.timeout(45_000),
    });
    if (!resposta.ok) {
      await resposta.body?.cancel();
      throw new Error(`${method} ${rota} retornou HTTP ${resposta.status}.`);
    }
    return resposta.json();
  };
}

async function imagem(cor) {
  return sharp({
    create: { width: 64, height: 64, channels: 3, background: cor },
  })
    .png()
    .toBuffer();
}

async function prepararRascunho(bff, empresaId) {
  const empresa = `/api/super-admin/empresas/${empresaId}`;
  const modulos = await bff(`${empresa}/modulos`);
  expect(modulos.modulos).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        codigo: 'WHITE_LABEL',
        disponivel: true,
        habilitado: false,
      }),
    ]),
  );
  await bff(`${empresa}/modulos`, {
    method: 'PATCH',
    body: {
      versaoEsperada: modulos.versao,
      alteracoes: [{ codigo: 'WHITE_LABEL', habilitado: true }],
    },
  });
  const base = `${empresa}/white-label`;
  const { revisao } = await bff(base);
  const rascunho = await bff(`${base}/rascunho`, {
    method: 'PATCH',
    body: { revisao, ...tema },
  });
  const logo = await bff(`${base}/rascunho/logo?revisao=${rascunho.revisao}`, {
    method: 'PUT',
    body: await imagem(tema.primaria),
    arquivo: true,
  });
  const favicon = await bff(
    `${base}/rascunho/favicon?revisao=${logo.revisao}`,
    {
      method: 'PUT',
      body: await imagem(tema.secundaria),
      arquivo: true,
    },
  );
  expect(favicon.publicada).toBeNull();
  const previa = await bff(`${base}/preview`);
  expect(previa).toMatchObject({
    revisao: favicon.revisao,
    contrasteValido: true,
    temLogo: true,
    temFavicon: true,
  });
}

function camposEstaveis(width, visiveis = false) {
  const campos = ['wl-cabecalho', 'wl-cantos'].map((id) =>
    document.getElementById(id),
  );
  if (
    !campos.every(
      (campo) => campo instanceof HTMLSelectElement && !campo.disabled,
    )
  )
    return null;
  if (campos[0].value !== 'SECUNDARIA' || campos[1].value !== 'PADRAO')
    return null;
  const dentro = campos.every((campo) => {
    const area = campo.getBoundingClientRect();
    const estilo = getComputedStyle(campo);
    return (
      area.width > 0 &&
      area.height > 0 &&
      area.left >= 0 &&
      area.right <= width &&
      (!visiveis || (area.top >= 0 && area.bottom <= window.innerHeight)) &&
      (estilo.appearance !== 'base-select' ||
        (estilo.display === 'flex' && estilo.alignItems === 'center'))
    );
  });
  return dentro && window.innerWidth === width;
}

async function painelCarregado(width, nome) {
  const main = document.querySelector('main[data-shell-content]');
  if (
    !main?.innerText.includes('Produtos ativos') ||
    main.innerText.includes('Carregando dashboard')
  )
    return null;
  const marca = document.querySelector('[data-application-shell]');
  const logo = [...document.images].find((imagem) => imagem.alt === nome);
  const favicons = [...document.querySelectorAll('link[rel="icon"]')];
  const faviconPronto =
    favicons.length === 1 && favicons[0].href.startsWith('blob:');
  const dadosProntos =
    marca?.innerText.includes(nome) &&
    logo?.complete &&
    logo.naturalWidth > 0 &&
    new URL(logo.src).pathname === '/api/empresa/white-label/publicado/logo' &&
    faviconPronto;
  const layoutEstavel =
    window.innerWidth === width &&
    document.documentElement.scrollWidth <= width &&
    (width >= 1024 || main.getBoundingClientRect().left < 2);
  if (!dadosProntos || !layoutEstavel) return false;
  const imagem = new Image();
  imagem.src = favicons[0].href;
  await imagem.decode();
  return imagem.naturalWidth > 0;
}

async function ensaiarPublicacao(navegador, origem, empresa, emails, signal) {
  const empresaId = empresa.id;
  const filialId = empresa.filiais[0].id;
  const { enviar, definirSessao, aguardarPagina, capturar } = navegador;
  const viewport = ({ width, height }) =>
    enviar('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
  const navegar = (caminho) =>
    enviar('Page.navigate', { url: new URL(caminho, origem).href });
  const clicar = (rotulo) =>
    aguardarPagina(
      rotulo,
      `
    (() => {
      const botao = [...document.querySelectorAll('button')].find(
        item => (item.getAttribute('aria-label') ?? item.textContent.trim()) === ${JSON.stringify(rotulo)} &&
          !item.disabled && item.getClientRects().length > 0,
      );
      if (!botao) return false;
      botao.click();
      return true;
    })()
  `,
    );

  const superior = await autenticarNoBff(origem, emails.superior);
  await prepararRascunho(clienteBff(origem, superior, signal), empresaId);
  await definirSessao(superior);
  await viewport(viewports[0]);
  await navegar(`/admin/empresas/${empresaId}/white-label`);
  await clicar('Abrir prévia');
  await aguardarPagina(
    'logo e favicon da prévia',
    `
    ['logo', 'favicon'].every(tipo => [...document.images].some(
      imagem => new URL(imagem.src).pathname.endsWith('/preview/' + tipo) &&
        imagem.complete && imagem.naturalWidth > 0
    ))
  `,
  );
  await clicar('Publicar tema');
  await clicar('Confirmar publicação');
  await aguardarPagina(
    'publicação confirmada',
    "document.body?.innerText.includes('Tema publicado.')",
  );
  for (const tamanho of viewports) {
    await viewport(tamanho);
    await aguardarPagina(
      `campos do rascunho em ${tamanho.nome}`,
      `(${camposEstaveis.toString()})(${tamanho.width})`,
    );
    await enviar('Runtime.evaluate', {
      expression:
        "document.getElementById('wl-cabecalho').scrollIntoView({ block: 'center' })",
    });
    await aguardarPagina(
      `campos visíveis em ${tamanho.nome}`,
      `(${camposEstaveis.toString()})(${tamanho.width}, true)`,
    );
    await capturar(`admin-${tamanho.nome}`);
  }

  const administrador = await autenticarNoBff(origem, emails.administrador);
  await definirSessao(administrador);
  const bff = clienteBff(origem, administrador, signal);
  await expect(
    bff('/api/empresa/white-label/publicado'),
  ).resolves.toMatchObject({
    empresa: empresaId,
    publicacao: { tema, temLogo: true, temFavicon: true },
  });
  for (const tamanho of viewports) {
    await viewport(tamanho);
    await navegar(`/app/dashboard?filialId=${encodeURIComponent(filialId)}`);
    await aguardarPagina(
      `painel e mídia em ${tamanho.nome}`,
      `(${painelCarregado.toString()})(${tamanho.width}, ${JSON.stringify(tema.nome)})`,
    );
    await capturar(`empresa-${tamanho.nome}`);
  }
  await clicar('Abrir menu principal');
  await aguardarPagina(
    'logo visível no menu mobile',
    `
    (() => {
      const logo = document.querySelector('[role="dialog"] [data-shell-logo] img');
      return logo?.alt === ${JSON.stringify(tema.nome)} &&
        logo.complete && logo.naturalWidth > 0 && logo.getBoundingClientRect().width > 0;
    })()
  `,
  );
}

it.runIf(process.env.KORUS_BROWSER_WHITE_LABEL === '1')(
  'valida White-label publicado em desktop e mobile com mídia real',
  async ({ onTestFinished, signal }) => {
    validarBancoDescartavel(process.env.TEST_DATABASE_URL, 'korus_runtime');
    validarBancoDescartavel(
      process.env.TEST_MIGRATION_DATABASE_URL,
      'korus_migrator',
    );
    const bucket = process.env.KORUS_WHITE_LABEL_TEST_R2_BUCKET;
    if (!bucket || process.env.WHITE_LABEL_R2_BUCKET !== bucket) {
      throw new Error('O bucket privado de teste precisa ser confirmado.');
    }
    const origem = process.env.KORUS_BROWSER_ORIGIN;
    if (!/^http:\/\/localhost:\d+$/.test(origem ?? ''))
      throw new Error('Origem local de teste obrigatória.');
    const pool = new Pool({
      connectionString: process.env.TEST_MIGRATION_DATABASE_URL,
    });
    const banco = new PrismaClient({ adapter: new PrismaPg(pool) });
    let app;
    let empresa;
    let ensaio;
    onTestFinished(async () => {
      try {
        if (ensaio) await Promise.allSettled([ensaio]);
        if (app && empresa) {
          const armazenamento = app.get(WhiteLabelStorage);
          const midias = await banco.whiteLabelMidia.findMany({
            where: { empresaId: empresa.id },
            select: { id: true, chaveObjeto: true },
          });
          for (const { id, chaveObjeto } of midias) {
            expect(chaveObjeto).toBe(`white-label/${empresa.id}/${id}`);
          }
          const remocoes = await Promise.allSettled(
            midias.map(({ chaveObjeto }) => armazenamento.remover(chaveObjeto)),
          );
          if (remocoes.some(({ status }) => status === 'rejected')) {
            throw new Error(
              'Falha ao remover mídia sintética do bucket de teste.',
            );
          }
        }
      } finally {
        await app?.close();
        await banco.$disconnect();
        await pool.end();
      }
    }, 90_000);

    const auth = new AuthConfig({ AUTH_TRUSTED_ORIGINS: origem });
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DatabaseConfig)
      .useValue({ url: process.env.TEST_DATABASE_URL })
      .overrideProvider(AuthConfig)
      .useValue(auth)
      .compile();
    app = modulo.createNestApplication(new FastifyAdapter(), { logger: false });
    await configureAuthHttp(app, auth);
    configurarWhiteLabelHttp(app);
    await app.listen(0, '127.0.0.1');
    const backendUrl = await app.getUrl();
    const cadastro = cadastroPersistidoParaTeste();
    empresa = await banco.empresa.create({
      include: { filiais: { select: { id: true } } },
      data: {
        ...cadastro,
        nomeFantasia: 'Empresa sintética do smoke',
        filiais: {
          create: {
            nome: 'Matriz sintética',
            cnpj: cadastro.cnpj,
            endereco: 'Endereço sintético',
            contato: 'Teste',
          },
        },
      },
    });
    const emails = await criarUsuarios(banco, empresa.id);
    signal.throwIfAborted();
    ensaio = comNavegadorDeTeste({ origem, backendUrl, signal }, (navegador) =>
      ensaiarPublicacao(navegador, origem, empresa, emails, signal),
    );
    await ensaio;
  },
  240_000,
);
