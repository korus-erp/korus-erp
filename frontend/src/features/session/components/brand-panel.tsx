"use client";

import Image from "next/image";
import Link from "next/link";
import { memo, useEffect, useState } from "react";

const QUOTE_INTERVAL_MS = 15_000;
const QUOTE_EXIT_MS = 400;

const quotes = [
  { text: "O melhor investimento que você pode fazer é em si mesmo.", author: "Warren Buffett" },
  { text: "Somos teimosos na visão e flexíveis nos detalhes.", author: "Jeff Bezos" },
  { text: "Não importa quantas vezes você fracasse. Você só precisa acertar uma vez.", author: "Mark Cuban" },
  { text: "O fracasso não está no resultado. O fracasso é não tentar.", author: "Sara Blakely" },
  { text: "O sucesso é um péssimo professor. Ele leva pessoas inteligentes a acreditar que não podem perder.", author: "Bill Gates" },
] as const;

const floatingLines = Array.from({ length: 36 }, (_, index) => ({
  d: `M -320 ${-210 + index * 26} C ${40 + index} ${-260 + index * 24}, ${255 + index} ${330 + index * 20}, ${680 + index} ${200 + index * 21} S ${1030 + index} ${110 + index * 24}, 1320 ${350 + index * 22}`,
  delay: -((index * 0.37) % 7),
  duration: 6.8 + (index % 5) * 0.15,
  opacity: 0.07 + (index % 4) * 0.014,
  width: 0.65 + (index % 5) * 0.13,
}));

const FloatingPaths = memo(function FloatingPaths() {
  return (
    <svg
      aria-hidden="true"
      className="auth-paths absolute inset-0 h-full w-full"
      focusable="false"
      preserveAspectRatio="xMidYMid slice"
      viewBox="0 0 800 900"
    >
      {floatingLines.map((line, index) => (
        <path
          className="auth-path"
          d={line.d}
          key={index}
          pathLength={1}
          style={{
            animationDelay: `${line.delay}s`,
            animationDuration: `${line.duration}s`,
            strokeOpacity: line.opacity,
            strokeWidth: line.width,
          }}
        />
      ))}
    </svg>
  );
});

function QuoteContent({ index }: { index: number }) {
  return (
    <>
      <p className="text-[clamp(1.75rem,3vw,2.75rem)] font-semibold leading-[1.2] tracking-tight">
        “{quotes[index].text}”
      </p>
      <footer className="mt-6 text-sm font-medium text-[var(--auth-lime)]">— {quotes[index].author}</footer>
    </>
  );
}

type QuoteState = { current: number; previous: number | null; animated: boolean };

export function BrandPanel() {
  const [quote, setQuote] = useState<QuoteState>({ current: 0, previous: null, animated: false });
  const activeIndex = quote.current;
  const [manualReset, setManualReset] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [pageVisible, setPageVisible] = useState(true);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(preference.matches);
    update();
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const update = () => setPageVisible(document.visibilityState !== "hidden");
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  useEffect(() => {
    if (reducedMotion || !pageVisible) return;
    const timer = window.setTimeout(() => {
      setQuote((current) => ({
        current: (current.current + 1) % quotes.length,
        previous: current.current,
        animated: true,
      }));
    }, QUOTE_INTERVAL_MS);
    return () => window.clearTimeout(timer);
  }, [activeIndex, manualReset, reducedMotion, pageVisible]);

  useEffect(() => {
    if (quote.previous === null) return;
    const previous = quote.previous;
    const timer = window.setTimeout(() => {
      setQuote((current) => current.previous === previous
        ? { ...current, previous: null }
        : current);
    }, QUOTE_EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [quote.previous]);

  function chooseQuote(next: number) {
    setManualReset((current) => current + 1);
    setQuote((current) => next === current.current
      ? { ...current, previous: null }
      : { current: next, previous: reducedMotion ? null : current.current, animated: true });
  }

  return (
    <section
      aria-label="Inspiração Korus"
      className="auth-brand-panel relative hidden min-h-dvh flex-col overflow-hidden p-10 text-[var(--auth-light)] lg:flex xl:p-14"
    >
      <div className="relative z-10">
        <Link href="/" aria-label="Korus, voltar à página inicial" className="inline-flex">
        <Image
          alt="Korus"
          className="h-auto w-[220px]"
          height={500}
          priority
          src="/assets/brand/korus-extenso.svg"
          width={1500}
        />
        </Link>
      </div>

      <FloatingPaths />
      <div aria-hidden="true" className="auth-quote-shade pointer-events-none absolute inset-x-0 bottom-0 h-[55%]" />

      <div className="relative z-10 mt-auto max-w-[590px] pb-12">
        <p className="mb-7 text-xs font-bold uppercase tracking-[0.24em] text-[var(--auth-lime)]">Ideias que movem negócios</p>
        <div aria-live="off" className="auth-quote-stage">
          {quote.previous !== null && !reducedMotion && (
            <blockquote aria-hidden="true" className="auth-quote-slide auth-quote-exit">
              <QuoteContent index={quote.previous} />
            </blockquote>
          )}
          <blockquote
            className={`auth-quote-slide ${quote.animated && !reducedMotion ? "auth-quote-in" : ""}`}
            key={quote.current}
          >
            <QuoteContent index={quote.current} />
          </blockquote>
        </div>
        <div aria-label="Escolher citação" className="mt-8 flex items-center gap-2">
          {quotes.map((item, quoteIndex) => (
            <button
              aria-label={`Mostrar citação de ${item.author}`}
              aria-pressed={quote.current === quoteIndex}
              className="auth-quote-indicator h-2 rounded-full transition-[width,background-color] duration-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--auth-lime)]"
              key={item.author}
              onClick={() => chooseQuote(quoteIndex)}
              type="button"
            />
          ))}
        </div>
      </div>
      <p className="relative z-10 text-xs tracking-wide text-white/45">Somos a Inteligência que transforma gestão em resultado.</p>
    </section>
  );
}
