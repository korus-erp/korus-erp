import { forwardRef, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement>;

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  function Textarea({ className, ...props }, ref) {
    return (
      <textarea
        ref={ref}
        className={cn(
          "min-h-24 min-w-0 w-full rounded-control border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-muted transition-[border-color,box-shadow] focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-strong focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:bg-subtle disabled:text-muted disabled:opacity-70 aria-invalid:border-danger aria-invalid:ring-2 aria-invalid:ring-danger",
          className,
          "resize-none",
        )}
        {...props}
      />
    );
  },
);

Textarea.displayName = "Textarea";
