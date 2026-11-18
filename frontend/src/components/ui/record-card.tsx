"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useMediaQuery } from "./use-media-query";

type RecordField = { label: ReactNode; value: ReactNode; fullWidth?: boolean };
type RecordCardContentProps = {
  title: ReactNode;
  titleLabel?: ReactNode;
  fields: readonly RecordField[];
  actions?: ReactNode;
  actionsLabel?: ReactNode;
};

/** Conteúdo da ficha organizada; a listagem fornece li, borda externa e divisórias. */
export function RecordCardContent({ title, titleLabel = "Registro", fields, actions, actionsLabel = "Ações" }: RecordCardContentProps) {
  return <dl className="grid min-w-0 grid-cols-2 gap-4 text-sm text-ink">
    <div data-record-field="title" className="col-span-2 min-w-0">
      <dt className="sr-only">{titleLabel}</dt>
      <dd className="record-card-value min-w-0 text-base font-semibold [overflow-wrap:anywhere]">
        <div role="heading" aria-level={3}>{title}</div>
      </dd>
    </div>
    {fields.map((field, index) => <div key={index} data-record-field="value" className={cn("min-w-0", field.fullWidth && "col-span-2")}>
      <dt className="mb-1 text-xs text-muted">{field.label}</dt>
      <dd className="record-card-value min-w-0 [overflow-wrap:anywhere]">{field.value}</dd>
    </div>)}
    {actions && <div data-record-field="actions" className="col-span-2 min-w-0">
      <dt className="sr-only">{actionsLabel}</dt>
      <dd className="record-card-value record-card-actions min-w-0">{actions}</dd>
    </div>}
  </dl>;
}

/** Adapta listas que já têm apresentação desktop própria, sem duplicar controles. */
export function ResponsiveRecordContent({ desktop, ...props }: RecordCardContentProps & { desktop: ReactNode }) {
  const mobile = useMediaQuery("(max-width: 1279px)");
  return mobile ? <div className="py-4"><RecordCardContent {...props} /></div> : desktop;
}
