import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RoleTable } from "@/components/role-table";
import { loadChampionIndex, type ChampionInfo } from "@/lib/ddragon";
import { latestPatch, statsForChampion } from "@/lib/meta";
import { groupByRole } from "@/lib/meta-view";

/** Renderiza por requisição; as consultas ao banco têm cache de uma hora em lib/meta.ts. */
export const dynamic = "force-dynamic";

interface ChampionPageProps {
  readonly params: Promise<{ readonly championId: string }>;
}

/** Aceita só inteiros positivos com até seis dígitos; qualquer outra coisa vira 404. */
function parseChampionId(raw: string): number | null {
  return /^\d{1,6}$/.test(raw) ? Number(raw) : null;
}

export async function generateMetadata({ params }: ChampionPageProps): Promise<Metadata> {
  const { championId: raw } = await params;
  const championId = parseChampionId(raw);
  const patch = await latestPatch();
  const info =
    championId !== null && patch !== null
      ? (await loadChampionIndex(patch)).get(championId)
      : undefined;
  const name = info?.name ?? `Campeão ${raw}`;

  return {
    title: `${name} | LoL Analytics BR`,
    description: `Taxa de vitória e de escolha de ${name} por posição no Brasil.`,
  };
}

export default async function ChampionPage({ params }: ChampionPageProps) {
  const { championId: raw } = await params;
  const championId = parseChampionId(raw);
  if (championId === null) notFound();

  const patch = await latestPatch();
  if (patch === null) notFound();

  const [rows, champions] = await Promise.all([
    statsForChampion(championId, patch),
    loadChampionIndex(patch),
  ]);
  if (rows.length === 0) notFound();

  const info: ChampionInfo | undefined = champions.get(championId);
  const name = info?.name ?? `Campeão ${championId}`;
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
        <nav aria-label="Caminho" className="mt-4 text-sm text-mist">
          <Link
            href="/meta"
            className="underline underline-offset-4 hover:text-gold-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
          >
            Tier list
          </Link>
        </nav>

        <div className="mt-6 flex items-center gap-5">
          {info ? (
            <Image src={info.icon} alt="" width={72} height={72} className="rounded-sm" priority />
          ) : null}
          <div>
            <h1 className="font-display text-3xl text-balance text-parchment">{name}</h1>
            {info ? <p className="mt-1 text-mist">{info.title}</p> : null}
            <p className="mt-1 text-sm text-mist">Patch {patch} · Brasil · ranqueada solo/duo</p>
          </div>
        </div>
      </header>

      <main
        id="conteudo"
        className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-12 px-6 pb-16"
      >
        {groups.map((group) => (
          <RoleTable
            key={group.role}
            role={group.role}
            rows={group.rows}
            champions={champions}
            linkChampions={false}
          />
        ))}
      </main>
    </>
  );
}
