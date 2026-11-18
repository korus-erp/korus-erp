"use client";

import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { useMediaQuery } from "./use-media-query";

export function SectionTabs({
  id,
  tabs,
  active,
  onChange,
  label,
}: {
  id: string;
  tabs: readonly { id: string; label: string; icon?: ReactNode }[];
  active: string;
  onChange: (id: string) => void;
  label: string;
}) {
  const mobile = useMediaQuery("(max-width: 1023px)");
  if (mobile) return <div data-section-navigation className="space-y-3 border-b border-line pb-4">
    <label htmlFor={`${id}-section`} className="block text-sm font-medium text-ink">{label}</label>
    <select id={`${id}-section`} className="select-control w-full" value={active}
      aria-controls={`${id}-${active}-panel`} onChange={event => onChange(event.target.value)}>
      {tabs.map(tab => <option key={tab.id} value={tab.id}>{tab.label}</option>)}
    </select>
    <h2 id={`${id}-${active}-title`} className="text-lg font-semibold text-ink">{tabs.find(tab => tab.id === active)?.label}</h2>
  </div>;
  return (
    <div
      data-section-navigation
      role="tablist"
      aria-label={label}
      className="flex gap-6 overflow-x-auto border-b border-line"
    >
      {tabs.map((tab, index) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          id={`${id}-${tab.id}-tab`}
          aria-controls={`${id}-${tab.id}-panel`}
          aria-selected={active === tab.id}
          tabIndex={active === tab.id ? 0 : -1}
          className={`relative flex min-h-12 shrink-0 cursor-pointer items-center gap-2 border-b-[3px] px-1 pb-3 text-sm focus-visible:outline-2 focus-visible:outline-primary-strong ${active === tab.id ? "border-primary-strong font-semibold text-primary-strong" : "border-transparent font-medium text-muted"}`}
          onClick={() => onChange(tab.id)}
          onKeyDown={(event) => {
            const next =
              event.key === "ArrowRight"
                ? (index + 1) % tabs.length
                : event.key === "ArrowLeft"
                  ? (index + tabs.length - 1) % tabs.length
                  : event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? tabs.length - 1
                      : null;
            if (next === null) return;
            event.preventDefault();
            onChange(tabs[next].id);
            document.getElementById(`${id}-${tabs[next].id}-tab`)?.focus();
          }}
        >
          {tab.icon}
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export function SectionPanel({ id, section, active, ...props }: Omit<ComponentPropsWithoutRef<"section">, "id" | "role" | "hidden"> & {
  id: string;
  section: string;
  active: string;
}) {
  const mobile = useMediaQuery("(max-width: 1023px)");
  return <section {...props} id={`${id}-${section}-panel`} role={mobile ? "region" : "tabpanel"}
    tabIndex={0} hidden={section !== active} aria-labelledby={`${id}-${section}-${mobile ? "title" : "tab"}`} />;
}
