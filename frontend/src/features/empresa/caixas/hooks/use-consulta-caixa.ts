import { useEffect, useState } from "react";
import { ErroCaixa } from "../services/caixas-http";

type Resultado<T> = { chave: string; dados: T; erro?: never } | { chave: string; dados?: never; erro: { status?: number } };

export function useConsultaCaixa<T>(
  url: string | null,
  revisao: number,
  consultar: (url: string, signal: AbortSignal) => Promise<T>,
) {
  const [resultado, setResultado] = useState<Resultado<T>>();
  const chave = url ? `${url}#${revisao}` : null;

  useEffect(() => {
    if (!url || !chave) return;
    const controller = new AbortController();
    consultar(url, controller.signal).then(
      dados => { if (!controller.signal.aborted) setResultado({ chave, dados }); },
      (erro: unknown) => {
        if (!controller.signal.aborted) setResultado({ chave, erro: erro instanceof ErroCaixa ? { status: erro.status } : {} });
      },
    );
    return () => controller.abort();
  }, [url, chave, consultar]);

  return resultado?.chave === chave ? resultado : undefined;
}
