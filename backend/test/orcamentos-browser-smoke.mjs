import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { autenticarNoBff, comNavegadorDeTeste } from './browser-smoke.mjs';

export async function smokeOrcamentos({
  origem, backendUrl, filialId, vendedor, colega, administrador, alterarPrecos, publicarMarca, vencerCaptura, desativarEstoque, prepararPdv,
}) {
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
    await clicar('Voltar à lista');
    await alterarPrecos();
    await clicar('Abrir ORC-000002');
    const precoAnterior = `[...document.querySelectorAll('fieldset')].find(
      f => f.querySelector(':scope > legend')?.textContent.includes('Notebook')
    )?.querySelectorAll('input[type=radio]')[1]`;
    const focarPrecoAnterior = `(() => {
      const radio = ${precoAnterior};
      radio.scrollIntoView({ block: 'center' });
      radio.focus();
      return document.activeElement === radio;
    })()`;
    const selecionarAnterior = async () => {
      await aguardarPagina('foco no preço anterior', focarPrecoAnterior);
      const tecla = { key: ' ', code: 'Space', windowsVirtualKeyCode: 32 };
      await enviar('Input.dispatchKeyEvent', { type: 'keyDown', ...tecla });
      await enviar('Input.dispatchKeyEvent', { type: 'keyUp', ...tecla });
      await aguardarPagina('preço anterior selecionado pelo teclado', `Boolean((${precoAnterior})?.checked)`);
    };
    await aguardarPagina('aumento em um produto e redução em outro', `(() => {
      const d = document.querySelector('[role=dialog]');
      const grupos = [...(d?.querySelectorAll('fieldset') ?? [])].filter(f => f.querySelector(':scope > legend'));
      return grupos.length === 2 && grupos.every(f => f.querySelector('input[type=radio]')?.checked) &&
        d.innerText.includes('2.600,00') && d.innerText.includes('600,00') &&
        d.innerText.includes('6.350,00') &&
        d.innerText.includes('Disponibilidade parcial · 4 livres na filial') && d.scrollWidth <= d.clientWidth;
    })()`);
    await aguardarPagina('foco na comparação mobile', focarPrecoAnterior);
    await capturar('mobile-precos-vigentes');
    await selecionarAnterior();
    await aguardarPagina('total com escolhas mistas', "document.querySelector('[role=dialog]')?.innerText.includes('6.249,90')");
    await clicar('Salvar rascunho');
    await aguardarPagina('lista com novo total', "document.body.innerText.includes('6.249,90') && !document.querySelector('[role=dialog]')");
    await vencerCaptura();
    await clicar('Abrir ORC-000002');
    await aguardarPagina('operacional sem autorização para preservar preço vencido', `Boolean((${precoAnterior})?.disabled)`);
    await enviar('Runtime.evaluate', { expression: `(${precoAnterior}).scrollIntoView({ block: 'center' })` });
    await capturar('mobile-excecao-operacional');

    await definirSessao(await autenticarNoBff(origem, administrador));
    await dimensoes(1440, 1000);
    await enviar('Page.navigate', { url });
    await clicar('Abrir ORC-000002');
    await aguardarPagina('administrador pode preservar o preço vencido', `Boolean((${precoAnterior}) && !(${precoAnterior}).disabled)`);
    await selecionarAnterior();
    await aguardarPagina('justificativa e salvamento bloqueado', `Boolean(document.querySelector('#justificativa-preco') &&
      [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Salvar rascunho')?.disabled)`);
    await enviar('Runtime.evaluate', { expression: "document.getElementById('justificativa-preco').focus()" });
    await enviar('Input.insertText', { text: 'Manter condição negociada' });
    await aguardarPagina('tabela com ações visíveis no desktop', `(() => {
      const tabela = document.querySelector('[role=dialog] table');
      return tabela && tabela.parentElement.scrollWidth <= tabela.parentElement.clientWidth;
    })()`);
    await capturar('desktop-excecao-administrador');
    await clicar('Salvar rascunho');
    await aguardarPagina('salvamento administrativo', "document.body.innerText.includes('ORC-000002 salvo') && !document.querySelector('[role=dialog]')");
    await desativarEstoque();
    await definirSessao(await autenticarNoBff(origem, colega));
    await enviar('Page.navigate', { url });
    await aguardarPagina('lista em nova sessão', "!document.querySelector('[role=dialog]') && document.body?.innerText.includes('ORC-000002') && document.body.innerText.includes('6.249,90')");
    await clicar('Abrir ORC-000002');
    await aguardarPagina('detalhe sem Estoque', `(() => {
      const d = document.querySelector('[role=dialog]');
      return d?.innerText.includes('6.350,00') && d.innerText.includes('Preço alterado') && !d.innerText.includes('livres na filial');
    })()`);
    await clicar('Buscar');
    await aguardarPagina('catálogo sem Estoque', "!!document.querySelector('button[aria-label=\"Adicionar Cadeira\"]') && !document.body.innerText.includes('livres na filial')");
    await clicar('Visualizar prévia');
    await aguardarPagina('prévia sem validade', `(() => {
      const d = document.querySelector('[role=dialog]:last-of-type') ?? [...document.querySelectorAll('[role=dialog]')].at(-1);
      return d?.innerText.includes('RASCUNHO') && d.innerText.includes('6.350,00') &&
        !d.innerText.includes('Validade') && !d.innerText.includes('Baixar PDF') && d.querySelector('img')?.naturalWidth;
    })()`);
    await capturar('desktop-previa');
    await dimensoes(390,844);
    await capturar('mobile-previa');
    await dimensoes(1440,1000);
    await clicar('Voltar à edição');
    await clicar('Emitir orçamento');
    await clicar('Confirmar emissão');
    await aguardarPagina('versão comercial', `(() => {
      const d = document.querySelector('[role=dialog]');
      return d?.innerText.includes('Versão 1') && d.innerText.includes('6.350,00') &&
        d.innerText.includes('Proposta de teste') && !d.innerText.includes('Salvar rascunho');
    })()`);
    await aguardarPagina('colega consulta sem cancelar', "!document.querySelector('[role=dialog]').innerText.includes('Cancelar orçamento')");
    await capturar('desktop-emitido');
    const salvarPdf = async nome => {
      await clicar('Visualizar e imprimir PDF');
      await aguardarPagina('leitor do PDF', "document.querySelector('iframe')?.src.startsWith('blob:')");
      const { result } = await enviar('Runtime.evaluate', {
        returnByValue: true, awaitPromise: true,
        expression: `fetch(document.querySelector('iframe').src).then(r => r.blob()).then(blob => new Promise(resolve => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.readAsDataURL(blob);
        }))`,
      });
      const bytes = Buffer.from(result.value.split(',')[1], 'base64');
      if (bytes.subarray(0,5).toString() !== '%PDF-') throw new Error('PDF inválido');
      await writeFile(join(process.env.KORUS_BROWSER_CAPTURES_DIR, nome + '.pdf'), bytes);
      await clicar('Voltar ao documento');
    };
    await salvarPdf('primeira-impressao');
    await publicarMarca();
    await salvarPdf('reimpressao');
    await dimensoes(390,844);
    await aguardarPagina('documento mobile', `(() => {
      const d = document.querySelector('[role=dialog]');
      return d?.innerText.includes('Notebook') && d.scrollWidth <= d.clientWidth;
    })()`);
    await capturar('mobile-emitido');
    await clicar('Iniciar revisão');
    await aguardarPagina('revisão mobile', "document.querySelector('[role=dialog]')?.innerText.includes('Salvar revisão')");
    await clicar('Voltar à lista');
    await definirSessao(await autenticarNoBff(origem, vendedor));
    await enviar('Page.navigate', { url });
    await aguardarPagina('lista com revisão', "document.body?.innerText.includes('Revisão em elaboração') && !document.querySelector('[role=dialog]')");
    await clicar('Abrir ORC-000002');
    await clicar('Descartar revisão');
    await aguardarPagina('justificativa do descarte', "!!document.getElementById('motivo-descarte')");
    await enviar('Runtime.evaluate', { expression: "document.getElementById('motivo-descarte').focus()" });
    await enviar('Input.insertText', { text: 'Cliente preferiu manter a proposta' });
    await capturar('mobile-descarte');
    await clicar('Confirmar descarte');
    await aguardarPagina('descarte por outro vendedor', "document.body.innerText.includes('Revisão descartada') && !document.querySelector('[role=dialog]')");
    await clicar('Abrir ORC-000002');
    await clicar('Iniciar revisão');
    await clicar('Emitir revisão');
    await clicar('Confirmar emissão');
    await aguardarPagina('segunda emissão', "document.querySelector('[role=dialog]')?.innerText.includes('Versão 2')");
    await aguardarPagina('segunda emissão sem notificações sobrepostas', "!document.body.innerText.includes('Revisão descartada') && !document.body.innerText.includes('Versão comercial 2 registrada')");
    await capturar('mobile-segunda-emissao');
    await clicar('Versão anterior');
    await aguardarPagina('histórico mobile', `(() => {
      const d = document.querySelector('[role=dialog]');
      return d?.innerText.includes('VERSÃO SUBSTITUÍDA') && d.innerText.includes('6.350,00') &&
        d.innerText.includes('Colega da filial') && d.scrollWidth <= d.clientWidth;
    })()`);
    await capturar('mobile-historico');
    await dimensoes(1440, 1000);
    await aguardarPagina('histórico desktop', "window.innerWidth === 1440 && !!document.querySelector('[role=dialog] table')");
    await capturar('desktop-historico');
    await clicar('Versão atual');
    await clicar('Cancelar orçamento');
    await aguardarPagina('justificativa em foco', "document.activeElement?.id === 'motivo-cancelamento'");
    await enviar('Input.insertText', { text: 'Negociação encerrada pelo cliente' });
    await aguardarPagina('confirmação habilitada', "Array.from(document.querySelectorAll('button')).some(b => b.textContent.trim() === 'Confirmar cancelamento' && !b.disabled)");
    await capturar('desktop-cancelamento');
    await dimensoes(390, 844);
    await aguardarPagina('confirmação mobile', `(() => {
      const d = document.querySelector('#motivo-cancelamento')?.closest('[role=dialog]');
      return window.innerWidth === 390 && d?.innerText.includes('ORC-000002') && d.scrollWidth <= d.clientWidth;
    })()`);
    await capturar('mobile-cancelamento');
    await clicar('Confirmar cancelamento');
    await aguardarPagina('cancelamento na lista', "document.body.innerText.includes('Cancelado') && !document.querySelector('[role=dialog]')");
    await clicar('Abrir ORC-000002');
    await clicar('Versão anterior');
    await aguardarPagina('histórico cancelado preservado', `(() => {
      const d = document.querySelector('[role=dialog]');
      return d?.innerText.includes('ORÇAMENTO CANCELADO') && d.innerText.includes('VERSÃO SUBSTITUÍDA') &&
        d.innerText.includes('6.350,00') && !d.innerText.includes('Iniciar revisão') && !d.innerText.includes('Cancelar orçamento') &&
        d.scrollWidth <= d.clientWidth;
    })()`);
    await aguardarPagina('histórico sem notificação sobreposta', "!document.body.innerText.includes('O histórico foi preservado.')");
    await capturar('mobile-historico-cancelado');
    await definirSessao(await autenticarNoBff(origem, administrador));
    await dimensoes(1440, 1000);
    await enviar('Page.navigate', { url: origem + '/app/orcamentos?contextoFiliais=todas' });
    await aguardarPagina('consolidado', "!!document.querySelector('#orc-filial:enabled') && !document.querySelector('[role=dialog]')");
    await enviar('Runtime.evaluate', {expression: "document.getElementById('orc-numero').focus()"});
    await enviar('Input.insertText',{text:'ORC-000002'});
    await clicar('Buscar');
    await aguardarPagina('pesquisa por número', "!!document.getElementById('orc-numero') && document.body.innerText.includes('ORC-000002') && !document.body.innerText.includes('ORC-000001')");
    for (const largura of [1440,390]) {
      await dimensoes(largura, largura < 1280 ? 850 : 1000);
      await aguardarPagina('apenas consulta em '+largura, `window.innerWidth === ${largura} &&
        !!document.querySelector('${largura < 1280 ? 'dl' : 'table'}') &&
        document.documentElement.scrollWidth <= window.innerWidth && !document.body.innerText.includes('Novo orçamento')`);
      if (largura === 1440) {
        await aguardarPagina('tabela ao lado da navegação', "document.querySelector('table')?.getBoundingClientRect().left >= 280");
      } else {
        await aguardarPagina('ficha ocupa a área disponível', "document.querySelector('dl')?.getBoundingClientRect().width >= 310");
        await enviar('Runtime.evaluate', {expression:"document.querySelector('dl').scrollIntoView({block:'center'})"});
      }
      await capturar('consolidado-'+largura);
      await clicar('Abrir ORC-000002');
      await clicar('Versão anterior');
      await aguardarPagina('histórico em leitura', "document.querySelector('[role=dialog]')?.innerText.includes('VERSÃO SUBSTITUÍDA')");
      await clicar('Voltar à lista');
      await aguardarPagina('retorno filtrado', "!document.querySelector('[role=dialog]') && document.getElementById('orc-numero').value === 'ORC-000002'");
    }
    await clicar('Limpar filtros');
    await aguardarPagina('sem filtros', "document.body.innerText.includes('ORC-000001') && !!document.querySelector('#orc-documento:enabled')");
    await enviar('Runtime.evaluate', { expression: "document.getElementById('orc-documento').focus()" });
    await enviar('Input.insertText', { text: '52998224725' });
    await clicar('Buscar');
    await aguardarPagina('documento protegido', `document.body.innerText.includes('ORC-000002') &&
      !document.body.innerText.includes('ORC-000001') && !location.href.includes('52998224725') &&
      !performance.getEntriesByType('resource').some(r => r.name.includes('52998224725'))`);

    await prepararPdv();
    await dimensoes(1440, 1000);
    const acessar = async (email) => {
      await definirSessao(await autenticarNoBff(origem, email));
      await enviar('Page.navigate', { url });
      await aguardarPagina('orçamentos da filial', "!document.querySelector('#orc-filial') && document.body?.innerText.includes('ORC-000002')");
    };
    const selecionar = selector => aguardarPagina('seleção de ' + selector, `(() => {
      const campo = document.querySelector(${JSON.stringify(selector)});
      if (!campo?.options[1]) return false;
      campo.selectedIndex = 1;
      campo.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    const preencher = async (selector, text) => {
      await aguardarPagina('campo ' + selector, `(() => {
        const campo = ${selector};
        if (!campo || campo.disabled) return false;
        campo.select();
        return true;
      })()`);
      await enviar('Input.insertText', { text });
    };
    const campo = texto => `[...document.querySelectorAll('label')].find(l => l.innerText.includes(${JSON.stringify(texto)}))?.querySelector('input')`;
    const recebeu = texto => aguardarPagina(texto, 'document.body?.innerText.includes(' + JSON.stringify(texto) + ')');
    await acessar(vendedor);
    for (const frete of [true, false]) {
      await clicar('Novo orçamento');
      await clicar('Buscar');
      await clicar('Adicionar Cadeira');
      if (frete) await preencher("document.getElementById('frete')", '150,00');
      await clicar('Salvar rascunho');
      const numero = frete ? 'ORC-000003' : 'ORC-000004';
      await recebeu(numero + ' salvo');
      await clicar('Abrir ' + numero);
      await clicar('Emitir orçamento');
      await clicar('Confirmar emissão');
      if (frete) {
        await aguardarPagina('frete preservado sem conversão', `(() => {
          const d = document.querySelector('[role=dialog]');
          return d?.innerText.includes('sem frete para retirada') && d.innerText.includes('750,00') && !d.innerText.includes('Converter em venda');
        })()`);
        await capturar('b06-frete');
        await clicar('Voltar à lista');
      } else await recebeu('Converter em venda');
    }
    await acessar(colega);
    await clicar('Abrir ORC-000004');
    const converter = async () => {
      await clicar('Converter em venda');
      await selecionar('select[name=caixa]');
      await preencher("document.querySelector('[role=dialog] input[type=number]')", '1');
      await clicar('Conferir distribuição');
      await recebeu('Distribuição conferida');
      await dimensoes(390, 844);
      await aguardarPagina('conferência mobile', "window.innerWidth === 390 && document.querySelector('[role=dialog]').scrollWidth <= document.querySelector('[role=dialog]').clientWidth");
      await capturar('b06-conferencia-mobile');
      await dimensoes(1440, 1000);
      await clicar('Confirmar conversão');
      await aguardarPagina('carrinho confirmado', "!!document.querySelector('a[href*=carrinho]')");
      await enviar('Runtime.evaluate', {expression:"document.querySelector('a[href*=carrinho]').click()"});
      await recebeu('Reserva ativa');
      await recebeu('Cadeira');
    };
    await converter();
    await clicar('Cancelar atendimento');
    await clicar('Confirmar cancelamento');
    await recebeu('Atendimento cancelado');
    await enviar('Page.navigate', { url });
    await clicar('Abrir ORC-000004');
    await recebeu('Encerrada sem conversão');
    await capturar('b06-cancelada');
    await converter();
    await enviar('Page.navigate', { url });
    await clicar('Abrir ORC-000004');
    await recebeu('Retomar carrinho');
    await enviar('Runtime.evaluate', {expression:"document.querySelector('[role=dialog] a[href*=carrinho]').click()"});
    await recebeu('Reserva ativa');
    await capturar('b06-carrinho');
    await clicar('Ir para pagamento');
    await preencher(campo('Valor do lançamento'), '200,00');
    await enviar('Runtime.evaluate', {expression:campo('Confirmo o recebimento') + '.click()'});
    await clicar('Incluir recebimento');
    await clicar('Dinheiro');
    await preencher(campo('Valor recebido'), '450,00');
    await clicar('Incluir recebimento');
    await aguardarPagina('revisar pagamentos', `(() => {
      const b = [...document.querySelectorAll('button')].find(b => b.textContent.includes('Revisar e concluir') && !b.disabled);
      if (!b) return false;
      b.click();
      return true;
    })()`);
    await recebeu('50,00');
    await capturar('b06-pagamentos');
    await clicar('Confirmar venda');
    await recebeu('Venda concluída');
    await clicar('Comprovante da venda');
    await recebeu('Imprimir');
    await capturar('b06-comprovante');
    await acessar(administrador);
    await clicar('Abrir ORC-000004');
    await recebeu('Ver venda');
    await capturar('b06-convertido');
    await salvarPdf('b06-convertido');
    await enviar('Runtime.evaluate', {expression:"[...document.querySelectorAll('[role=dialog] a[href*=vendas]')].at(-1).click()"});
    await clicar('Devolução integral');
    await selecionar('[role=dialog] select');
    await preencher("document.querySelector('[role=dialog] textarea')", 'Retorno para inspeção');
    await preencher(campo('Valor a estornar · PIX'), '200,00');
    await preencher(campo('Valor a estornar · Dinheiro'), '400,00');
    await enviar('Runtime.evaluate', {expression:campo('Estorno externo confirmado') + '.click()'});
    await clicar('Revisar operação');
    await capturar('b06-devolucao');
    await clicar('Confirmar devolução');
    await recebeu('Operação registrada');
    await recebeu('Imprimir');
    await capturar('b06-estorno');
    await acessar(administrador);
    await clicar('Abrir ORC-000004');
    await recebeu('Devolução integral');
    await capturar('b06-historico');
  });
}
