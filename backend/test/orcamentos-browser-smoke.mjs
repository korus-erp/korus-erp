import { autenticarNoBff, comNavegadorDeTeste } from './browser-smoke.mjs';

export async function smokeOrcamentos({ origem, backendUrl, filialId, vendedor, colega, desativarEstoque }) {
  await comNavegadorDeTeste({ origem, backendUrl }, async ({ enviar, definirSessao, aguardarPagina, capturar }) => {
    const url = origem + '/app/orcamentos?filialId=' + filialId;
    const clicar = (rotulo) => aguardarPagina(rotulo, `(() => {
      const alvo = [...document.querySelectorAll('button')].find(b =>
        (b.getAttribute('aria-label') || b.textContent.trim()) === ${JSON.stringify(rotulo)} && !b.disabled);
      if (!alvo) return false;
      alvo.click();
      return true;
    })()`);
    const dimensoes = (width, height) => enviar('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: 1, mobile: false,
    });
    await definirSessao(await autenticarNoBff(origem, vendedor));
    await dimensoes(1440, 1000);
    await enviar('Page.navigate', { url });
    await aguardarPagina('lista carregada', "document.body?.innerText.includes('Nenhum orçamento salvo')");
    for (const identificar of [false, true]) {
      await clicar('Novo orçamento');
      await clicar('Buscar');
      await clicar('Adicionar Notebook');
      await clicar('Adicionar Cadeira');
      await aguardarPagina('estoque suficiente', "document.body.innerText.includes('Disponibilidade suficiente · 4 livres na filial')");
      await enviar('Runtime.evaluate', { expression: `document.querySelector('input[aria-label="Quantidade de Cadeira"]').select()` });
      await enviar('Input.insertText', { text: '6' });
      await aguardarPagina('seis cadeiras com quatro livres', "document.body.innerText.includes('Disponibilidade parcial · 4 livres na filial') && document.body.innerText.includes('6.399,60')");
      await enviar('Runtime.evaluate', { expression: "document.getElementById('frete').select()" });
      await enviar('Input.insertText', { text: '150,00' });
      await aguardarPagina('total', "document.body.innerText.includes('6.549,60')");
      await enviar('Runtime.evaluate', { expression: "document.getElementById('observacoes').focus()" });
      await enviar('Input.insertText', { text: 'Proposta de teste' });
      if (identificar) {
        await clicar('Identificar cliente');
        await aguardarPagina('documento', "!!document.getElementById('documento-cliente')");
        await enviar('Runtime.evaluate', { expression: "document.getElementById('documento-cliente').focus()" });
        await enviar('Input.insertText', { text: '52998224725' });
        await clicar('Localizar');
        await clicar('Cadastrar cliente');
        await clicar('Salvar cliente');
        await aguardarPagina('identificação', "document.body.innerText.includes('***.***.***-25')");
      }
      await aguardarPagina('valores preservados', "document.body.innerText.includes('6.549,60') && document.getElementById('observacoes')?.value === 'Proposta de teste'");
      await clicar('Salvar rascunho');
      await aguardarPagina('salvamento', "document.body.innerText.includes('ORC-00000" + (identificar ? 2 : 1) + " salvo')");
    }
    await definirSessao(await autenticarNoBff(origem, colega));
    for (const [nome, largura, altura] of [['desktop', 1440, 1000], ['mobile', 390, 850]]) {
      await dimensoes(largura, altura);
      const { result } = await enviar('Runtime.evaluate', { expression: 'performance.timeOrigin' });
      await enviar('Page.reload', { ignoreCache: true });
      await aguardarPagina('lista do colega', `performance.timeOrigin !== ${result.value} &&
        document.body?.innerText.includes('6.549,60') && document.body.innerText.includes('ORC-000001')
        && (${largura} < 1280 || document.body.innerText.includes('Colega da filial'))
        && window.innerWidth === ${largura} && document.documentElement.scrollWidth <= window.innerWidth`);
      await capturar(nome + '-lista');
      await aguardarPagina('clientes', "document.body.innerText.includes('Cliente não identificado') && document.body.innerText.includes('***.***.***-25')");
      await clicar('Abrir ORC-000002');
      await aguardarPagina('detalhe recuperado', `(() => {
        const d = document.querySelector('[role=dialog]');
        return d?.innerText.includes('6.549,60') && d.innerText.includes('6.399,60')
          && d.innerText.includes('Disponibilidade parcial · 4 livres na filial')
          && d.innerText.includes('Sem disponibilidade · 0 livres na filial')
          && d.innerText.includes('Teste OPERACIONAL') && d.querySelector('#frete')?.value === '150,00'
          && d.innerText.includes('***.***.***-25') && d.querySelector('#observacoes')?.value === 'Proposta de teste'
          && d.scrollWidth <= d.clientWidth;
      })()`);
      await capturar(nome);
      if (nome === 'mobile') {
        await enviar('Runtime.evaluate', { expression: `document.querySelector('input[aria-label="Quantidade de Cadeira"]').scrollIntoView({ block: 'center' })` });
        await capturar('mobile-disponibilidade');
        await enviar('Runtime.evaluate', { expression: "document.querySelector('#frete').scrollIntoView({ block: 'center' })" });
        await capturar('mobile-total');
      }
    }
    await desativarEstoque();
    await definirSessao(await autenticarNoBff(origem, colega));
    await enviar('Page.navigate', { url });
    await aguardarPagina('lista em nova sessão', "!document.querySelector('[role=dialog]') && document.body?.innerText.includes('ORC-000002')");
    await clicar('Abrir ORC-000002');
    await aguardarPagina('detalhe sem Estoque', `(() => {
      const d = document.querySelector('[role=dialog]');
      return d?.innerText.includes('6.549,60') && !d.innerText.includes('livres na filial');
    })()`);
    await clicar('Buscar');
    await aguardarPagina('catálogo sem Estoque', "!!document.querySelector('button[aria-label=\"Adicionar Cadeira\"]') && !document.body.innerText.includes('livres na filial')");
  });
}
