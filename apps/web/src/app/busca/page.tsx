import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RiotIdSearch } from "@/components/riot-id-search";
import { mainClass, pageTitleClass, panelClass } from "@/components/ui";
import { isLiveGameEnabled } from "@/lib/live-flag";
import { getDefaultRegion, resolveServedRegion } from "@/lib/regions";
import { parseRiotIdInput } from "@/lib/riot-id";
import { searchDestination, searchFailure } from "@/lib/search";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Busca | LoL Analytics BR",
};

interface BuscaPageProps {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function single(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

/**
 * Sem entrada válida, explica o formato. A busca válida já sai do proxy com 307 para o perfil, ou
 * para a partida ao vivo quando o formulário pede (`destino=ao-vivo`); o redirect daqui é reserva.
 */
export default async function BuscaPage({ searchParams }: BuscaPageProps) {
  const params = await searchParams;
  const query = new URLSearchParams(
    Object.entries(params).flatMap(([name, value]) =>
      [value ?? []].flat().map((item): [string, string] => [name, item]),
    ),
  );
  const destination = searchDestination(query);
  if (destination !== null) redirect(destination);

  const regionInput = single(params.region) || getDefaultRegion();
  const resolved = resolveServedRegion(regionInput);
  const region = resolved.status === "served" ? resolved.region : null;
  const rawRiotId = single(params.riotId);
  const riotId = parseRiotIdInput(rawRiotId);
  const live = single(params.destino) === "ao-vivo" && isLiveGameEnabled();

  const failure = searchFailure({
    regionValid: region !== null,
    regionUnsupported: resolved.status === "unsupported",
    riotIdValid: riotId !== null,
    riotIdEmpty: rawRiotId.trim() === "",
  });

  return (
    <main id="conteudo" className={mainClass}>
      <div className="max-w-2xl">
        <h1 className={pageTitleClass}>{failure.title}</h1>
        <p className="mt-3 text-mist" role={failure.alert ? "alert" : undefined}>
          {failure.detail}
        </p>
      </div>
      <div className={`${panelClass} max-w-2xl p-5 sm:p-6`}>
        <RiotIdSearch
          variant="hero"
          id="busca-erro"
          destination={live ? "ao-vivo" : "perfil"}
          defaultRiotId={rawRiotId}
          defaultRegion={region ?? getDefaultRegion()}
        />
      </div>
    </main>
  );
}
