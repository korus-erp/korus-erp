"use client";

import Link from "next/link";
import { Menu, X } from "lucide-react";
import { useState } from "react";
import { KORUS_WHATSAPP_INTRO } from "../contact";

const links = [
  ["#problema", "O problema"],
  ["#plataforma", "Como funciona"],
  ["#recursos", "Recursos"],
  ["#perguntas", "Perguntas"],
] as const;

export function LandingHeader() {
  const [open, setOpen] = useState(false);

  return (
    <header className="nav">
      <div className="wrap nav-inner">
        <a href="#inicio" className="logo" aria-label="Korus, início">
          <span className="logo-mark" aria-hidden="true" />
          <span>korus.</span>
        </a>
        <nav id="landing-menu" className={`nav-menu${open ? " open" : ""}`} aria-label="Navegação principal">
          {links.map(([href, label]) => (
            <a href={href} key={href} onClick={() => setOpen(false)}>{label}</a>
          ))}
          <Link className="nav-login-mobile" href="/login" onClick={() => setOpen(false)}>Entrar</Link>
        </nav>
        <div className="nav-right">
          <Link className="nav-login" href="/login">Entrar</Link>
          <a className="nav-cta" href={KORUS_WHATSAPP_INTRO} target="_blank" rel="noopener noreferrer">Conhecer o Korus</a>
          <button
            className="mobile-toggle"
            type="button"
            aria-controls="landing-menu"
            aria-expanded={open}
            aria-label={open ? "Fechar menu" : "Abrir menu"}
            onClick={() => setOpen((current) => !current)}
          >
            {open ? <X size={24} aria-hidden="true" /> : <Menu size={24} aria-hidden="true" />}
          </button>
        </div>
      </div>
    </header>
  );
}
