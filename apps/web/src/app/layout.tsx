import type { Metadata, Viewport } from "next";
import { Barlow, Barlow_Condensed } from "next/font/google";
import type { ReactNode } from "react";
import { SiteHeader } from "@/components/site-header";
import { containerClass } from "@/components/ui";

import "./globals.css";

// Barlow lembra os painéis de transmissão de esports e tem números tabulares, que as tabelas usam.
const barlow = Barlow({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-barlow",
  display: "swap",
});

const barlowCondensed = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-barlow-condensed",
  display: "swap",
});

export const metadata: Metadata = {
  title: "LoL Analytics BR",
  description:
    "Tier list, perfil de invocador e partida ao vivo de League of Legends para jogadores do Brasil.",
};

export const viewport: Viewport = {
  themeColor: "#0b0e14",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="pt-BR" className={`${barlow.variable} ${barlowCondensed.variable}`}>
      <body className="flex min-h-dvh flex-col bg-ink font-sans text-parchment antialiased">
        <a
          href="#conteudo"
          className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-30 focus:rounded-md focus:bg-gold focus:px-3 focus:py-2 focus:font-semibold focus:text-ink"
        >
          Pular para o conteúdo
        </a>
        <SiteHeader />
        {children}
        <footer className="border-t border-line">
          <p className={`${containerClass} py-6 text-xs leading-relaxed text-mist`}>
            <span translate="no">LoL Analytics BR</span> não é endossado pela{" "}
            <span translate="no">Riot Games</span> e não reflete as opiniões da{" "}
            <span translate="no">Riot Games</span> ou de qualquer pessoa oficialmente envolvida na
            produção ou gerenciamento de <span translate="no">League of Legends</span>.{" "}
            <span translate="no">League of Legends</span> e <span translate="no">Riot Games</span>{" "}
            são marcas ou marcas registradas da <span translate="no">Riot Games, Inc.</span>
          </p>
        </footer>
      </body>
    </html>
  );
}
