import type { Metadata } from "next";
import Link from "next/link";
import { RoleTable } from "@/components/role-table";
import { loadChampionIndex, type ChampionInfo } from "@/lib/ddragon";
import { latestPatch, statsForPatch } from "@/lib/meta";
import { groupByRole } from "@/lib/meta-view";

/** Renderiza por requisição; as consultas ao banco têm cache de uma hora em lib/meta.ts. */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Tier list | LoL Analytics BR",
  description:
    "Taxa de vitória, taxa de escolha e limite de Wilson por campeão e posição no Brasil.",
};

export default async function MetaPage() {
  const patch = await latestPatch();
  const rows = patch === null ? [] : await statsForPatch(patch);
  const champions: ReadonlyMap<number, ChampionInfo> =
    patch === null ? new Map() : await loadChampionIndex(patch);
  const groups = groupByRole(rows);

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
        <h1 className="mt-8 font-display text-3xl text-balance text-parchment">Tier list</h1>
        <p className="mt-2 text-mist">
          {patch === null
            ? "Brasil · ainda sem patch com estatísticas"
            : `Patch ${patch} · Brasil · ranqueada solo/duo`}
        </p>
        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-mist">
          Ordenado pelo limite inferior de Wilson (95%). Campeões abaixo do mínimo de amostra
          aparecem depois, ordenados por jogos, sem Wilson.
        </p>
      </header>

      <main
        id="conteudo"
        className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-12 px-6 pb-16"
      >
        {groups.length === 0 ? (
          <div className="border border-dashed border-line p-6">
            <p className="text-parchment">Ainda não há estatísticas agregadas para esta região.</p>
            <p className="mt-1 text-sm text-mist">
              Quando a agregação do worker rodar, a tier list aparece aqui.
            </p>
          </div>
        ) : (
          groups.map((group) => (
            <RoleTable
              key={group.role}
              role={group.role}
              rows={group.rows}
              champions={champions}
              linkChampions
            />
          ))
        )}
      </main>
    </>
  );
}
