import { createElement, type ComponentType, type ReactNode } from "react";
import { resolveAccess, type Ambiente, type SessionResult } from "./session.ts";

type Shell = ComponentType<{ children: ReactNode }>;

export async function protectedView(
  session: Promise<SessionResult>,
  ambiente: Ambiente,
  children: ReactNode,
  shell?: Shell,
): Promise<
  | { status: "allowed"; content: ReactNode }
  | { status: "login" }
  | { status: "denied" }
  | { status: "unavailable" }
> {
  const access = resolveAccess(await session, ambiente);
  if (access === "login") return { status: "login" };
  if (access === "denied") return { status: "denied" };
  if (access === "unavailable") return { status: "unavailable" };
  return {
    status: "allowed",
    content: shell ? createElement(shell, null, children) : children,
  };
}
