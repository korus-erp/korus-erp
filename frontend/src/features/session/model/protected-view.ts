import { createElement, type ComponentType, type ReactNode } from "react";
import {
  destinoDoPerfil,
  resolveAccess,
  type Ambiente,
  type CodigoModulo,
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
  capacidade?: CodigoModulo,
): Promise<
  | { status: "allowed"; content: ReactNode }
  | { status: "login" }
  | { status: "redirect"; destination: string }
  | { status: "denied" }
  | { status: "module-disabled" }
  | { status: "unavailable" }
> {
  const sessionResult = await session;
  const access = resolveAccess(sessionResult, ambiente);
  if (access === "login") return { status: "login" };
  if (access === "redirect") {
    if (sessionResult.status !== "authenticated") {
      return { status: "unavailable" };
    }
    return {
      status: "redirect",
      destination: destinoDoPerfil(sessionResult.identity.perfil),
    };
  }
  if (access === "denied") return { status: "denied" };
  if (access === "unavailable") return { status: "unavailable" };
  if (sessionResult.status !== "authenticated") {
    return { status: "unavailable" };
  }
  if (capacidade) {
    const { capacidades } = sessionResult.identity;
    if (!capacidades) return { status: "unavailable" };
    if (!capacidades.includes(capacidade)) return { status: "module-disabled" };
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
