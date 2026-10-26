import { isSmtpConfiguration, projectSmtpConfiguration, type SmtpUpdate } from "../model/smtp-configuration.ts";

export class SmtpRequestError extends Error {
  constructor(readonly status: number) { super("Não foi possível acessar a configuração de e-mail."); }
}

async function request(method: "GET" | "POST", body?: SmtpUpdate, signal?: AbortSignal) {
  let response: Response;
  try {
    response = await fetch("/api/super-admin/configuracao-smtp", {
      method, cache: "no-store", credentials: "same-origin",
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000),
      ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
  } catch { throw new SmtpRequestError(503); }
  if (response.status !== 200) throw new SmtpRequestError(response.status);
  try {
    const data: unknown = await response.json();
    if (!isSmtpConfiguration(data)) throw new Error();
    return projectSmtpConfiguration(data);
  } catch { throw new SmtpRequestError(503); }
}

export const smtpService = {
  get: (signal?: AbortSignal) => request("GET", undefined, signal),
  save: (body: SmtpUpdate) => request("POST", body),
};
