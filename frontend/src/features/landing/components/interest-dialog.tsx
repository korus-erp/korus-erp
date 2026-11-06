"use client";

import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader,
  DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { KORUS_WHATSAPP_BASE } from "../contact";

export function InterestDialog() {
  const [invalidField, setInvalidField] = useState<"name" | "business" | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const name = String(fields.get("name") ?? "").trim();
    const business = String(fields.get("business") ?? "").trim();
    const note = String(fields.get("message") ?? "").trim();

    if (!name || !business) {
      const field = !name ? "name" : "business";
      setInvalidField(field);
      (form.elements.namedItem(field) as HTMLInputElement | null)?.focus();
      return;
    }

    setInvalidField(null);
    const message = [
      "Olá! Tenho interesse em conhecer o Korus.",
      "",
      `Nome: ${name}`,
      `Empresa: ${business}`,
      ...(note ? [`Mensagem: ${note}`] : []),
    ].join("\n");
    window.open(`${KORUS_WHATSAPP_BASE}?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
  }

  return (
    <Dialog onOpenChange={() => setInvalidField(null)}>
      <DialogTrigger asChild>
        <Button ref={trigger} className="landing-interest-trigger" variant="primary">Quero conhecer o Korus</Button>
      </DialogTrigger>
      <DialogContent
        className="landing-interest-dialog"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          trigger.current?.focus();
        }}
      >
        <DialogHeader>
          <span className="landing-dialog-eyebrow">KORUS / CONTATO COMERCIAL</span>
          <DialogTitle>Vamos conversar sobre sua operação?</DialogTitle>
          <DialogDescription>Conte um pouco sobre sua loja e conheça a proposta do Korus para uma gestão mais organizada.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <form onSubmit={onSubmit}>
            <div className="landing-dialog-field"><label htmlFor="landing-name">SEU NOME</label><input id="landing-name" name="name" type="text" autoComplete="name" maxLength={120} required aria-invalid={invalidField === "name"} aria-describedby={invalidField === "name" ? "landing-form-error" : undefined} onInput={() => setInvalidField(null)} /></div>
            <div className="landing-dialog-field"><label htmlFor="landing-business">NOME DA LOJA / EMPRESA</label><input id="landing-business" name="business" type="text" maxLength={160} required aria-invalid={invalidField === "business"} aria-describedby={invalidField === "business" ? "landing-form-error" : undefined} onInput={() => setInvalidField(null)} /></div>
            <div className="landing-dialog-field"><label htmlFor="landing-message">MENSAGEM <span>(OPCIONAL)</span></label><textarea id="landing-message" name="message" rows={3} maxLength={500} /></div>
            {invalidField && <p className="landing-dialog-message" id="landing-form-error" role="alert">Informe {invalidField === "name" ? "seu nome" : "o nome da loja ou empresa"} para continuar.</p>}
            <Button className="landing-dialog-submit" type="submit">Conversar pelo WhatsApp</Button>
            <p className="landing-dialog-note">O WhatsApp abrirá com a mensagem pronta para você revisar e enviar.</p>
          </form>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
