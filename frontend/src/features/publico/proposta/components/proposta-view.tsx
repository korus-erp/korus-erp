import { BrandLogo } from "@/components/ui/brand-logo";
import { CircleCheck, CircleMinus, ClipboardList, FileText, LoaderCircle, ShieldCheck, Wrench } from "lucide-react";
import type { BrandConfig } from "@/config/brand";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatarMoedaBRL, type PropostaPublica, type ResultadoDecisao, type TipoDecisao } from "../model/proposta";

export function PropostaHeader({ marca, onBrandFailure }: { marca: BrandConfig; onBrandFailure: () => void }) {
  return <header data-brand-header className="border-b border-line bg-surface">
    <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-4 px-4 py-4 sm:px-6 sm:py-5">
      <div className="min-w-0">
        <BrandLogo key={marca.logoWideUrl ?? marca.name} brand={marca} onBrandFailure={onBrandFailure} className="max-h-14 w-36 shrink-0 rounded-control bg-surface object-contain sm:w-44" />
        {marca.colors.primaryForeground && <p className="break-words font-semibold">{marca.name}</p>}
      </div>
      <p className="text-right text-sm font-medium">Orçamento de serviço</p>
    </div>
  </header>;
}

function valorCalculado(valorUnitario: string, quantidade: number): string {
  const [reais, fracao = ""] = valorUnitario.split(".");
  const centavos = (BigInt(reais) * BigInt(100) + BigInt(fracao.padEnd(2, "0"))) * BigInt(quantidade);
  const inteiro = (centavos / BigInt(100)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `R$ ${inteiro},${(centavos % BigInt(100)).toString().padStart(2, "0")}`;
}

function Servicos({ proposta }: { proposta: PropostaPublica }) {
  if (proposta.itens.length === 0) return <p className="text-sm leading-6 text-muted">Esta proposta não discrimina serviços por item.</p>;
  return <div>
    <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1fr)_4.5rem_7.5rem_7.5rem] gap-3 border-b border-line pb-2 text-xs font-semibold uppercase tracking-wide text-muted sm:grid">
      <span>Serviço</span><span>Qtd.</span><span>Valor unitário</span><span className="text-right">Valor do item</span>
    </div>
    <ul className="divide-y divide-line">
      {proposta.itens.map((item, index) => <li key={index} className="grid min-w-0 gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_4.5rem_7.5rem_7.5rem] sm:items-center">
        <p className="min-w-0 break-words font-medium text-ink">{item.descricao}</p>
        <div><span className="block text-sm text-muted sm:sr-only">Quantidade</span><span className="tabular-nums">{item.quantidade}</span></div>
        <div><span className="block text-sm text-muted sm:sr-only">Valor unitário</span><span className="whitespace-nowrap tabular-nums">{formatarMoedaBRL(item.valorUnitario)}</span></div>
        <div className="sm:text-right"><span className="block text-sm text-muted sm:sr-only">Valor do item</span><span className="whitespace-nowrap font-semibold tabular-nums">{valorCalculado(item.valorUnitario, item.quantidade)}</span></div>
      </li>)}
    </ul>
  </div>;
}

function Total({ valor, rotulo }: { valor: string; rotulo: string }) {
  return <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 rounded-card bg-success-soft px-4 py-5 sm:px-6">
    <p className="text-sm font-semibold text-success">{rotulo}</p>
    <p className="text-2xl font-bold tracking-tight text-ink tabular-nums sm:text-4xl">{formatarMoedaBRL(valor)}</p>
  </div>;
}

