"use client";

import Link from "next/link";
import { Menu, MessageCircle, X } from "lucide-react";
import { useRef } from "react";
import { KORUS_WHATSAPP_INTRO } from "../contact";
import { KorusWordmark } from "./korus-wordmark";

const links = [
  ["#problema", "O problema"],
  ["#plataforma", "Como funciona"],
  ["#recursos", "Recursos"],
  ["#perguntas", "Perguntas"],
] as const;

export function LandingHeader() {
  const menu = useRef<HTMLDetailsElement>(null);
  function closeMenu() {
    if (menu.current) menu.current.open = false;
  }
  return <>
    <header className="nav">
      <div className="wrap nav-inner">
        <a href="#inicio" className="logo" aria-label="Korus, início">
          <KorusWordmark className="brand-wordmark" priority />
        </a>
        <nav className="nav-menu" aria-label="Navegação principal">
          {links.map(([href, label]) => <a href={href} key={href}>{label}</a>)}
        </nav>
        <div className="nav-right">
          <Link className="nav-login" href="/login">Entrar</Link>
          <a className="nav-cta" href={KORUS_WHATSAPP_INTRO} target="_blank" rel="noopener noreferrer">Conhecer o Korus</a>
          <details className="mobile-navigation" ref={menu} onKeyDown={event => {
            if (event.key === "Escape" && menu.current?.open) {
              event.preventDefault();
              closeMenu();
              menu.current.querySelector("summary")?.focus();
            }
          }}>
            <summary className="mobile-toggle" role="button" tabIndex={0} aria-label="Menu de navegação" aria-controls="landing-mobile-menu">
              <Menu className="menu-open-icon" size={24} aria-hidden="true" />
              <X className="menu-close-icon" size={24} aria-hidden="true" />
            </summary>
            <nav id="landing-mobile-menu" className="mobile-menu" aria-label="Navegação mobile">
              {links.map(([href, label]) => <a href={href} key={href} onClick={closeMenu}>{label}</a>)}
              <a className="nav-cta-mobile" href={KORUS_WHATSAPP_INTRO} target="_blank" rel="noopener noreferrer" onClick={closeMenu}>Conhecer o Korus</a>
            </nav>
          </details>
        </div>
      </div>
    </header>
    <a className="floating-contact" href={KORUS_WHATSAPP_INTRO} target="_blank" rel="noopener noreferrer">
      <MessageCircle size={20} aria-hidden="true" />Conhecer o Korus
    </a>
  </>;
}
