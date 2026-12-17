"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageTitle } from "@/components/ui/page-title";
import { DialogBody } from "@/components/ui/dialog";
import { formatMask } from "@/components/ui/masked-input-model";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { korusBrand } from "@/config/brand";
import { formatarMoedaBRL } from "@/lib/moeda";
import { formatarSaldo } from "../../caixas/model/caixa";
import {
  conteudoRecibo,
  documentoTexto,
  identificacaoHistoricaGarantia,
  meioPagamentoTexto,
  nomePeca,
  pecasAplicadasDoRecibo,
  podeEmitirGarantia,
  reciboConclusao,
  reciboGarantia,
  reciboV1,
  rotuloDecisaoOrigem,
  rotuloDecisaoTipo,
  type ConteudoRecibo,
  type DocumentoTipo,
  type Pagamentos,
  type PecasDocumento,
} from "../model/documentos";
import {
  formatarDataDocumento,
  rotuloCustodia,
  rotuloMotivoEncerramento,
  rotuloProposta,
  situacaoTexto,
  eventoFinanceiroTexto,
  vigenciaGarantiaTexto,
  type Detalhe,
  type Retirada,
} from "../model/os";
import { consultarPagamentos, consultarOs, listarPecasDocumento, mensagemDocumento } from "../services/os-http";

type Props = {
  osId: string;
  documento: DocumentoTipo;
  filialIdSessao: string | null;
  empresaNomeFantasia: string | null;
  filiaisAtivas: readonly { id: string; nome: string }[];
  modo?: "pagina" | "modal";
  onClose?: () => void;
};

const dataOu = (value: string | null | undefined) => value ? formatarDataDocumento(value) : "Não registrado";
const textoOu = (value: string | null | undefined) => value?.trim() || "Não registrado";
const moedaOu = (value: string | null | undefined) => {
  if (!value) return "Não informado";
  try { return formatarMoedaBRL(value); } catch { return value; }
};
const saldoOu = (valor: string | null | undefined) => valor == null ? "Não informado" : formatarSaldo(valor);
const cpfOu = (value: string | undefined) => value ? formatMask(value, "cpf") : "Não registrado";
const telefoneOu = (value: string | undefined) => value ? formatMask(value, "phone") : "Não registrado";

const logoDocumento = korusBrand.logoWideUrl || korusBrand.logoUrl;

function DocumentoHeader({ documento, empresa, filial, osId, geradoEm, onLogoLoad, onLogoError }: { documento: DocumentoTipo; empresa: string; filial: string; osId: string; geradoEm: Date; onLogoLoad: () => void; onLogoError: () => void }) {
  return <header className="space-y-3 border-b border-line pb-4">
    {logoDocumento ? <Image src={logoDocumento} alt={korusBrand.name} width={1500} height={500} unoptimized priority onLoad={onLogoLoad} onError={onLogoError} className="block h-12 w-auto max-w-full object-contain object-left print:h-12" /> : <p className="text-sm font-bold text-muted">{korusBrand.name}</p>}
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><PageTitle>{documentoTexto[documento]}</PageTitle><p className="mt-2 max-w-2xl text-sm leading-6 text-muted">Dados cadastrais atuais: {empresa} · {filial}</p></div>
      <p className="rounded-control border border-danger px-3 py-2 text-center text-sm font-bold uppercase tracking-wide text-danger">Documento não fiscal</p>
    </div>
    <dl className="grid gap-1 text-sm sm:grid-cols-2">
      <div><dt className="text-muted">Identificador da OS</dt><dd className="break-all font-medium">{osId}</dd></div>
      <div><dt className="text-muted">Consulta gerada em</dt><dd suppressHydrationWarning className="font-medium">{formatarDataDocumento(geradoEm)}</dd></div>
    </dl>
  </header>;
}

function Secao({ titulo, descricao, children }: { titulo: string; descricao?: string; children: React.ReactNode }) {
  return <section className="documento-secao space-y-3">
    <div><h2 className="text-lg font-semibold text-ink">{titulo}</h2>{descricao && <p className="text-sm text-muted">{descricao}</p>}</div>
    {children}
  </section>;
}

function TabelaResponsiva({ children }: { children: React.ReactNode }) {
  return <div className="w-full overflow-x-auto print:overflow-visible">{children}</div>;
}

