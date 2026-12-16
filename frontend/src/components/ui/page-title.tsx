import type { ComponentPropsWithRef } from "react";

export function PageTitle(props: Omit<ComponentPropsWithRef<"h1">, "className">) {
  return <h1 {...props} className="mt-1 text-2xl font-bold tracking-tight text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-strong sm:text-[2rem]" />;
}
