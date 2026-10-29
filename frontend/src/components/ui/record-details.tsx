import { Button } from "./button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./dialog";

export function RecordDetails({
  title,
  rows,
  onClose,
  contentClassName,
}: {
  title: string;
  rows: [string, string][] | null;
  onClose: () => void;
  contentClassName?: string;
}) {
  return (
    <Dialog
      open={rows !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className={contentClassName ?? "max-w-2xl"}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Informações do registro, somente para leitura.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <dl className="divide-y divide-line">
            {rows?.map(([label, value]) => (
              <div
                key={label}
                className="grid gap-1 py-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4"
              >
                <dt className="text-sm text-muted">{label}</dt>
                <dd className="whitespace-pre-wrap break-words text-sm font-medium">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Fechar detalhes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
