"use client";

import { LoaderCircle, MoreHorizontal } from "lucide-react";
import Link from "next/link";
import { useRef, type MouseEventHandler, type Ref } from "react";
import { Button, buttonClassName } from "./button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./dropdown-menu";

type ActionLabel = { label: string; ariaLabel?: string };
type RecordLink = ActionLabel & {
  href: string;
  id?: string;
  usePlainAnchor?: boolean;
  target?: "_blank";
  onClick?: MouseEventHandler<HTMLAnchorElement>;
};
type RecordCommand = ActionLabel & {
  onAction: (origin: HTMLButtonElement) => void;
  disabled?: boolean;
  loading?: boolean;
  destructive?: boolean;
  expanded?: boolean;
  controls?: string;
};
type RecordAction = RecordLink | RecordCommand;

const primaryActionClass = "min-h-11 max-w-full whitespace-normal [overflow-wrap:anywhere]";

function actionLink(action: RecordLink, className?: string) {
  const Navigation = action.usePlainAnchor ? "a" : Link;
  return <Navigation id={action.id} href={action.href} onClick={action.onClick} aria-label={action.ariaLabel}
    target={action.target} rel={action.target ? "noreferrer" : undefined} className={className}>
    {action.label}
  </Navigation>;
}

export function RecordActions({ record, actions, menuDisabled, primaryButtonRef }: {
  record: string;
  actions: readonly (RecordAction | false | null | undefined)[];
  menuDisabled?: boolean;
  primaryButtonRef?: Ref<HTMLButtonElement>;
}) {
  const group = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const selectedCommand = useRef<RecordCommand["onAction"] | null>(null);
  const [primary, ...secondary] = actions.filter(action => !!action);
  if (!primary) return null;

  const menuBusy = secondary.some(action => "onAction" in action && action.loading);
  return (
    <div ref={group} className="record-actions flex w-full min-w-0 flex-wrap items-center gap-3 xl:justify-end">
      {"href" in primary ? (
        actionLink(primary, buttonClassName("secondary", "md", primaryActionClass))
      ) : (
        <Button ref={primaryButtonRef} variant="secondary" className={primaryActionClass}
          aria-label={primary.ariaLabel} aria-expanded={primary.expanded} aria-controls={primary.controls}
          disabled={primary.disabled} loading={primary.loading}
          onClick={event => primary.onAction(event.currentTarget)}>
          {primary.label}
        </Button>
      )}
      {secondary.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button ref={trigger} variant="ghost" size="icon" className="h-11 w-11"
              aria-label={`Mais ações para ${record}`} aria-busy={menuBusy || undefined} disabled={menuDisabled}>
              {menuBusy ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin" /> : <MoreHorizontal aria-hidden="true" className="size-4" />}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onCloseAutoFocus={event => {
            const command = selectedCommand.current;
            selectedCommand.current = null;
            const origin = trigger.current;
            if (!origin) {
              // A remaining action can become direct while the menu is open.
              group.current?.querySelector<HTMLElement>("button, a")?.focus();
              return;
            }
            if (!command) return;

            // Give dialogs opened by a command a focus target that remains mounted.
            event.preventDefault();
            origin.focus();
            command(origin);
          }}>
            {secondary.map(action => "href" in action ? (
              <DropdownMenuItem key={action.label} asChild className="min-h-11" aria-label={action.ariaLabel}>
                {actionLink(action)}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem key={action.label} className={action.destructive ? "min-h-11 text-danger" : "min-h-11"}
                aria-label={action.ariaLabel} aria-busy={action.loading || undefined}
                aria-expanded={action.expanded} aria-controls={action.controls}
                disabled={action.disabled || action.loading} onSelect={() => { selectedCommand.current = action.onAction; }}>
                {action.loading && <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />}
                {action.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