function DadosClienteAparelho({ cliente, aparelho }: { cliente?: ConteudoRecibo["cliente"]; aparelho?: ConteudoRecibo["aparelho"] }) {
  const identificadores = aparelho?.identificadores ?? [];
  return <div className="grid gap-4 sm:grid-cols-2">
    <div><h3 className="text-sm font-semibold text-ink">Cliente</h3><p className="mt-1 text-sm">Nome: {textoOu(cliente?.nome)}</p><p className="text-sm">CPF: {cpfOu(cliente?.cpf)}</p><p className="text-sm">Telefone: {telefoneOu(cliente?.telefone)}</p></div>
    <div><h3 className="text-sm font-semibold text-ink">Aparelho</h3><p className="mt-1 text-sm">Marca/modelo: {[aparelho?.marca, aparelho?.modelo].filter(Boolean).join(" · ") || "Não registrado"}</p><p className="text-sm">Cor: {textoOu(aparelho?.cor)}</p>{identificadores.length ? identificadores.map((item, index) => <p key={index} className="text-sm">{item.tipo ?? "Identificador"}: {textoOu(item.valor)}</p>) : <p className="text-sm">Identificador: Não registrado</p>}</div>
  </div>;
}

function Checklist({ itens }: { itens?: ConteudoRecibo["checklist"] }) {
  if (!itens?.length) return <p className="text-sm text-muted">Checklist não registrado.</p>;
  return <TabelaResponsiva><table className="documento-tabela w-full border-collapse text-sm">
    <thead><tr><th scope="col">Item</th><th scope="col">Condição</th><th scope="col">Observação</th></tr></thead>
    <tbody>{itens.map((item, index) => <tr key={index}><td>{textoOu(item.item)}</td><td>{textoOu(item.condicao)}</td><td>{textoOu(item.observacao)}</td></tr>)}</tbody>
  </table></TabelaResponsiva>;
}

function VersaoRecibo({ versao, geradoEm, conteudo }: { versao: number; geradoEm: string; conteudo: ConteudoRecibo }) {
  const temRecebimento = !!(conteudo.cliente || conteudo.aparelho || conteudo.defeitoRelatado || conteudo.checklist?.length || conteudo.custodiaAbertaEm);
  const temDetalhe = temRecebimento || conteudo.proposta || conteudo.decisao || conteudo.conclusao || conteudo.retirada || conteudo.garantia || conteudo.motivoEncerramento;
  return <div className="documento-bloco rounded-control border border-line p-3">
    <h3 className="font-semibold text-ink">Versão {versao} · {dataOu(geradoEm)}{conteudo.situacao && conteudo.situacao in situacaoTexto ? ` · ${situacaoTexto[conteudo.situacao as keyof typeof situacaoTexto]}` : ""}</h3>
    {conteudo.motivoEncerramento && <p className="text-sm">Motivo do encerramento: {rotuloMotivoEncerramento(conteudo.motivoEncerramento)}</p>}
    {temRecebimento && <div className="mt-2 space-y-1 text-sm"><p><strong>Recebimento:</strong> {textoOu(conteudo.cliente?.nome)} · {[conteudo.aparelho?.marca, conteudo.aparelho?.modelo].filter(Boolean).join(" · ") || "Aparelho não registrado"}</p>{conteudo.defeitoRelatado && <p><strong>Defeito:</strong> {conteudo.defeitoRelatado}</p>}{conteudo.checklist?.length ? <p><strong>Checklist:</strong> {conteudo.checklist.length} item(ns) registrado(s).</p> : null}{conteudo.custodiaAbertaEm && <p><strong>Custódia aberta em:</strong> {dataOu(conteudo.custodiaAbertaEm)}</p>}</div>}
    {conteudo.proposta && <div className="mt-2 space-y-1 text-sm"><p><strong>Proposta:</strong> versão {conteudo.proposta.numeroVersao ?? "não informada"} · {conteudo.proposta.tipo === "PRECO_ACORDADO" ? "Preço acordado" : "Orçamento"} · {moedaOu(conteudo.proposta.valorTotal)}</p>{conteudo.proposta.diagnostico && <p><strong>Diagnóstico:</strong> {conteudo.proposta.diagnostico}</p>}{conteudo.proposta.itens?.length ? <ul className="list-disc pl-5">{conteudo.proposta.itens.map((item, index) => <li key={index}>{textoOu(item.descricao)} · {item.quantidade === undefined ? "Não informado" : item.quantidade} × {moedaOu(item.valorUnitario)}</li>)}</ul> : null}{conteudo.proposta.taxaDiagnostico && <p><strong>Taxa de diagnóstico:</strong> {moedaOu(conteudo.proposta.taxaDiagnostico.valor)} · {conteudo.proposta.taxaDiagnostico.autorizadaPreviamente ? "autorizada previamente" : "não autorizada previamente"}</p>}{conteudo.proposta.condicoes && <p className="whitespace-pre-wrap"><strong>Condições:</strong> {conteudo.proposta.condicoes}</p>}{conteudo.proposta.condicoesGarantia && <p className="whitespace-pre-wrap"><strong>Garantia da proposta:</strong> {conteudo.proposta.condicoesGarantia}</p>}</div>}
    {conteudo.decisao && <p className="mt-2 text-sm"><strong>Decisão:</strong> {rotuloDecisaoTipo(conteudo.decisao.tipo)} · {rotuloDecisaoOrigem(conteudo.decisao.origem)} · {dataOu(conteudo.decisao.decididaEm)}</p>}
    {conteudo.conclusao && <div className="mt-2 space-y-1 text-sm"><p><strong>Conclusão:</strong> {textoOu(conteudo.conclusao.resultadoTecnico)}</p><p><strong>Condição final:</strong> {textoOu(conteudo.conclusao.condicaoFinal)}</p><p><strong>Data:</strong> {dataOu(conteudo.conclusao.concluidaEm)}</p></div>}
    {conteudo.retirada && <p className="mt-2 text-sm"><strong>Retirada:</strong> {textoOu(conteudo.retirada.recebedorIdentificacao)} · {dataOu(conteudo.retirada.entregueEm)}</p>}
    {conteudo.garantia && <p className="mt-2 whitespace-pre-wrap text-sm"><strong>Garantia:</strong> início em {dataOu(conteudo.garantia.inicioEm)} · {textoOu(conteudo.garantia.termos)}</p>}
    {!temDetalhe && <p className="mt-2 text-sm text-muted">Versão registrada sem proposta, decisão, conclusão ou retirada.</p>}
  </div>;
}

