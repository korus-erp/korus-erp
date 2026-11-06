import type { Metadata } from "next";
import { LandingPage } from "@/features/landing/landing-page";
import "@/features/landing/landing.css";

export const metadata: Metadata = {
  title: "Korus | ERP para lojas de celulares",
  description:
    "Korus. Inteligência que transforma gestão em resultado. ERP especializado em lojas de celulares, acessórios e assistência técnica.",
};

export default function HomePage() {
  return <LandingPage />;
}
