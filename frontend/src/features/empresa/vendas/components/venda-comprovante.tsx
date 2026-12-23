"use client";

import { Button } from "@/components/ui/button";
import { DialogBody, DialogClose, DialogFooter } from "@/components/ui/dialog";
import { brandStyle } from "@/config/brand";
import { BrandLogo } from "@/components/ui/brand-logo";
import { useMarcaDocumento } from "@/features/empresa/white-label/hooks/use-marca-documento";
import { formatarSaldo, meiosPagamento, rotuloCaixa } from "@/features/empresa/caixas/model/caixa";
import { dataVenda, estadoVenda, rotuloVenda, type DetalheVenda, type OperacaoPos } from "../model/historico";
import { centavos, decimal } from "../model/recebimento";
import styles from "./venda-comprovante.module.css";

export function VendaComprovante({ venda, empresaNome, filialNome, operacao, clientesHabilitados, modal = false }: { clientesHabilitados: boolean; modal?: boolean; venda: DetalheVenda; empresaNome: string; filialNome: string; operacao?: OperacaoPos }) {
  const { marca, logo, podeImprimir, preparando, imprimir, onLogoReady, onLogoFailure } = useMarcaDocumento(modal);
  const identificacao = venda.identificacaoComprovante;
  const titulo = operacao
    ? operacao.acao === "CANCELAR_CONCLUIDA" ? "Comprovante de cancelamento" : "Comprovante de devolução"
    : "Comprovante de venda";
  const botaoImprimir = <Button disabled={!podeImprimir} loading={preparando} onClick={imprimir}>Imprimir</Button>;
  const comprovante = <div style={brandStyle(marca)} className="space-y-5 p-4">
    {!modal && <div className={`${styles.actions} mx-auto flex max-w-xl flex-wrap items-center justify-between gap-3`}><p className="text-sm text-muted">Comprovante não fiscal · bobina de 80 mm</p>{botaoImprimir}</div>}
    <article className={styles.receipt} aria-label={titulo + " não fiscal"}>
      <header className="border-b border-primary-strong pb-2 text-center">
        <BrandLogo key={logo} brand={marca} onReady={onLogoReady} onBrandFailure={onLogoFailure} />
        {marca.colors.primaryForeground && <p className="font-bold">{marca.name}</p>}
        <h1>{titulo.toUpperCase()}</h1><p className="my-3 border-y-2 py-2 font-bold">SEM VALOR FISCAL</p><p>{empresaNome}</p><p>Filial: {filialNome}</p>{identificacao && <p className="text-xs">{identificacao.origem === "CONCLUSAO" ? "Identificação na conclusão" : "Identificação cadastral atual"}</p>}</header>
      <section><p>{rotuloVenda(venda.id)}</p><p>Conclusão: {dataVenda(venda.concluidaEm!)}</p><p>Situação atual: {estadoVenda(venda.estado)}</p>{(identificacao || clientesHabilitados) && <><p>Cliente: {identificacao?.nome ?? (identificacao ? "Cliente identificado" : "Cliente não identificado")}</p>{identificacao && <p>Documento: {identificacao.documento}</p>}</>}<p>Vendedor: {venda.vendedor?.nome ?? "Nome indisponível"}</p><p>{rotuloCaixa(venda.caixaId)}</p></section>
      {operacao ? <>
        <section>
          <p>Operação: {dataVenda(operacao.ocorridoEm)}</p>
          <p>Caixa do estorno: {rotuloCaixa(operacao.caixaId)}</p>
          <p>Responsável: {operacao.atorNome ?? "Nome indisponível"}</p>
          {operacao.justificativa && <p>Justificativa: {operacao.justificativa}</p>}
        </section>
        <section><h2>ITENS DA OPERAÇÃO</h2><ul>{operacao.itens.map(item => <li key={item.id}>
          <p>{item.quantidade} × {venda.itens.find(original => original.id === item.itemVendaId)?.nomeProduto ?? "Item da venda"} · {formatarSaldo(item.valor)}</p>
          {item.pendente > 0 && <p>Pendentes de inspeção: {item.pendente}</p>}
          {item.inspecoes.map(inspecao => <p key={inspecao.id}>{inspecao.quantidade} · {inspecao.resultado === "APTO_REVENDA" ? "Apta para revenda" : "Inapta para revenda"}{inspecao.localDescricao && " · " + inspecao.localDescricao}</p>)}
        </li>)}</ul></section>
        <section><h2>ESTORNOS</h2><ul>{operacao.estornos.map(estorno => <li key={estorno.id}>{meiosPagamento[estorno.meio]} · {formatarSaldo(estorno.valor)}</li>)}</ul>
          <p className="text-base font-bold">TOTAL ESTORNADO: {formatarSaldo(operacao.total)}</p>
        </section>
      </> : <>
      <section><h2>ITENS ORIGINAIS</h2><ul>{venda.itens.map(item => {
        const rateio = venda.rateios?.find(r => r.itemId === item.id);
        return <li key={item.id}><p>{item.nomeProduto}</p><p>{item.quantidade} × {formatarSaldo(item.precoUnitario)} = {formatarSaldo(decimal(centavos(item.precoUnitario) * BigInt(item.quantidade)))}</p>{rateio && <p>Líquido do item: {formatarSaldo(rateio.liquido)}</p>}</li>;
      })}</ul></section>
      <section><p>Subtotal: {formatarSaldo(venda.subtotal)}</p><p>{venda.comercial?.ajuste?.tipo === "ACRESCIMO" ? "Acréscimo" : "Desconto"}: {formatarSaldo(venda.comercial?.valorMonetario ?? "0.00")}</p><p className="text-base font-bold">TOTAL ORIGINAL: {formatarSaldo(venda.comercial?.totalLiquido ?? venda.subtotal)}</p></section>
      <section><h2>PAGAMENTOS ORIGINAIS</h2><ul>{venda.pagamentos?.map(p => <li key={p.id}>{meiosPagamento[p.meio]}{p.parcelas ? ` · ${p.parcelas} parcelas` : ""}<p>Recebido: {formatarSaldo(p.recebido)} · Líquido: {formatarSaldo(p.liquido)}</p></li>)}</ul><p>Troco: {formatarSaldo(venda.troco ?? "0.00")}</p></section>
      {!!venda.posVenda?.length && <section><h2>PÓS-VENDA</h2><ul>{venda.posVenda.map(op => <li key={op.id}>{op.acao === "CANCELAR_CONCLUIDA" ? "Cancelamento" : "Devolução"} · {dataVenda(op.ocorridoEm)} · {formatarSaldo(op.total)}</li>)}</ul><p>Os valores originais da venda permanecem preservados.</p></section>}
      </>}
      <section className="text-center"><p>Documento não fiscal. Não substitui nota fiscal.</p><p>Korus</p></section>
    </article>
  </div>;
  return modal ? <>
    <DialogBody>{comprovante}</DialogBody>
    <DialogFooter>
      <DialogClose asChild><Button variant="secondary">Voltar</Button></DialogClose>
      {botaoImprimir}
    </DialogFooter>
  </> : comprovante;
}
