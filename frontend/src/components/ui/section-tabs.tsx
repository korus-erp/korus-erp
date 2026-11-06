"use client";

import type { ReactNode } from "react";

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
  return (
    <div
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
