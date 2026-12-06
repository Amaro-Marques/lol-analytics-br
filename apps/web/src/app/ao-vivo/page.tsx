import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RiotIdSearch } from "@/components/riot-id-search";
import { mainClass, pageTitleClass, panelClass } from "@/components/ui";
import { isLiveGameEnabled, isLiveStatsEnabled } from "@/lib/live-game";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Partida ao vivo | LoL Analytics BR",
  description: "Veja os dois times da partida em andamento de um jogador.",
};

/** Busca da partida ao vivo, na barra superior. Some junto com a página ao vivo. */
export default function LiveSearchPage() {
  if (!isLiveGameEnabled()) notFound();
  const stats = isLiveStatsEnabled();

  return (
    <main id="conteudo" className={mainClass}>
      <div className="max-w-2xl">
        <h1 className={pageTitleClass}>Partida ao vivo</h1>
        <p className="mt-3 text-mist">
          Digite o Riot ID de quem está jogando agora para ver os dois times, com elo, feitiços e
          runas de cada jogador.
          {stats
            ? " Cada jogador também ganha marcas como duo, sequência de vitórias, main e autofill."
            : null}
        </p>
      </div>
      <div className={`${panelClass} max-w-2xl p-5 sm:p-6`}>
        <RiotIdSearch variant="hero" id="busca-ao-vivo" destination="ao-vivo" />
      </div>
    </main>
  );
}
