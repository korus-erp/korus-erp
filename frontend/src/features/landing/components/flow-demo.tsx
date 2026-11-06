"use client";

import { useRef, useState, type KeyboardEvent } from "react";

const flows = [
  {
    label: "Uma venda acontece.",
    kicker: "VENDAS",
    title: "Da escolha do produto até o fechamento do caixa.",
    description: "Produto, saldo, venda e caixa formam uma sequência clara para acompanhar a operação de cada filial.",
    nodes: ["Produto", "Reserva", "Venda", "Caixa"],
    selected: 2,
  },
  {
    label: "Um reparo começa.",
    kicker: "ORDENS DE SERVIÇO",
    title: "Do aparelho recebido à entrega com garantia.",
    description: "Diagnóstico, orçamento, autorização e peças utilizadas dão contexto a cada etapa do atendimento.",
    nodes: ["Entrada", "Orçamento", "Autorização", "Reparo"],
    selected: 2,
  },
  {
    label: "Sua operação expande.",
    kicker: "FILIAIS",
    title: "Cada unidade no seu contexto. Gestão em conjunto.",
    description: "Cada filial mantém seu contexto. A visão da empresa considera o acesso autorizado a cada unidade.",
    nodes: ["Empresa", "Filial", "Operação", "Visão geral"],
    selected: 3,
  },
] as const;

export function FlowDemo() {
  const [active, setActive] = useState(0);
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const flow = flows[active];

  function selectFlow(index: number) {
    setActive(index);
  }

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next = index;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") next = (index + 1) % flows.length;
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft") next = (index - 1 + flows.length) % flows.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = flows.length - 1;
    else return;
    event.preventDefault();
    selectFlow(next);
    tabs.current[next]?.focus();
  }

  return (
    <div className="workflow">
      <div className="flow-list" role="tablist" aria-label="Fluxos do Korus" aria-orientation="vertical">
        {flows.map((item, index) => (
          <button
            className={`flow-btn${index === active ? " active" : ""}`}
            type="button"
            key={item.kicker}
            id={`landing-flow-tab-${index}`}
            ref={(node) => { tabs.current[index] = node; }}
            role="tab"
            aria-controls="landing-flow-panel"
            aria-selected={index === active}
            tabIndex={index === active ? 0 : -1}
            onClick={() => selectFlow(index)}
            onKeyDown={(event) => onTabKeyDown(event, index)}
          >
            <span className="flow-num">0{index + 1}</span>
            <span className="flow-name">{item.label}</span>
          </button>
        ))}
      </div>
      <div className="flow-detail" id="landing-flow-panel" role="tabpanel" aria-labelledby={`landing-flow-tab-${active}`} aria-live="polite" tabIndex={0}>
        <div className="flow-progress" aria-hidden="true"><span style={{ transform: `translateX(${active * 100}%)` }} /></div>
        <span className="flow-kicker">{flow.kicker}</span>
        <h3>{flow.title}</h3>
        <p>{flow.description}</p>
        <div className="flow-route" aria-label={`Etapas: ${flow.nodes.join(", ")}`}>
          {flow.nodes.map((node, index) => (
            <span className="flow-segment" key={node}>
              {index > 0 && <span className="flow-arrow" aria-hidden="true">→</span>}
              <span className={`flow-node${index === flow.selected ? " active" : ""}`}>{node}</span>
            </span>
          ))}
        </div>
        <span className="flow-counter">0{active + 1} / 03</span>
      </div>
    </div>
  );
}
