"use client";

import { useEffect, useState } from "react";
import {
  ActivationError,
  validateActivationInvite,
  type ActivationErrorKind,
} from "../services/activation-service";

type Result = {
  token: string;
  backendUrl: string | undefined;
  attempt: number;
  status: "valid" | ActivationErrorKind;
};

export function useInvitationCheck(
  token: string | undefined,
  backendUrl: string | undefined,
) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result>();
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    let current = true;
    validateActivationInvite(token, backendUrl, fetch, controller.signal).then(
      () => {
        if (current) setResult({ token, backendUrl, attempt, status: "valid" });
      },
      (error) => {
        if (current)
          setResult({
            token,
            backendUrl,
            attempt,
            status:
              error instanceof ActivationError ? error.kind : "unavailable",
          });
      },
    );
    return () => {
      current = false;
      controller.abort();
    };
  }, [token, backendUrl, attempt]);
  const status = !token
    ? "absent"
    : result?.token === token &&
        result.backendUrl === backendUrl &&
        result.attempt === attempt
      ? result.status
      : "checking";
  return { status, retry: () => setAttempt((current) => current + 1) };
}