function Custodia({ detalhe }: { detalhe: Detalhe }) {
  if (!detalhe.custodia.length) return <EmptyState title="Sem eventos de custódia" description="Nenhum evento de custódia registrado." />;
  return <ol className="documento-secao divide-y divide-line">{detalhe.custodia.map((evento, index) => <li key={index} className="py-2 text-sm"><strong>{rotuloCustodia(evento.tipo)}</strong><span className="block text-xs text-muted">{dataOu(evento.ocorridoEm)}</span>{evento.observacao && <span>{evento.observacao}</span>}</li>)}</ol>;
}

function Propostas({ detalhe }: { detalhe: Detalhe }) {
  if (!detalhe.propostas.length) return <EmptyState title="Nenhuma proposta registrada" description="A OS não possui propostas." />;
  return <div className="space-y-2">{detalhe.propostas.map((proposta) => <div key={proposta.numeroVersao} className="documento-secao rounded-control border border-line p-3 text-sm"><p className="font-semibold">Versão {proposta.numeroVersao} · {proposta.tipo === "ORCAMENTO" ? "Orçamento" : "Preço acordado"}</p><p>{rotuloProposta(proposta.situacao)} · {moedaOu(proposta.valorTotal)} · {dataOu(proposta.criadaEm)}</p>{proposta.condicoesGarantia && <p><strong>Garantia da proposta:</strong> {proposta.condicoesGarantia}</p>}</div>)}</div>;
}

function TabelaPecasAplicadas({ aplicadas, pecas, parcial }: { aplicadas: ReturnType<typeof pecasAplicadasDoRecibo>; pecas: PecasDocumento | null; parcial: boolean }) {
  return <><TabelaResponsiva><table className="documento-tabela w-full border-collapse text-sm"><thead><tr><th scope="col">Peça</th><th scope="col">Quantidade aplicada</th><th scope="col">Local</th><th scope="col">Data</th></tr></thead><tbody>{aplicadas.map((peca, index) => { const nome = peca.usoId ? nomePeca(pecas, peca.usoId) : { nome: "Nome não preservado no recibo", local: null, ocorridoEm: null }; return <tr key={`${peca.usoId ?? index}`}><td>{nome.nome}</td><td>{peca.quantidadeAplicada === undefined ? "Não informado" : peca.quantidadeAplicada}</td><td>{nome.local ?? "Não informado"}</td><td>{dataOu(nome.ocorridoEm)}</td></tr>; })}</tbody></table></TabelaResponsiva>{parcial && <p role="alert" className="text-sm text-warning">Relação de peças parcial. Nomes ausentes aparecem como “Nome não preservado no recibo”.</p>}</>;
}

