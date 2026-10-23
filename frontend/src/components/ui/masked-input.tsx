"use client";

import { forwardRef, useLayoutEffect, useRef, type ChangeEvent, type InputHTMLAttributes, type KeyboardEvent } from "react";
import { Input } from "./input";
import { formatMask, maskRaw, type MaskKind } from "./masked-input-model";
export { formatMask, maskRaw, type MaskKind } from "./masked-input-model";

function positionForCount(formatted: string, count: number, kind: MaskKind): number {
  let position = 0;
  while (position < formatted.length && maskRaw(formatted.slice(0, position), kind).length < count) position++;
  return position;
}

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange"> & {
  mask: MaskKind;
  value: string;
  onChange: (value: string) => void;
};

export const MaskedInput = forwardRef<HTMLInputElement, Props>(function MaskedInput({ mask, value, onChange, ...props }, ref) {
  const ownRef = useRef<HTMLInputElement | null>(null);
  const selection = useRef<number | null>(null);
  const formatted = formatMask(value, mask);

  useLayoutEffect(() => {
    if (selection.current === null || !ownRef.current || document.activeElement !== ownRef.current) return;
    ownRef.current.setSelectionRange(selection.current, selection.current);
    selection.current = null;
  });

  function changed(event: ChangeEvent<HTMLInputElement>) {
    const before = event.target.value.slice(0, event.target.selectionStart ?? 0);
    const count = maskRaw(before, mask).length;
    const next = formatMask(event.target.value, mask);
    const position = positionForCount(next, count, mask);
    selection.current = position;
    if (maskRaw(event.target.value, mask) === maskRaw(value, mask)) {
      event.target.value = next;
      event.target.setSelectionRange(position, position);
      selection.current = null;
    }
    onChange(maskRaw(event.target.value, mask));
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Backspace" && event.key !== "Delete") return;
    const input = event.currentTarget;
    const start = input.selectionStart;
    if (start === null || start !== input.selectionEnd) return;
    const separator = event.key === "Backspace" ? input.value[start - 1] : input.value[start];
    if (!separator || /[A-Z0-9]/i.test(separator)) return;
    const raw = maskRaw(value, mask);
    const count = maskRaw(input.value.slice(0, start), mask).length;
    const removeAt = event.key === "Backspace" ? count - 1 : count;
    if (removeAt < 0 || removeAt >= raw.length) return;
    event.preventDefault();
    const nextRaw = raw.slice(0, removeAt) + raw.slice(removeAt + 1);
    selection.current = positionForCount(formatMask(nextRaw, mask), removeAt, mask);
    onChange(nextRaw);
  }

  return <Input {...props} ref={(node) => {
    ownRef.current = node;
    if (typeof ref === "function") ref(node);
    else if (ref) ref.current = node;
  }} value={formatted} onChange={changed} onKeyDown={keyDown} inputMode={mask === "cnpj" ? "text" : "numeric"} />;
});

MaskedInput.displayName = "MaskedInput";
