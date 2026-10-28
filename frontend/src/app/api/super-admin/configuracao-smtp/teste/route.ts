import { relaySmtp } from "@/features/super-admin/email/services/smtp-relay";

export function POST(request: Request) {
  return relaySmtp(request, process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333"), fetch, "teste");
}