function PecasEPagamentos({ detalhe, pecas, pecasError, pecasLoading, pagamentos, pagamentosError, pagamentosLoading, onRetry }: { detalhe: Detalhe; pecas: PecasDocumento | null; pecasError: boolean; pecasLoading: boolean; pagamentos: Pagamentos | null; pagamentosError: boolean; pagamentosLoading: boolean; onRetry: () => void }) {
  const recibo = reciboConclusao(detalhe);
  const aplicadas = pecasAplicadasDoRecibo(recibo);
  const live = pecas?.itens ?? [];
  return <div className="space-y-6">
    <Secao titulo="Peças" descricao="Quantidades históricas do recibo; nomes e locais são do cadastro atual.">
      {pecasLoading ? <LoadingState spinnerOnly message="Carregando peças" /> : aplicadas.length ? <>
        {pecasError && <div className="space-y-2"><p role="alert" className="text-sm text-warning">Nomes de peças indisponíveis; as quantidades abaixo vêm do recibo.</p><Button variant="secondary" onClick={onRetry}>Tentar carregar nomes novamente</Button></div>}
        <TabelaPecasAplicadas aplicadas={aplicadas} pecas={pecas} parcial={!!pecas?.parcial} />
      </> : pecasError ? <div className="space-y-2"><p role="alert" className="text-sm text-danger">Peças indisponíveis nesta visualização.</p><Button variant="secondary" onClick={onRetry}>Tentar carregar peças novamente</Button></div> : live.length ? <><p className="text-sm text-warning">Posição atual: o recibo ainda não possui peças consolidadas.</p><TabelaResponsiva><table className="documento-tabela w-full border-collapse text-sm"><thead><tr><th scope="col">Peça</th><th scope="col">Quantidade</th><th scope="col">Local</th><th scope="col">Data</th></tr></thead><tbody>{live.map((item) => <tr key={item.usoId}><td>{item.produtoNome}</td><td>{item.quantidadeAplicada}</td><td>{item.localDescricao || "Não informado"}</td><td>{dataOu(item.ocorridoEm)}</td></tr>)}</tbody></table></TabelaResponsiva>{pecas?.parcial && <p role="alert" className="text-sm text-warning">Relação de peças parcial.</p>}</> : <EmptyState title="Nenhuma peça registrada" description="A OS não possui peças aplicadas." />}
    </Secao>
    <Secao titulo="Pagamentos" descricao="Posição atual consultada agora; não faz parte do snapshot do recibo e não comprova quitação.">
      {pagamentosLoading ? <LoadingState spinnerOnly message="Carregando pagamentos" /> : pagamentosError ? <div className="space-y-2"><p role="alert" className="text-sm text-danger">Pagamentos indisponíveis nesta visualização.</p><Button variant="secondary" onClick={onRetry}>Tentar carregar pagamentos novamente</Button></div> : pagamentos ? <><TabelaResponsiva><table className="documento-tabela w-full border-collapse text-sm"><thead><tr><th scope="col">Data</th><th scope="col">Meio</th><th scope="col">Valor</th></tr></thead><tbody>{pagamentos.pagamentos.length ? pagamentos.pagamentos.map((pagamento, index) => <tr key={index}><td>{dataOu(pagamento.ocorridoEm)}</td><td>{meioPagamentoTexto[pagamento.meio]}</td><td>{moedaOu(pagamento.valor)}</td></tr>) : <tr><td colSpan={3}>Nenhum pagamento registrado.</td></tr>}</tbody></table></TabelaResponsiva><dl className="mt-2 grid gap-1 text-sm sm:grid-cols-3"><div><dt className="text-muted">Valor devido</dt><dd>{saldoOu(pagamentos.pendenteDiscriminacao ? null : pagamentos.valorTotal)}</dd></div><div><dt className="text-muted">Recebido líquido</dt><dd>{saldoOu(pagamentos.totalPago)}</dd></div><div><dt className="text-muted">Saldo a receber</dt><dd>{saldoOu(pagamentos.saldoRestante)}</dd></div>{pagamentos.valorADevolver != null && <div><dt className="text-muted">Valor a devolver</dt><dd>{saldoOu(pagamentos.valorADevolver)}</dd></div>}</dl></> : <EmptyState title="Pagamentos indisponíveis" description="Não foi possível consultar os pagamentos." />}
    </Secao>
  </div>;
}

