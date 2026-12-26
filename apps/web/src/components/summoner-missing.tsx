import Link from "next/link";
import { REGIONS, regionIn, type RegionId } from "@lol/shared/regions";
import { getServedRegions } from "@/lib/regions";
import { RiotIdSearch, type SearchDestination } from "./riot-id-search";
import { linkClass, mainClass, pageTitleClass, panelClass, textTargetClass } from "./ui";

/**
 * Conta que a Riot não encontrou, ou que existe e não tem LoL na região (`withoutLol`). A URL já
 * tem o que foi buscado, então a pessoa corrige a tag ou a região sem digitar tudo de novo.
 */
export function SummonerMissing({
  region,
  gameName,
  tagLine,
  destination,
  withoutLol = false,
}: {
  readonly region: RegionId;
  readonly gameName: string;
  readonly tagLine: string;
  readonly destination: SearchDestination;
  readonly withoutLol?: boolean;
}) {
  const riotId = `${gameName}#${tagLine}`;

  return (
    <main id="conteudo" className={mainClass}>
      <section className={`${panelClass} max-w-2xl p-6`}>
        {withoutLol ? (
          <>
            <h1 className={pageTitleClass}>
              <span translate="no">{riotId}</span> não tem League of Legends {regionIn(region)}
            </h1>
            <p className="mt-3 text-mist">
              Essa conta Riot existe, mas não há um invocador de LoL nela nesta região.
            </p>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-mist">
              <li>Confira a tag depois do #: o mesmo nome pode ser de outra pessoa.</li>
              {getServedRegions().length > 1 ? (
                <li>Se a conta joga em outra região, escolha essa região na busca.</li>
              ) : null}
            </ul>
          </>
        ) : (
          <>
            <h1 className={pageTitleClass}>
              Não encontramos <span translate="no">{riotId}</span> em {REGIONS[region].label}
            </h1>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-mist">
              <li>Confira a tag depois do #.</li>
              <li>Confira a região da conta.</li>
            </ul>
          </>
        )}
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
          <Link href="/" className={`${linkClass} ${textTargetClass}`}>
            Voltar ao início
          </Link>
        </p>
      </section>
    </main>
  );
}
