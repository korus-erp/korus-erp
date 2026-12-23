"use client";

import { useEffect, useRef, useState } from "react";
import { korusBrand, type BrandConfig } from "@/config/brand";
import { useMarcaEmpresa } from "../components/marca-empresa";
import { consultarMarcaDoDocumento } from "../services/publicacao-cliente";

export function useMarcaDocumento(modal: boolean, disponivel = true) {
  const { empresaId, marca: inicial } = useMarcaEmpresa();
  const [atual, setAtual] = useState<{ empresaId: string; marca: BrandConfig }>();
  const [marcaComFalha, setMarcaComFalha] = useState<BrandConfig>();
  const [logoPronto, setLogoPronto] = useState<string>();
  const [impressao, setImpressao] = useState<{ empresaId: string; temaAtualizado: boolean }>();
  const consultaImpressao = useRef<AbortController | null>(null);
  const marcaAtual = atual?.empresaId === empresaId ? atual?.marca : undefined;
  const consultando = modal && Boolean(empresaId) && !marcaAtual;
  const candidata = marcaAtual ?? (consultando ? korusBrand : inicial);
  const marca = candidata === marcaComFalha ? korusBrand : candidata;
  const logo = marca.logoWideUrl ?? marca.name;
  const preparando = impressao?.empresaId === empresaId;
  const podeImprimir = disponivel && !consultando && logoPronto === logo && !preparando;

  if (logoPronto !== undefined && logoPronto !== logo) setLogoPronto(undefined);

  useEffect(() => {
    if (!modal || !empresaId) return;
    const controller = new AbortController();
    void consultarMarcaDoDocumento(empresaId, controller.signal).then((marca) => {
      if (!controller.signal.aborted) setAtual({ empresaId, marca });
    });
    return () => controller.abort();
  }, [modal, empresaId]);

  useEffect(() => () => {
    consultaImpressao.current?.abort();
    consultaImpressao.current = null;
  }, [empresaId]);

  useEffect(() => {
    if (!preparando || !impressao?.temaAtualizado || logoPronto !== logo) return;
    const quadro = requestAnimationFrame(() => {
      consultaImpressao.current = null;
      setImpressao(undefined);
      if (disponivel) window.print();
    });
    return () => cancelAnimationFrame(quadro);
  }, [disponivel, impressao, logo, logoPronto, preparando]);

  function imprimir() {
    if (!podeImprimir || consultaImpressao.current) return;
    if (!empresaId) {
      window.print();
      return;
    }
    const controller = new AbortController();
    consultaImpressao.current = controller;
    setImpressao({ empresaId, temaAtualizado: false });
    void consultarMarcaDoDocumento(empresaId, controller.signal).then((marca) => {
      if (controller.signal.aborted) return;
      setAtual({ empresaId, marca });
      setImpressao({ empresaId, temaAtualizado: true });
    });
  }

  return {
    marca, logo, podeImprimir, preparando, imprimir,
    onLogoReady: () => setLogoPronto(logo),
    onLogoFailure: () => setMarcaComFalha(candidata),
  };
}
