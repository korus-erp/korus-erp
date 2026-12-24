import { autenticarNoBff, comNavegadorDeTeste } from './browser-smoke.mjs';

const cliente = 'Cliente demonstração do smoke';

async function cadastrarCliente({ origem, empresaId, filialId, cookie }) {
  const headers = { Origin: origem, 'Content-Type': 'application/json' };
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
}

export async function smokeClientes({
  origem,
  backendUrl,
  empresaId,
  filialId,
  email,
}) {
  await comNavegadorDeTeste(
    { origem, backendUrl },
    async ({ enviar: pagina, definirSessao, aguardarPagina, capturar }) => {
      const cookie = await autenticarNoBff(origem, email);
      await cadastrarCliente({ origem, empresaId, filialId, cookie });
      await definirSessao(cookie);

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
        const layout = await aguardarPagina(
          `listagem de Clientes em ${nome}`,
          `(() => {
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
        await capturar(nome);
      }
    },
  );
}