function Recebimento({ detalhe }: { detalhe: Detalhe }) {
  const recibo = reciboV1(detalhe);
  if (!recibo) return <Card className="p-4"><h2 className="text-lg font-semibold">Comprovante de recebimento indisponível</h2><p className="mt-2 text-sm text-muted">A versão 1 do recibo não foi localizada. O documento não será reconstruído com dados atuais.</p></Card>;
  const conteudo = conteudoRecibo(recibo);
  return <div className="space-y-6">
    <Secao titulo="Dados do recebimento" descricao={`Versão ${recibo.versao} gerada em ${dataOu(recibo.geradoEm)}.`}>
      <DadosClienteAparelho cliente={conteudo.cliente} aparelho={conteudo.aparelho} />
      <p className="text-sm"><strong>Defeito relatado:</strong> {textoOu(conteudo.defeitoRelatado)}</p>
      <p className="text-sm"><strong>Custódia aberta em:</strong> {dataOu(conteudo.custodiaAbertaEm)}</p>
    </Secao>
    <Secao titulo="Checklist de entrada"><Checklist itens={conteudo.checklist} /></Secao>
    <p className="rounded-control border border-line bg-subtle p-3 text-sm font-medium">O aparelho ficou sob responsabilidade do estabelecimento.</p>
  </div>;
}

function RetiradaSecao({ retirada, motivo }: { retirada: Retirada | null; motivo: string | null }) {
  if (!retirada) return null;
  return <Secao titulo={motivo === "ORCAMENTO_RECUSADO" ? "Retirada sem reparo" : "Retirada"}>
    <p className="text-sm"><strong>Recebedor:</strong> {textoOu(retirada.recebedorIdentificacao)}</p>
    <p className="text-sm"><strong>Entregue em:</strong> {dataOu(retirada.entregueEm)}</p>
    {motivo === "ORCAMENTO_RECUSADO" && <p className="text-sm text-muted">A OS foi encerrada por orçamento recusado. Não há garantia de reparo.</p>}
  </Secao>;
}

