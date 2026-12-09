import Link from "next/link";
import { REGIONS, type RegionId } from "@lol/shared/regions";
import { RiotIdSearch, type SearchDestination } from "./riot-id-search";
import { linkClass, mainClass, pageTitleClass, panelClass } from "./ui";

/**
 * Conta que a Riot não encontrou. A URL já tem o que foi buscado, então a pessoa corrige a tag
 * ou a região sem digitar tudo de novo.
 */
export function SummonerMissing({
  region,
  gameName,
  tagLine,
  destination,
}: {
  readonly region: RegionId;
  readonly gameName: string;
  readonly tagLine: string;
  readonly destination: SearchDestination;
}) {
  const riotId = `${gameName}#${tagLine}`;

  return (
    <main id="conteudo" className={mainClass}>
      <meta name="robots" content="noindex" />
      <section className={`${panelClass} max-w-2xl p-6`}>
        <h1 className={pageTitleClass}>
          Não encontramos <span translate="no">{riotId}</span> em {REGIONS[region].label}
        </h1>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-mist">
          <li>Confira a tag depois do #.</li>
          <li>Confira a região da conta.</li>
        </ul>
        <div className="mt-6">
          <RiotIdSearch
            variant="hero"
            id="busca-ausente"
            destination={destination}
            defaultRiotId={riotId}
            defaultRegion={region}
          />
        </div>
        <p className="mt-5">
          <Link href="/" className={linkClass}>
            Voltar ao início
          </Link>
        </p>
      </section>
    </main>
  );
}
