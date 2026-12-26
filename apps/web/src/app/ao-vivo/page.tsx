import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TagList } from "@/components/player-tags";
import { RiotIdSearch } from "@/components/riot-id-search";
import { TEAM_STYLE } from "@/components/status-style";
import { mainClass, pageTitleClass, panelClass, sectionTitleClass } from "@/components/ui";
import type { PlayerTag } from "@/lib/live-insights";
import { isLiveGameEnabled, isLiveStatsEnabled } from "@/lib/live-game";
import { NOT_FOUND_METADATA } from "@/lib/not-found-metadata";

export const dynamic = "force-dynamic";

/** Desligada, a página é 404 e leva o título da 404, como a partida de um jogador. */
export function generateMetadata(): Metadata {
  if (!isLiveGameEnabled()) return NOT_FOUND_METADATA;
  return {
    title: "Partida ao vivo | LoL Analytics BR",
    description: "Veja os dois times da partida em andamento de um jogador.",
  };
}

/** Uma marca de cada cor, com os critérios reais da partida ao vivo. */
const EXAMPLE_TAGS: readonly PlayerTag[] = [
  {
    id: "exemplo-sequencia",
    label: "4 vitórias seguidas",
    tone: "good",
    detail: "Sequência nas partidas ranqueadas recentes.",
  },
  {
    id: "exemplo-autofill",
    label: "Autofill provável",
    tone: "bad",
    detail: "Joga de Meio em 80%; nesta partida, a posição estimada é Suporte.",
  },
  {
    id: "exemplo-duo",
    label: "Duo com Nome#BR1",
    tone: "neutral",
    detail: "No mesmo time em 12 das 20 partidas recentes.",
  },
];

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

      <section aria-labelledby="como-ler" className="grid max-w-4xl gap-4 sm:grid-cols-2">
        <h2 id="como-ler" className="sr-only">
          Como ler a partida
        </h2>
        <div className={`${panelClass} p-5`}>
          <h3 className={`${sectionTitleClass} text-lg`}>Dois times, lado a lado</h3>
          <p className="mt-2 text-sm text-mist">
            Como no jogo: cada jogador fica na mesma linha do oponente de rota, com a posição
            estimada pelo campeão e pelos feitiços.
          </p>
          <div aria-hidden="true" className="mt-4 grid grid-cols-2 gap-2 text-xs font-semibold">
            {[100, 200].map((teamId) => (
              <div
                key={teamId}
                className="overflow-hidden rounded-md border border-line bg-raised/50"
              >
                <div className={`h-1 ${TEAM_STYLE[teamId]?.bar ?? "bg-mist"}`} />
                <p className={`px-2 py-1.5 ${TEAM_STYLE[teamId]?.text ?? "text-parchment"}`}>
                  {TEAM_STYLE[teamId]?.label}
                </p>
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-mist">Time azul à esquerda e vermelho à direita.</p>
        </div>

        {stats ? (
          <div className={`${panelClass} p-5`}>
            <h3 className={`${sectionTitleClass} text-lg`}>Marcas por cor</h3>
            <p className="mt-2 text-sm text-mist">
              Verde é ponto forte, vermelho é ponto fraco e azul é informação. Passe o mouse numa
              marca para ver o critério.
            </p>
            <TagList tags={EXAMPLE_TAGS} className="mt-4" />
          </div>
        ) : null}
      </section>
    </main>
  );
}