function Garantia({ detalhe, pecas, pecasError, pecasLoading, onRetry }: { detalhe: Detalhe; pecas: PecasDocumento | null; pecasError: boolean; pecasLoading: boolean; onRetry: () => void }) {
  if (!podeEmitirGarantia(detalhe)) return <Card className="p-4"><h2 className="text-lg font-semibold">Recibo de garantia indisponível</h2><p className="mt-2 text-sm text-muted">A garantia é emitida somente após o encerramento com reparo realizado e a retirada do aparelho pelo cliente.</p></Card>;
  const recibo = reciboGarantia(detalhe);
  if (!recibo) return <Card className="p-4"><h2 className="text-lg font-semibold">Recibo de garantia indisponível</h2><p className="mt-2 text-sm text-muted">O recibo final com conclusão, retirada e garantia não foi localizado. O documento não será reconstruído com dados atuais.</p></Card>;
  const conteudo = conteudoRecibo(recibo);
  const identificacao = identificacaoHistoricaGarantia(detalhe, recibo);
  const conclusao = conteudo.conclusao;
  const retirada: Retirada | null = conteudo.retirada ? { recebedorIdentificacao: conteudo.retirada.recebedorIdentificacao ?? "", entregueEm: conteudo.retirada.entregueEm ?? "", entreguePor: "" } : null;
  const garantia = conteudo.garantia;
  const aplicadas = pecasAplicadasDoRecibo(recibo);
  const termos = garantia?.termos?.trim();
  return <div className="space-y-6">
    <Secao titulo="Cliente e aparelho" descricao={`Versão ${recibo.versao} gerada em ${dataOu(recibo.geradoEm)}.${identificacao.dadosDaEntrada.length ? ` Dados ausentes nesta versão recuperados do recibo de entrada (versão 1): ${identificacao.dadosDaEntrada.join(", ")}.` : ""}`}><DadosClienteAparelho cliente={identificacao.cliente} aparelho={identificacao.aparelho} /></Secao>
    <Secao titulo="Conclusão do reparo">
      <p className="text-sm"><strong>Resultado técnico:</strong> {textoOu(conclusao?.resultadoTecnico)}</p>
      <p className="text-sm"><strong>Condição final:</strong> {textoOu(conclusao?.condicaoFinal)}</p>
      <p className="text-sm"><strong>Concluída em:</strong> {dataOu(conclusao?.concluidaEm)}</p>
    </Secao>
    <Secao titulo="Peças aplicadas" descricao="Quantidades do recibo; nomes atuais do cadastro.">
      {pecasLoading ? <LoadingState spinnerOnly message="Carregando peças" /> : aplicadas.length ? <>
        {pecasError && <div className="space-y-2"><p role="alert" className="text-sm text-warning">Nomes de peças indisponíveis; as quantidades abaixo vêm do recibo.</p><Button variant="secondary" onClick={onRetry}>Tentar carregar nomes novamente</Button></div>}
        <TabelaPecasAplicadas aplicadas={aplicadas} pecas={pecas} parcial={!!pecas?.parcial} />
      </> : <p className="text-sm text-muted">Nenhuma peça aplicada registrada.</p>}
    </Secao>
    {retirada ? <RetiradaSecao retirada={retirada} motivo={detalhe.motivoEncerramento} /> : <Secao titulo="Retirada"><p className="text-sm text-muted">Retirada não registrada no recibo.</p></Secao>}
    <Secao titulo="Garantia">
      <p className="text-sm"><strong>Início:</strong> {dataOu(garantia?.inicioEm)}</p>
      {termos ? <p className="text-sm"><strong>Condições específicas:</strong> <span className="whitespace-pre-wrap">{termos}</span></p> : <p role="alert" className="rounded-control border border-warning bg-warning-soft p-3 text-sm text-warning print:border-black print:bg-white print:text-black">Condições específicas de garantia não informadas. Não há prazo ou cobertura contratual adicional registrados nesta Ordem de Serviço. Permanecem preservados os direitos de garantia legal previstos na legislação aplicável.</p>}
    </Secao>
  </div>;
}

function Evolucao({ detalhe, pecas, pecasError, pecasLoading, pagamentos, pagamentosError, pagamentosLoading, onRetry }: { detalhe: Detalhe; pecas: PecasDocumento | null; pecasError: boolean; pecasLoading: boolean; pagamentos: Pagamentos | null; pagamentosError: boolean; pagamentosLoading: boolean; onRetry: () => void }) {
  return <div className="space-y-6">
    <Secao titulo="Dados atuais da OS" descricao="Informações cadastrais atuais; o histórico fica nas versões do recibo.">
      <DadosClienteAparelho cliente={detalhe.cliente} aparelho={detalhe.aparelho} />
      <p className="text-sm"><strong>Situação:</strong> {situacaoTexto[detalhe.situacao]}{detalhe.motivoEncerramento ? ` · ${rotuloMotivoEncerramento(detalhe.motivoEncerramento)}` : ""}</p>
      <p className="text-sm"><strong>Defeito relatado:</strong> {detalhe.defeitoRelatado}</p>
    </Secao>
    <Secao titulo="Versões do recibo" descricao="Cada versão é um registro imutável. Versões antigas não são recalculadas.">{detalhe.recibos.length ? detalhe.recibos.map((recibo) => <VersaoRecibo key={recibo.versao} versao={recibo.versao} geradoEm={recibo.geradoEm} conteudo={conteudoRecibo(recibo)} />) : <EmptyState title="Nenhuma versão do recibo" description="A OS não possui versões persistidas." />}</Secao>
    <Secao titulo="Histórico de custódia"><Custodia detalhe={detalhe} /></Secao>
    <Secao titulo="Propostas"><Propostas detalhe={detalhe} /></Secao>
    <PecasEPagamentos detalhe={detalhe} pecas={pecas} pecasError={pecasError} pecasLoading={pecasLoading} pagamentos={pagamentos} pagamentosError={pagamentosError} pagamentosLoading={pagamentosLoading} onRetry={onRetry} />
    <RetiradaSecao retirada={detalhe.retirada} motivo={detalhe.motivoEncerramento} />
  </div>;
}