function Condicoes({ proposta }: { proposta: PropostaPublica }) {
  if (!proposta.condicoes && !proposta.condicoesGarantia && proposta.terceirizacoes.length === 0) return null;
  return <section className="space-y-5 border-t border-line pt-7" aria-labelledby="condicoes-titulo">
    <h2 id="condicoes-titulo" className="text-xl font-semibold">Condições da proposta</h2>
    {proposta.condicoes && <div className="flex gap-3"><FileText aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-success" /><div><h3 className="font-semibold">Condições do serviço</h3><p className="mt-1 whitespace-pre-wrap break-words leading-6 text-muted">{proposta.condicoes}</p></div></div>}
    {proposta.condicoesGarantia && <div className="flex gap-3"><ShieldCheck aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-success" /><div><h3 className="font-semibold">Condições de garantia</h3><p className="mt-1 whitespace-pre-wrap break-words leading-6 text-muted">{proposta.condicoesGarantia}</p></div></div>}
    {proposta.terceirizacoes.length > 0 && <div className="flex gap-3"><Wrench aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-success" /><div className="min-w-0"><h3 className="font-semibold">Serviços terceirizados</h3><ul className="mt-2 space-y-3">{proposta.terceirizacoes.map(item => <li key={item.id} className="break-words text-muted"><span className="whitespace-pre-wrap">{item.escopo}</span>{item.prestadorAcordado && <span className="block text-sm">Prestador acordado: {item.prestadorAcordado}</span>}</li>)}</ul></div></div>}
  </section>;
}

export function PropostaConsulta({ proposta, busy, state, onChoose, onRetryDecision }: {
  proposta: PropostaPublica;
  busy: boolean;
  state: "pronta" | "incerto" | "conflito";
  onChoose: (tipo: TipoDecisao) => void;
  onRetryDecision: () => void;
}) {
  return <div className="space-y-6">
    <div className="space-y-3"><p className="text-sm font-semibold text-success">Proposta · versão {proposta.numeroVersao}</p><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Revise seu orçamento</h1><p className="max-w-2xl text-base leading-7 text-muted">Confira os serviços, valores e condições antes de tomar sua decisão.</p></div>
    <Card className="overflow-hidden" aria-busy={busy}>
      <div className="space-y-7 p-5 sm:p-8">
        <section aria-labelledby="diagnostico-titulo"><div className="flex items-center gap-3"><ClipboardList aria-hidden="true" className="h-5 w-5 text-success" /><h2 id="diagnostico-titulo" className="text-xl font-semibold">Diagnóstico</h2></div><p className="mt-3 whitespace-pre-wrap break-words leading-7 text-muted">{proposta.diagnostico}</p></section>
        <section className="space-y-4 border-t border-line pt-7" aria-labelledby="servicos-titulo"><div><h2 id="servicos-titulo" className="text-xl font-semibold">Serviços e valores</h2><p className="mt-1 text-sm text-muted">{proposta.tipo === "ORCAMENTO" ? "Itens apresentados para sua decisão." : "Preço acordado apresentado para sua decisão."}</p></div><Servicos proposta={proposta} /><Total valor={proposta.valorTotal} rotulo="Valor total do orçamento" />{proposta.taxaDiagnostico && <p>Taxa de diagnóstico autorizada de {formatarMoedaBRL(proposta.taxaDiagnostico)}, cobrável somente na recusa.</p>}</section>
        <Condicoes proposta={proposta} />
      </div>
      {state === "pronta" && <div className="space-y-4 border-t border-line bg-subtle px-5 py-6 sm:px-8"><div><h2 className="text-lg font-semibold">Sua decisão</h2><p className="mt-1 text-sm leading-6 text-muted">Escolha uma opção. Você poderá conferir os dados antes de confirmar.</p></div><div className="flex flex-col gap-3 sm:flex-row"><Button size="lg" className="w-full sm:w-auto sm:min-w-52" disabled={busy} onClick={() => onChoose("AUTORIZADA")}>Autorizar orçamento</Button><Button size="lg" variant="secondary" className="w-full sm:w-auto sm:min-w-52" disabled={busy} onClick={() => onChoose("RECUSADA")}>Recusar orçamento</Button></div></div>}
      {state === "incerto" && <div role="alert" className="space-y-3 border-t border-line bg-warning-soft px-5 py-6 sm:px-8"><h2 className="text-lg font-semibold">Ainda não conseguimos confirmar sua decisão</h2><p className="leading-6">Ao verificar, repetiremos somente a escolha que você já fez. Você não precisa escolher novamente.</p><Button size="lg" loading={busy} className="w-full sm:w-auto" onClick={onRetryDecision}>Verificar minha decisão</Button></div>}
      {state === "conflito" && <div role="alert" className="space-y-2 border-t border-line bg-warning-soft px-5 py-6 sm:px-8"><h2 className="text-lg font-semibold">Esta decisão não pôde ser concluída</h2><p className="leading-6">A proposta não está mais disponível para esta decisão. Entre em contato com a loja para receber orientações.</p></div>}
    </Card>
  </div>;
}

export function PropostaResultado({ proposta, resultado }: { proposta: PropostaPublica; resultado: ResultadoDecisao }) {
  const aprovada = resultado.situacao === "AUTORIZADA";
  return <Card className="overflow-hidden">
    <div role="status" className={`space-y-4 border-b px-5 py-8 sm:px-8 sm:py-10 ${aprovada ? "border-success bg-success-soft" : "border-line bg-subtle"}`}>
      <div className={`flex h-12 w-12 items-center justify-center rounded-full ${aprovada ? "bg-success text-white" : "bg-surface text-ink"}`}>
        {aprovada ? <CircleCheck aria-hidden="true" className="h-7 w-7" /> : <CircleMinus aria-hidden="true" className="h-7 w-7" />}
      </div>
      <div className="space-y-2"><p className="text-sm font-semibold">Versão {resultado.numeroVersao} · Decisão registrada</p><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{aprovada ? "Orçamento aprovado!" : "Orçamento recusado"}</h1><p className="max-w-xl text-base leading-7">{aprovada ? "Sua autorização foi registrada com sucesso." : "Sua decisão de não autorizar este orçamento foi registrada."}</p></div>
    </div>
    <div className="space-y-7 p-5 sm:p-8">
      {aprovada && <section className="space-y-4" aria-labelledby="autorizados-titulo"><h2 id="autorizados-titulo" className="text-xl font-semibold">Serviços autorizados</h2><Servicos proposta={proposta} /><Total valor={proposta.valorTotal} rotulo="Valor total autorizado" /></section>}
      <section className={aprovada ? "border-t border-line pt-7" : ""} aria-labelledby="proximos-passos-titulo"><h2 id="proximos-passos-titulo" className="text-xl font-semibold">E agora?</h2><p className="mt-2 max-w-2xl leading-7 text-muted">{aprovada ? "Sua decisão foi registrada. Para acompanhar as próximas etapas do atendimento, entre em contato com a loja." : "Entre em contato com a loja para obter orientações sobre os próximos passos."}</p></section>
    </div>
  </Card>;
}

export function PropostaEstado({ tipo, onRetry }: { tipo: "carregando" | "indisponivel" | "erro"; onRetry?: () => void }) {
  return <Card role={tipo === "carregando" ? "status" : "alert"} className="p-6 sm:p-8">
    {tipo === "carregando" ? <div className="flex items-center gap-4"><LoaderCircle aria-hidden="true" className="h-6 w-6 shrink-0 animate-spin text-success motion-reduce:animate-none" /><div><h1 className="text-xl font-semibold">Carregando orçamento</h1><p className="mt-1 text-muted">Aguarde enquanto consultamos a proposta.</p></div></div> :
      tipo === "indisponivel" ? <div className="space-y-2"><h1 className="text-xl font-semibold">Este link não está disponível</h1><p className="leading-6 text-muted">Não é possível consultar ou decidir por este link. Entre em contato com a loja para solicitar orientações.</p></div> :
        <div className="space-y-4"><div><h1 className="text-xl font-semibold">Não foi possível carregar o orçamento</h1><p className="mt-2 leading-6 text-muted">Houve uma falha de comunicação. Tente novamente.</p></div><Button size="lg" variant="secondary" onClick={onRetry}>Tentar novamente</Button></div>}
  </Card>;
}
