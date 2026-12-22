import { regionOf } from "@lol/shared/regions";
import Link from "next/link";
import { Suspense } from "react";
import { PatchHighlights, PatchHighlightsLoading } from "@/components/patch-highlights";
import { RiotIdSearch } from "@/components/riot-id-search";
import { focusRing, mainBaseClass, panelClass } from "@/components/ui";
import { isLiveGameEnabled } from "@/lib/live-game";
import { getDefaultRegion } from "@/lib/regions";

/** Os destaques do patch vêm do banco (com cache de uma hora); a página renderiza por requisição. */
export const dynamic = "force-dynamic";

interface Destination {
  readonly href: string;
  readonly title: string;
  readonly description: string;
}

export default function HomePage() {
  const live = isLiveGameEnabled();
  const region = getDefaultRegion();
  const destinations: Destination[] = [
    {
      href: "/meta",
      title: "Tier list e builds",
      description:
        "Tier por posição, runas, itens e feitiços mais usados de cada campeão no patch atual.",
    },
  ];
  if (live) {
    destinations.push({
      href: "/ao-vivo",
      title: "Partida ao vivo",
      description: "Os dois times de uma partida em andamento, com elo, feitiços e runas.",
    });
  }

  return (
    <main id="conteudo" className={`${mainBaseClass} gap-12`}>
      <section aria-labelledby="busca" className="pt-4 sm:pt-12">
        <h1
          id="busca"
          className="max-w-3xl font-display text-4xl leading-[1.05] font-bold text-balance text-parchment sm:text-6xl"
        >
          {live
            ? `Elo, campeões e partida ao vivo de qualquer invocador ${regionOf(region)}`
            : `Elo e campeões de qualquer invocador ${regionOf(region)}`}
        </h1>
        <p className="mt-4 max-w-xl text-lg text-mist">
          Busque pelo Riot ID para ver o elo nas filas ranqueadas, a forma recente, os campeões mais
          jogados e as últimas partidas.
        </p>
        <div className="mt-8 max-w-3xl">
          <RiotIdSearch variant="hero" id="busca-home" />
        </div>
      </section>

      <Suspense fallback={<PatchHighlightsLoading />}>
        <PatchHighlights />
      </Suspense>

      <section aria-labelledby="explorar">
        <h2 id="explorar" className="sr-only">
          Explorar
        </h2>
        <ul className="grid gap-4 sm:grid-cols-2">
          {destinations.map((destination) => (
            <li key={destination.href}>
              <Link
                href={destination.href}
                className={`${panelClass} group block h-full p-5 transition-colors hover:border-gold/50 hover:bg-raised ${focusRing}`}
              >
                <span className="font-display text-2xl font-semibold text-parchment group-hover:text-gold-soft">
                  {destination.title}
                </span>
                <span className="mt-1 block text-mist">{destination.description}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
