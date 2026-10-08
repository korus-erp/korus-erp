import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { consultSession } from "./session-service";
import { SESSION_COOKIE } from "./session-cookie";

export const getServerSession = cache(async function getServerSession() {
  const sessionCookie = (await cookies()).get(SESSION_COOKIE)?.value;
  const backendUrl = process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
  return consultSession(sessionCookie, backendUrl);
});
