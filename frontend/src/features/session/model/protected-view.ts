import { createElement, type ComponentType, type ReactNode } from "react";
import {
  resolveAccess,
  type Ambiente,
  type IdentidadeAutenticada,
  type SessionResult,
} from "./session.ts";

type ShellProps = {
  children: ReactNode;
  identity: IdentidadeAutenticada;
};

type Shell = ComponentType<ShellProps>;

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
  const sessionResult = await session;
  const access = resolveAccess(sessionResult, ambiente);
  if (access === "login") return { status: "login" };
  if (access === "denied") return { status: "denied" };
  if (access === "unavailable") return { status: "unavailable" };
  if (sessionResult.status !== "authenticated") {
    return { status: "unavailable" };
  }
  return {
    status: "allowed",
    content: shell
      ? createElement(
          shell,
          { identity: sessionResult.identity } as ShellProps,
          children,
        )
      : children,
  };
}
