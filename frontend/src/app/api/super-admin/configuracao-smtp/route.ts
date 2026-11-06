import { relaySmtp } from "@/features/super-admin/email/services/smtp-relay";

function handle(request: Request) {
  return relaySmtp(request, process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333"));
}
export const GET = handle;
export const POST = handle;
