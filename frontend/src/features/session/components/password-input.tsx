"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { Input, type InputProps } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type PasswordInputProps = Omit<InputProps, "type">;

export function PasswordInput({
  className,
  disabled,
  ...props
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative">
      <Icon aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" name="lock" />
      <Input
        {...props}
        className={cn("pl-11 pr-12", className)}
        disabled={disabled}
        type={visible ? "text" : "password"}
      />
      <Button
        aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
        aria-pressed={visible}
        className="absolute right-1 top-1/2 h-8 min-h-8 w-8 -translate-y-1/2 text-muted hover:text-ink"
        disabled={disabled}
        onClick={() => setVisible((current) => !current)}
        size="icon"
        type="button"
        variant="ghost"
      >
        <Icon className="h-4 w-4" name={visible ? "eye-off" : "eye"} />
      </Button>
    </div>
  );
}
