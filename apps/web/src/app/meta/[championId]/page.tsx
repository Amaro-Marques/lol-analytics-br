import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RoleTable } from "@/components/role-table";
import { linkClass, mainClass, pageTitleClass } from "@/components/ui";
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
    <main id="conteudo" className={mainClass}>
      <header>
        <nav aria-label="Caminho" className="text-sm text-mist">
          <Link href="/meta" className={linkClass}>
            Tier list
          </Link>
        </nav>

        <div className="mt-5 flex items-center gap-5">
          {info ? (
            <Image
              src={info.icon}
              alt=""
              width={80}
              height={80}
              className="rounded-xl border border-line"
              priority
            />
          ) : null}
          <div>
            <h1 className={pageTitleClass}>{name}</h1>
            {info ? <p className="mt-1 text-mist first-letter:uppercase">{info.title}</p> : null}
            <p className="mt-1 text-sm text-mist">Patch {patch}, ranqueada solo/duo no Brasil</p>
          </div>
        </div>
      </header>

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
  );
}
