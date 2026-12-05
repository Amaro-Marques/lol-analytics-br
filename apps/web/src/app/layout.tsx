import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import "./globals.css";

export const metadata: Metadata = {
  title: "LoL Analytics BR",
  description: "Builds meta, tier list e analytics de League of Legends para Diamond+ no Brasil.",
};

export const viewport: Viewport = {
  themeColor: "#0a0d12",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="pt-BR">
      <body className="flex min-h-dvh flex-col bg-ink font-sans text-parchment antialiased">
        <a
          href="#conteudo"
          className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-10 focus:rounded-sm focus:bg-gold focus:px-3 focus:py-2 focus:font-semibold focus:text-ink"
        >
          Pular para o conteúdo
        </a>
        {children}
        <footer className="border-t border-line">
          <p className="mx-auto max-w-5xl px-6 py-6 text-xs leading-relaxed text-mist">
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
