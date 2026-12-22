"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import {
  forwardRef,
  useEffect,
  useRef,
  type ComponentPropsWithoutRef,
  type ComponentRef,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import { useBrandStyle } from "./brand-style-scope";
import { cn } from "@/lib/utils";
import { ToastDialogHost } from "./toast";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export const DialogOverlay = forwardRef<
  ComponentRef<typeof DialogPrimitive.Overlay>,
  ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(function DialogOverlay({ className, ...props }, ref) {
  return (
    <DialogPrimitive.Overlay
      ref={ref}
      className={cn("fixed inset-0 z-50 bg-overlay", className)}
      {...props}
    />
  );
});

DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

function DialogViewport({ children }: { children: ReactNode }) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const revealFrame = useRef<number | null>(null);

  function revealFocusedField() {
    if (revealFrame.current !== null) cancelAnimationFrame(revealFrame.current);
    revealFrame.current = requestAnimationFrame(() => {
      revealFrame.current = null;
      const viewport = viewportRef.current;
      const field = document.activeElement;
      if (!viewport || !(field instanceof HTMLElement) || !viewport.contains(field)) return;
      if (!field.matches("input, textarea, select, [contenteditable='true']")) return;
      // Scroll only the dialog's own containers, never the page behind it.
      let container = field.parentElement;
      while (container && viewport.contains(container)) {
        if (/(auto|scroll)/.test(getComputedStyle(container).overflowY)) {
          const bounds = container.getBoundingClientRect();
          const focused = field.getBoundingClientRect();
          const padding = 12;
          if (focused.bottom > bounds.bottom - padding) container.scrollTop += focused.bottom - bounds.bottom + padding;
          else if (focused.top < bounds.top + padding) container.scrollTop -= bounds.top + padding - focused.top;
        }
        if (container === viewport) break;
        container = container.parentElement;
      }
    });
  }

  useEffect(() => {
    const viewport = viewportRef.current;
    const dialog = viewport?.parentElement;
    if (!viewport || !dialog) return;
    const visualViewport = window.visualViewport;
    function resize() {
      if (!viewport || !dialog) return;
      // Let pinch zoom work normally; compensate only for the keyboard/panning.
      const unscaled = visualViewport && visualViewport.scale === 1;
      const height = unscaled ? visualViewport.height : window.innerHeight;
      const top = unscaled ? visualViewport.offsetTop : 0;
      dialog.style.setProperty("--dialog-viewport-height", `${height}px`);
      dialog.style.setProperty("--dialog-viewport-top", `${top}px`);
      dialog.style.setProperty("--dialog-viewport-bottom", `${Math.max(0, window.innerHeight - top - height)}px`);
      // At very short heights, scroll the whole composition so no field is squeezed out.
      viewport.toggleAttribute("data-compact", height < 480);
      revealFocusedField();
    }
    resize();
    window.addEventListener("resize", resize);
    visualViewport?.addEventListener("resize", resize);
    visualViewport?.addEventListener("scroll", resize);
    return () => {
      window.removeEventListener("resize", resize);
      visualViewport?.removeEventListener("resize", resize);
      visualViewport?.removeEventListener("scroll", resize);
      if (revealFrame.current !== null) cancelAnimationFrame(revealFrame.current);
    };
  }, []);

  return <div ref={viewportRef} data-dialog-viewport onFocusCapture={revealFocusedField}
    className="dialog-viewport flex min-h-0 flex-col overflow-y-auto overscroll-contain rounded-[inherit]">
    {children}
  </div>;
}

export const DialogContent = forwardRef<
  ComponentRef<typeof DialogPrimitive.Content>,
  ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & { closeDisabled?: boolean }
>(function DialogContent(
  { children, className, onOpenAutoFocus, onCloseAutoFocus, closeDisabled = false, style, ...props },
  ref,
) {
  const returnFocus = useRef<HTMLElement | null>(null);
  const brandStyle = useBrandStyle(style);

  return (
    <DialogPrimitive.Portal>
      <DialogOverlay />
      <DialogPrimitive.Content
        ref={ref}
        style={brandStyle}
        className={cn(
          "fixed inset-x-0 top-[var(--dialog-viewport-top,0px)] bottom-[var(--dialog-viewport-bottom,0px)] z-50 m-auto flex h-fit max-h-[calc(var(--dialog-viewport-height,100dvh)-2rem)] w-[calc(100%-2rem)] min-w-0 max-w-lg flex-col overflow-hidden rounded-card border border-line bg-surface text-ink shadow-card focus:outline-none sm:max-h-[calc(var(--dialog-viewport-height,100dvh)-3rem)]",
          className,
        )}
        onOpenAutoFocus={(event) => {
          if (document.activeElement instanceof HTMLElement) {
            returnFocus.current = document.activeElement;
          }
          onOpenAutoFocus?.(event);
        }}
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event);
          if (!event.defaultPrevented && returnFocus.current?.isConnected) {
            event.preventDefault();
            returnFocus.current.focus();
          }
        }}
        {...props}
      >
        <DialogViewport>{children}</DialogViewport>
        <ToastDialogHost />
        <DialogPrimitive.Close
          disabled={closeDisabled}
          className="absolute right-4 top-4 inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-control text-muted transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-strong focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-60"
        >
          <X aria-hidden="true" className="h-4 w-4" />
          <span className="sr-only">Fechar</span>
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
});

DialogContent.displayName = DialogPrimitive.Content.displayName;

export const DialogHeader = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement>
>(function DialogHeader({ className, ...props }, ref) {
  return (
    <div
      ref={ref}
      className={cn(
        "flex shrink-0 flex-col gap-1.5 break-words border-b border-line px-6 py-5 pr-14 text-left",
        className,
      )}
      {...props}
    />
  );
});

DialogHeader.displayName = "DialogHeader";

export const DialogTitle = forwardRef<
  ComponentRef<typeof DialogPrimitive.Title>,
  ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(function DialogTitle({ className, ...props }, ref) {
  return (
    <DialogPrimitive.Title
      ref={ref}
      className={cn(
        "text-lg font-semibold leading-tight tracking-tight text-ink",
        className,
      )}
      {...props}
    />
  );
});

DialogTitle.displayName = DialogPrimitive.Title.displayName;

export const DialogDescription = forwardRef<
  ComponentRef<typeof DialogPrimitive.Description>,
  ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(function DialogDescription({ className, ...props }, ref) {
  return (
    <DialogPrimitive.Description
      ref={ref}
      className={cn("text-sm leading-6 text-muted", className)}
      {...props}
    />
  );
});

DialogDescription.displayName = DialogPrimitive.Description.displayName;

export const DialogBody = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement>
>(function DialogBody({ className, ...props }, ref) {
  return (
    <div ref={ref} data-dialog-body className={cn("min-h-0 min-w-0 overflow-y-auto overscroll-contain px-6 py-5", className)} {...props} />
  );
});

DialogBody.displayName = "DialogBody";

export const DialogFooter = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement>
>(function DialogFooter({ className, ...props }, ref) {
  return (
    <div
      ref={ref}
      className={cn(
        "flex shrink-0 flex-col-reverse gap-2 border-t border-line px-6 py-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end",
        className,
      )}
      {...props}
    />
  );
});

DialogFooter.displayName = "DialogFooter";
