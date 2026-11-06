"use client";

import { useCallback, useState } from "react";
import { useToast, type ToastType } from "./toast";

/** Action feedback remains available inline after the temporary notice expires. */
export function useFeedbackState<T extends string | null | undefined>(initial: T, type: ToastType) {
  const [value, setValue] = useState<T>(initial);
  const notify = useToast();
  const update = useCallback((message: T) => {
    setValue(message);
    if (message) notify({ type, title: type === "success" ? "Operação concluída" : type === "info" ? "Solicitação registrada" : type === "warning" ? "Revise os dados" : "Não foi possível concluir", message });
  }, [notify, type]);
  return [value, update] as const;
}
