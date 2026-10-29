"use client";

import { useEffect, useRef, useState } from "react";

export function ReadingProgress() {
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let frame = 0;
    function update() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        const value = max > 0 ? window.scrollY / max : 1;
        if (bar.current) bar.current.style.transform = `scaleX(${Math.min(1, Math.max(0, value))})`;
      });
    }
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  return <div ref={bar} className="reading-progress" aria-hidden="true" />;
}

// Adapted from Magic UI Text Reveal (MIT): a single viewport reveal with native APIs.
export function ManifestoReveal() {
  const root = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!root.current || !window.IntersectionObserver) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    }, { threshold: 0.2 });
    observer.observe(root.current);
    return () => observer.disconnect();
  }, []);

  function words(text: string) {
    return text.split(" ").map((word, index) => (
      <span className="reveal-word" key={`${word}-${index}`}>{word}{" "}</span>
    ));
  }

  return (
    <div ref={root} className={`wrap statement-inner${visible ? " word-visible" : ""}`}>
      <small>KORUS.</small>
      <h2>{words("Inteligência que transforma")}<br />{words("gestão em")} <span className="manifesto-emphasis">{words("resultado.")}</span></h2>
    </div>
  );
}
