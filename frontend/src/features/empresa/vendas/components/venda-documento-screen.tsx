"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogClose, DialogFooter, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import styles from "./venda-comprovante.module.css";
import { ErrorState, LoadingState } from "@/components/ui/states";
import type { DetalheVenda } from "../model/historico";
import { solicitarPdv } from "../services/pdv-http";
import { VendaComprovante } from "./venda-comprovante";

type DocumentoProps = { clientesHabilitados: boolean; vendaId: string; filialId: string; empresaNome: string; filialNome: string; operacaoId?: string };

export function VendaDocumentoDialog({ onClose, ...props }: DocumentoProps & { onClose: () => void }) {
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className={styles.printDialog}>
      <DialogHeader>
        <DialogTitle>{props.operacaoId ? "Comprovante da operação" : "Comprovante da venda"}</DialogTitle>
        <DialogDescription>Documento não fiscal para impressão térmica em 80 mm.</DialogDescription>
      </DialogHeader>
      <VendaDocumentoScreen {...props} modal />
    </DialogContent>
  </Dialog>;
}

export function VendaDocumentoScreen({ vendaId, filialId, empresaNome, filialNome, operacaoId, clientesHabilitados, modal = false }: DocumentoProps & { modal?: boolean }) {
  const [venda, setVenda] = useState<DetalheVenda | null>(null);
  const [erro, setErro] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    solicitarPdv<DetalheVenda>(filialId, "/" + vendaId + "/comprovante", { signal: abort.signal }).then(v => {
      if (!v.concluidaEm || !v.pagamentos || !v.rateios) throw new Error("Venda sem conclusão");
      if (!abort.signal.aborted) setVenda(v);
    }).catch(() => { if (!abort.signal.aborted) setErro(true); });
    return () => abort.abort();
  }, [filialId, vendaId, tentativa]);
  const operacao = venda?.posVenda?.find(op => op.id === operacaoId);
  const falhou = erro || (venda && operacaoId && !operacao);
  if (venda && !falhou) return <VendaComprovante clientesHabilitados={clientesHabilitados} venda={venda} empresaNome={empresaNome} filialNome={filialNome} operacao={operacao} modal={modal} />;
  const estado = falhou ? <ErrorState onRetry={() => { setErro(false); setVenda(null); setTentativa(t => t + 1); }} title="Comprovante indisponível" description="Confira a filial, seu acesso e se a venda foi concluída." /> : <LoadingState message="Consultando comprovante…" />;
  return modal ? <>
    <DialogBody>{estado}</DialogBody>
    <DialogFooter><DialogClose asChild><Button variant="secondary">Voltar</Button></DialogClose></DialogFooter>
  </> : estado;
}
