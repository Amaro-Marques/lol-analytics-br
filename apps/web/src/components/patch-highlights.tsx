import Image from "next/image";
import Link from "next/link";
import { loadChampionIndex } from "@/lib/ddragon";
import { patchInUse, statsForPatch } from "@/lib/meta";
import { groupByRole, ROLE_LABELS, tierRows } from "@/lib/meta-view";
import { championHref } from "@/lib/meta-routes";
import { RateBar, RoleIcon, TierBadge } from "./meta-ui";
import { focusRing, panelClass, sectionTitleClass, textTargetClass } from "./ui";

const highlightsGridClass = "mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5";

/** Com número ímpar de cartões em 2 colunas, o primeiro ocupa as duas para não sobrar buraco. */
const wideFirstClass = "sm:col-span-2 lg:col-span-1";

async function loadHighlights() {
  const inUse = await patchInUse();
  if (inUse === null) return null;
  const { patch } = inUse;
  const [rows, champions] = await Promise.all([statsForPatch(patch), loadChampionIndex(patch)]);
  const picks = groupByRole(rows).flatMap((group) => {
    const [best] = tierRows(group.rows);
    return best !== undefined && best.rank !== null ? [best] : [];
  });
  return { patch, picks, champions };
}

/**
 * O campeão mais bem ranqueado de cada posição no patch em uso, com a arte de fundo. Fica fora da
 * página quando ainda não há estatísticas ou quando o banco não responde: a home não depende dele.
 */
export async function PatchHighlights() {
  let data: Awaited<ReturnType<typeof loadHighlights>>;
  try {
    data = await loadHighlights();
  } catch (error) {
    console.error("Falha ao carregar os destaques do patch", error);
    return null;
  }
  if (data === null || data.picks.length === 0) return null;
  const { patch, picks, champions } = data;
  const wideFirst = picks.length % 2 === 1;

  return (
    <section aria-labelledby="destaques">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="destaques" className={sectionTitleClass}>
          Melhores do patch {patch}
        </h2>
        <Link
          href="/meta"
          className={`${textTargetClass} rounded-sm text-sm text-mist hover:text-gold-soft ${focusRing}`}
        >
          Ver a tier list completa
        </Link>
      </div>
      <ul className={highlightsGridClass}>
        {picks.map((pick, index) => {
          const info = champions.get(pick.championId);
          const roleLabel = ROLE_LABELS[pick.role] ?? pick.role;
          return (
            <li key={pick.role} className={index === 0 && wideFirst ? wideFirstClass : undefined}>
              <Link
                href={championHref(pick.championId, info, pick.role)}
                className={`${panelClass} group relative isolate flex h-full flex-col gap-3 overflow-hidden p-4 hover:border-gold/50 ${focusRing}`}
              >
                {info ? (
                  <Image
                    src={info.splash}
                    alt=""
                    fill
                    // Só a arte do primeiro cartão é a maior imagem da primeira tela.
                    loading={index === 0 ? "eager" : "lazy"}
                    fetchPriority={index === 0 ? "high" : "auto"}
                    sizes={
                      index === 0 && wideFirst
                        ? "(min-width: 64rem) 16rem, 100vw"
                        : "(min-width: 64rem) 16rem, (min-width: 40rem) 50vw, 100vw"
                    }
                    className="-z-20 object-cover object-[center_20%] opacity-50 transition-opacity group-hover:opacity-70"
                  />
                ) : null}
                <span
                  aria-hidden="true"
                  className="absolute inset-0 -z-10 bg-linear-to-t from-panel from-35% via-panel/80 to-panel/30"
                />
                <span className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-sm font-medium text-parchment">
                    <RoleIcon role={pick.role} className="size-4 text-gold" />
                    {roleLabel}
                  </span>
                  <TierBadge tier={pick.tier} />
                </span>
                <span className="flex items-center gap-3">
                  {info ? (
                    <Image
                      src={info.icon}
                      alt=""
                      width={48}
                      height={48}
                      className="shrink-0 rounded-lg border border-line"
                    />
                  ) : null}
                  <span className="min-w-0 font-display text-xl leading-tight font-semibold break-words text-parchment group-hover:text-gold-soft">
                    {info?.name ?? `Campeão ${pick.championId}`}
                  </span>
                </span>
                <span className="mt-auto flex flex-wrap items-center justify-between gap-2">
                  <RateBar winRate={pick.winRate} games={pick.games} />
                  <span className="text-xs text-mist tabular-nums">{pick.games} jogos</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Esqueleto do mesmo tamanho, enquanto o banco responde. */
export function PatchHighlightsLoading() {
  return (
    <section aria-label="Carregando os melhores do patch" aria-busy="true">
      <div className="h-7 w-56 rounded bg-raised" />
      <ul className={highlightsGridClass}>
        {Array.from({ length: 5 }, (_, index) => (
          <li
            key={index}
            className={`${panelClass} h-36 motion-safe:animate-pulse ${index === 0 ? wideFirstClass : ""}`}
          />
        ))}
      </ul>
    </section>
  );
}