export function OsDocumentoScreen({ osId, documento, filialIdSessao, empresaNomeFantasia, filiaisAtivas, modo = "pagina", onClose }: Props) {
  const [detalhe, setDetalhe] = useState<Detalhe | null>(null);
  const [pecas, setPecas] = useState<PecasDocumento | null>(null);
  const [pagamentos, setPagamentos] = useState<Pagamentos | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [pecasError, setPecasError] = useState(false);
  const [pagamentosError, setPagamentosError] = useState(false);
  const [pecasLoading, setPecasLoading] = useState(documento !== "recebimento");
  const [pagamentosLoading, setPagamentosLoading] = useState(documento === "evolucao");
  const [retry, setRetry] = useState(0);
  const [geradoEm] = useState(() => new Date());
  const [logoReady, setLogoReady] = useState(!logoDocumento);
  const [logoError, setLogoError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    consultarOs(filialIdSessao, osId, fetch, controller.signal).then((value) => {
      if (controller.signal.aborted) return;
      setDetalhe(value);
      if (documento === "recebimento") {
        setPecasLoading(false);
        return;
      }
      if (documento === "garantia" && !podeEmitirGarantia(value)) {
        setPecasLoading(false);
        return;
      }
      const filialId = value.filialId;
      listarPecasDocumento(filialId, osId, fetch, controller.signal).then(
        (page) => { if (!controller.signal.aborted) { setPecas(page); setPecasLoading(false); } },
        () => { if (!controller.signal.aborted) { setPecasError(true); setPecasLoading(false); } },
      );
      if (documento === "evolucao") {
        consultarPagamentos(filialId, osId, fetch, controller.signal).then(
          (value) => { if (!controller.signal.aborted) { setPagamentos(value); setPagamentosLoading(false); } },
          () => { if (!controller.signal.aborted) { setPagamentosError(true); setPagamentosLoading(false); } },
        );
      }
    }, (reason) => {
      if (!controller.signal.aborted) {
        setDetailError(mensagemDocumento(reason));
        setPecasLoading(false);
        setPagamentosLoading(false);
      }
    });
    return () => controller.abort();
  }, [documento, filialIdSessao, osId, retry]);

  const filial = detalhe ? filiaisAtivas.find((item) => item.id === detalhe.filialId)?.nome ?? null : null;
  const pronto = detalhe !== null && !pecasLoading && !pagamentosLoading;
  const disponivel = detalhe !== null && (documento === "recebimento" ? reciboV1(detalhe) !== null : documento === "garantia" ? podeEmitirGarantia(detalhe) : true);
  const podeImprimir = pronto && disponivel && !detailError && logoReady && !logoError;
  const backHref = detalhe ? `/app/ordens-servico/${encodeURIComponent(osId)}?filialId=${encodeURIComponent(detalhe.filialId)}` : `/app/ordens-servico/${encodeURIComponent(osId)}`;
  const recarregar = () => {
    setDetailError(null);
    setDetalhe(null);
    setPecas(null);
    setPagamentos(null);
    setPecasError(false);
    setPagamentosError(false);
    setPecasLoading(documento !== "recebimento");
    setPagamentosLoading(documento === "evolucao");
    setRetry((value) => value + 1);
  };

  const conteudo = <div className={`documento-impresso mx-auto w-full max-w-4xl space-y-6 bg-white p-4 text-ink md:p-8 print:max-w-none print:p-0${modo === "modal" ? " documento-modal-print" : ""}`}>
    <DocumentoHeader documento={documento} empresa={empresaNomeFantasia?.trim() || "Empresa não identificada"} filial={filial ?? "Filial não identificada"} osId={osId} geradoEm={geradoEm} onLogoLoad={() => { setLogoReady(true); setLogoError(false); }} onLogoError={() => { setLogoReady(false); setLogoError(true); }} />
    {disponivel && detalhe && (detalhe.retornoGarantia || detalhe.retornosGarantia?.length || detalhe.garantia) ? <Secao titulo="Referências da garantia">
      {detalhe.garantia?.prazoDias && <p>Prazo individual: {detalhe.garantia.prazoDias} dias corridos.</p>}
      {detalhe.motivoEncerramento === "REPARO_REALIZADO" && <p>Vigência da garantia deste reparo: {vigenciaGarantiaTexto[detalhe.garantia?.vigencia ?? "INDETERMINAVEL"]}</p>}
      {detalhe.retornoGarantia && <>
        <p className="break-all">OS de origem: {detalhe.retornoGarantia.origemId}</p>
        {detalhe.retornoGarantia.origemId !== detalhe.retornoGarantia.raizId && <p className="break-all">Primeira OS da garantia: {detalhe.retornoGarantia.raizId}</p>}
        <p>Vigência na solicitação: {vigenciaGarantiaTexto[detalhe.retornoGarantia.vigencia]}</p>
        <p>{detalhe.retornoGarantia.decisao ? (detalhe.retornoGarantia.decisao.resultado === "COBERTA" ? "Cobertura reconhecida" : "Cobertura negada") : "Cobertura em análise"}</p>
      </>}
      {detalhe.retornosGarantia?.map(retorno => <p className="break-all" key={retorno.id}>OS de retorno: {retorno.id}</p>)}
    </Secao> : null}
    {disponivel && detalhe?.eventosFinanceiros?.length && documento === "evolucao" ? <Secao titulo="Autorizações e histórico financeiro">
      <ul className="space-y-3">{detalhe.eventosFinanceiros.map(evento => <li key={evento.id} className="documento-bloco break-words rounded-control border border-line p-3 text-sm">
        <p className="font-semibold">{eventoFinanceiroTexto[evento.tipo]} · {dataOu(evento.ocorridoEm)}</p>
        {evento.valor !== null && <p>Valor: {moedaOu(evento.valor)}</p>}
        {evento.dados.clienteIdentificacao && <p>Cliente: {evento.dados.clienteIdentificacao}</p>}
        {evento.dados.textoApresentado && <p className="whitespace-pre-wrap">Texto apresentado: {evento.dados.textoApresentado}</p>}
        {evento.dados.motivo && <p className="whitespace-pre-wrap">Justificativa: {evento.dados.motivo}</p>}
        <p>Responsável: {evento.atorUsuarioId}</p>
        {evento.pagamentoId && <p>Recebimento original: {evento.pagamentoId}</p>}
        {evento.movimentoId && <p>Movimento: {evento.movimentoId}</p>}
      </li>)}</ul>
    </Secao> : null}
    {logoError && <p role="alert" className="text-sm text-danger print:hidden">Não foi possível carregar o logotipo. A impressão está indisponível.</p>}
    {detailError ? <ErrorState title="Documento indisponível" description={detailError} onRetry={recarregar} /> : !detalhe ? <LoadingState message="Carregando documento" /> : documento === "recebimento" ? <Recebimento detalhe={detalhe} /> : documento === "garantia" ? <Garantia detalhe={detalhe} pecas={pecas} pecasError={pecasError} pecasLoading={pecasLoading} onRetry={recarregar} /> : <Evolucao detalhe={detalhe} pecas={pecas} pecasError={pecasError} pecasLoading={pecasLoading} pagamentos={pagamentos} pagamentosError={pagamentosError} pagamentosLoading={pagamentosLoading} onRetry={recarregar} />}
  </div>;

  if (modo === "modal") return <>
    <DialogBody className="min-h-0 min-w-0 flex-1 bg-subtle p-3 sm:p-6">
      <div className="documento-modal-paper mx-auto max-w-4xl overflow-hidden rounded-control border border-line bg-white shadow-sm">{conteudo}</div>
    </DialogBody>
    <div className="documento-modal-ui flex shrink-0 flex-col-reverse gap-2 border-t border-line px-4 py-3 sm:flex-row sm:justify-end">
      <Button variant="secondary" onClick={onClose}>Fechar</Button>
      <Button onClick={() => window.print()} disabled={!podeImprimir}>Imprimir</Button>
    </div>
  </>;

  return <main className="mx-auto max-w-4xl space-y-6 p-4 md:p-8 print:max-w-none print:p-0">
    <div className="documento-controles flex flex-wrap items-center justify-between gap-3 print:hidden">
      <Link prefetch={false} href={backHref} className="inline-flex min-h-10 items-center rounded-control border border-line bg-surface px-4 py-2 text-sm font-semibold text-ink hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-strong">Voltar para a OS</Link>
      <Button onClick={() => window.print()} disabled={!podeImprimir}>Imprimir</Button>
    </div>
    {conteudo}
  </main>;
}
