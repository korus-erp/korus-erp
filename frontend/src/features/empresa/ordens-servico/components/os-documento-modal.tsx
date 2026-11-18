"use client";

import { FileText } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { documentoTexto, type DocumentoTipo } from "../model/documentos";
import { OsDocumentoScreen } from "./os-documento-screen";

export function OsDocumentoModal({ osId, documento, onClose, filialIdSessao, empresaNomeFantasia, filiaisAtivas }: {
  osId: string;
  documento: DocumentoTipo | null;
  onClose: () => void;
  filialIdSessao: string | null;
  empresaNomeFantasia: string | null;
  filiaisAtivas: readonly { id: string; nome: string }[];
}) {
  return <Dialog open={documento !== null} onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="documento-modal-dialog w-[calc(100%-1rem)] max-w-5xl sm:max-h-[calc(var(--dialog-viewport-height,100dvh)-2rem)]">
      <DialogHeader className="documento-modal-ui px-4 py-3 sm:px-6 sm:py-4">
        <DialogTitle className="flex items-center gap-2"><FileText aria-hidden="true" className="h-5 w-5 shrink-0" />{documento ? documentoTexto[documento] : "Comprovante"}</DialogTitle>
        <DialogDescription className="break-all">Ordem de serviço {osId} · Documento não fiscal</DialogDescription>
      </DialogHeader>
      {documento && <OsDocumentoScreen key={documento} osId={osId} documento={documento} filialIdSessao={filialIdSessao} empresaNomeFantasia={empresaNomeFantasia} filiaisAtivas={filiaisAtivas} modo="modal" onClose={onClose} />}
    </DialogContent>
  </Dialog>;
}
