import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  forwardRef,
  type ComponentPropsWithoutRef,
  type HTMLAttributes,
} from "react";
import { cn } from "@/lib/utils";
import { Button, type ButtonProps } from "./button";

export const Pagination = forwardRef<
  HTMLElement,
  ComponentPropsWithoutRef<"nav">
>(function Pagination({ className, ...props }, ref) {
  return (
    <nav
      ref={ref}
      aria-label="Paginação"
      className={cn("flex w-full justify-center", className)}
      {...props}
    />
  );
});

Pagination.displayName = "Pagination";

export const PaginationContent = forwardRef<
  HTMLUListElement,
  ComponentPropsWithoutRef<"ul">
>(function PaginationContent({ className, ...props }, ref) {
  return (
    <ul
      ref={ref}
      className={cn("flex flex-wrap items-center gap-1", className)}
      {...props}
    />
  );
});

PaginationContent.displayName = "PaginationContent";

export const PaginationItem = forwardRef<
  HTMLLIElement,
  HTMLAttributes<HTMLLIElement>
>(function PaginationItem({ className, ...props }, ref) {
  return <li ref={ref} className={cn("flex", className)} {...props} />;
});

PaginationItem.displayName = "PaginationItem";

export interface PaginationPageProps
  extends Omit<ButtonProps, "size" | "variant"> {
  isActive?: boolean;
  page: number;
}

export const PaginationPage = forwardRef<
  HTMLButtonElement,
  PaginationPageProps
>(function PaginationPage(
  {
    "aria-label": ariaLabel,
    children,
    className,
    isActive = false,
    page,
    ...props
  },
  ref,
) {
  return (
    <Button
      ref={ref}
      aria-current={isActive ? "page" : undefined}
      aria-label={ariaLabel ?? `Ir para a página ${page}`}
      className={cn("min-h-9 h-9 w-9", className)}
      size="icon"
      variant={isActive ? "primary" : "ghost"}
      {...props}
    >
      {children ?? page}
    </Button>
  );
});

PaginationPage.displayName = "PaginationPage";

export const PaginationPrevious = forwardRef<HTMLButtonElement, ButtonProps>(
  function PaginationPrevious(
    { "aria-label": ariaLabel, children, className, ...props },
    ref,
  ) {
    return (
      <Button
        ref={ref}
        aria-label={ariaLabel ?? "Ir para a página anterior"}
        className={className}
        size="sm"
        variant="secondary"
        {...props}
      >
        <ChevronLeft aria-hidden="true" className="h-4 w-4" />
        {children ?? "Anterior"}
      </Button>
    );
  },
);

PaginationPrevious.displayName = "PaginationPrevious";

export const PaginationNext = forwardRef<HTMLButtonElement, ButtonProps>(
  function PaginationNext(
    { "aria-label": ariaLabel, children, className, ...props },
    ref,
  ) {
    return (
      <Button
        ref={ref}
        aria-label={ariaLabel ?? "Ir para a próxima página"}
        className={className}
        size="sm"
        variant="secondary"
        {...props}
      >
        {children ?? "Próxima"}
        <ChevronRight aria-hidden="true" className="h-4 w-4" />
      </Button>
    );
  },
);

PaginationNext.displayName = "PaginationNext";
