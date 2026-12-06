import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { isRegionId, REGIONS } from "@lol/shared/regions";
import { parseRiotIdInput } from "@/lib/profile";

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

/** Recebe o formulário da home (GET) e leva ao perfil. Sem entrada válida, explica o formato. */
export default async function BuscaPage({ searchParams }: BuscaPageProps) {
  const params = await searchParams;
  const regionInput = single(params.region) || "br1";
  const region = isRegionId(regionInput) && REGIONS[regionInput].enabled ? regionInput : null;
  const riotId = parseRiotIdInput(single(params.riotId));

  if (region !== null && riotId !== null) {
    redirect(
      `/invocador/${region}/${encodeURIComponent(riotId.gameName)}/${encodeURIComponent(riotId.tagLine)}`,
    );
  }

  return (
    <>
      <header className="mx-auto w-full max-w-5xl px-6 pt-10 pb-8">
        <Link
          href="/"
          className="font-display text-3xl text-gold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
          translate="no"
        >
          LoL Analytics BR
        </Link>
      </header>

      <main
        id="conteudo"
        className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-6 pb-16"
      >
        <h1 className="font-display text-2xl text-balance text-parchment">
          Não foi possível buscar
        </h1>
        <p className="max-w-xl text-mist">
          Escolha uma região na lista e informe o Riot ID completo, no formato Nome#TAG. O nome tem
          de 3 a 16 caracteres, e a tag, de 3 a 5 letras ou números.
        </p>
        <Link
          href="/"
          className="w-fit text-parchment underline underline-offset-4 hover:text-gold-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
        >
          Voltar à busca
        </Link>
      </main>
    </>
  );
}
