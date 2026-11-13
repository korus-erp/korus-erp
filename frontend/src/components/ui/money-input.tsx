"use client";

import { forwardRef, type InputHTMLAttributes } from "react";
import { Input } from "./input";
import { mascararEntradaMoedaBRL } from "@/lib/moeda";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & {
  value: string;
  onChange: (value: string) => void;
  maxInteiros?: number;
};

export const MoneyInput = forwardRef<HTMLInputElement, Props>(function MoneyInput(
  { value, onChange, maxInteiros = 9, ...props }, ref,
) {
  return <Input {...props} ref={ref} inputMode="decimal" value={value} onChange={event => {
    const next = event.target.value;
    onChange(/^(?:R\$\s*)?[\d.,\s]*$/.test(next) ? mascararEntradaMoedaBRL(next, maxInteiros) : next);
  }} />;
});

MoneyInput.displayName = "MoneyInput";
