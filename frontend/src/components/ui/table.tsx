"use client";

import {
  Children,
  Fragment,
  forwardRef,
  isValidElement,
  useId,
  type HTMLAttributes,
  type TableHTMLAttributes,
  type TdHTMLAttributes,
  type ThHTMLAttributes,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils";
import { useMediaQuery } from "./use-media-query";
import { RecordCardContent } from "./record-card";

type TableHeadProps = ThHTMLAttributes<HTMLTableCellElement> & {
  mobileRole?: "title" | "actions";
  mobileFullWidth?: boolean;
};

// The existing Table slots supply both presentations; data and actions are rendered once.
function tableParts(children: ReactNode): React.ReactElement<{ children?: ReactNode }>[] {
  return Children.toArray(children).flatMap(child => {
    if (!isValidElement<{ children?: ReactNode }>(child)) return [];
    return child.type === Fragment ? tableParts(child.props.children) : [child];
  });
}

export const Table = forwardRef<
  HTMLTableElement,
  TableHTMLAttributes<HTMLTableElement>
>(function Table({ className, children, ...props }, ref) {
  const cards = useMediaQuery("(max-width: 1279px)");
  const captionId = useId();
  if (cards) {
    const parts = tableParts(children);
    const caption = parts.find(part => part.type === TableCaption)?.props.children;
    const headers = parts.filter(part => part.type === TableHeader)
      .flatMap(part => tableParts(part.props.children))
      .flatMap(row => tableParts(row.props.children));
    const columns = headers as React.ReactElement<TableHeadProps>[];
    const titleColumn = Math.max(0, columns.findIndex(header => header.props.mobileRole === "title"));
    const rows = parts.filter(part => part.type === TableBody || part.type === TableFooter)
      .flatMap(part => tableParts(part.props.children));
    return <div id={props.id} data-record-cards className="min-w-0 w-full bg-surface text-sm text-ink" aria-busy={props["aria-busy"]}>
      <span id={captionId} className="sr-only">{caption ?? props["aria-label"] ?? "Registros"}</span>
      <ul aria-labelledby={captionId} aria-describedby={props["aria-describedby"]} className="divide-y divide-line">
        {rows.map((row, index) => {
          const cells = tableParts(row.props.children);
          const title = cells[titleColumn];
          const actions = cells.flatMap((cell, column) =>
            columns[column]?.props.mobileRole === "actions" && Children.toArray(cell.props.children).length
              ? [<Fragment key={cell.key ?? column}>{cell.props.children}</Fragment>]
              : []);
          return <li key={row.key ?? index} className="p-4">
            <RecordCardContent title={title?.props.children} titleLabel={columns[titleColumn]?.props.children}
              fields={cells.flatMap((cell, column) => column === titleColumn || columns[column]?.props.mobileRole === "actions" ? [] : [{
                label: columns[column]?.props.children ?? "Informação",
                value: cell.props.children,
                fullWidth: columns[column]?.props.mobileFullWidth,
              }])}
              actions={actions.length ? actions : undefined} />
          </li>;
        })}
      </ul>
    </div>;
  }
  return (
    <div className="w-full overflow-x-auto">
      <table
        ref={ref}
        className={cn("w-full min-w-max border-collapse text-sm", className)}
        {...props}
      >{children}</table>
    </div>
  );
});

Table.displayName = "Table";

export const TableHeader = forwardRef<
  HTMLTableSectionElement,
  HTMLAttributes<HTMLTableSectionElement>
>(function TableHeader({ className, ...props }, ref) {
  return (
    <thead
      ref={ref}
      className={cn("border-b border-line bg-subtle", className)}
      {...props}
    />
  );
});

TableHeader.displayName = "TableHeader";

export const TableBody = forwardRef<
  HTMLTableSectionElement,
  HTMLAttributes<HTMLTableSectionElement>
>(function TableBody({ className, ...props }, ref) {
  return (
    <tbody
      ref={ref}
      className={cn("divide-y divide-line", className)}
      {...props}
    />
  );
});

TableBody.displayName = "TableBody";

export const TableFooter = forwardRef<
  HTMLTableSectionElement,
  HTMLAttributes<HTMLTableSectionElement>
>(function TableFooter({ className, ...props }, ref) {
  return (
    <tfoot
      ref={ref}
      className={cn("border-t border-line bg-subtle font-semibold", className)}
      {...props}
    />
  );
});

TableFooter.displayName = "TableFooter";

export const TableRow = forwardRef<
  HTMLTableRowElement,
  HTMLAttributes<HTMLTableRowElement>
>(function TableRow({ className, ...props }, ref) {
  return (
    <tr
      ref={ref}
      className={cn("transition-colors hover:bg-subtle", className)}
      {...props}
    />
  );
});

TableRow.displayName = "TableRow";

export const TableHead = forwardRef<
  HTMLTableCellElement,
  TableHeadProps
>(function TableHead({ className, scope = "col", ...props }, ref) {
  const actions = props.mobileRole === "actions";
  delete props.mobileRole;
  delete props.mobileFullWidth;
  return (
    <th
      ref={ref}
      className={cn(
        "h-10 px-4 text-left align-middle text-xs font-semibold text-muted",
        actions && "text-right",
        className,
      )}
      scope={scope}
      {...props}
    />
  );
});

TableHead.displayName = "TableHead";

export const TableCell = forwardRef<
  HTMLTableCellElement,
  TdHTMLAttributes<HTMLTableCellElement>
>(function TableCell({ className, ...props }, ref) {
  return (
    <td
      ref={ref}
      className={cn("px-4 py-3 align-middle text-ink", className)}
      {...props}
    />
  );
});

TableCell.displayName = "TableCell";

export const TableCaption = forwardRef<
  HTMLTableCaptionElement,
  HTMLAttributes<HTMLTableCaptionElement>
>(function TableCaption({ className, ...props }, ref) {
  return (
    <caption
      ref={ref}
      className={cn("mt-3 text-left text-sm text-muted", className)}
      {...props}
    />
  );
});

TableCaption.displayName = "TableCaption";
