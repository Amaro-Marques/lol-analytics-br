import Image from "next/image";
import { ABILITY_KEYS, type AbilityInfo, type AbilityKey } from "@/lib/ddragon";
import {
  type BuildChoice,
  type ChampionSkills,
  formatPercent,
  metaWinRateTone,
  SKILL_SAMPLE_LEVEL,
} from "@/lib/meta-view";
import { TONE_TEXT } from "./status-style";

/** Q, W e E em dourado; o ultimate em claro, para os níveis 6, 11 e 16 saltarem na grade. */
const FILLED: Readonly<Record<AbilityKey, string>> = {
  Q: "bg-gold text-ink",
  W: "bg-gold text-ink",
  E: "bg-gold text-ink",
  R: "bg-parchment text-ink",
};

/**
 * Ordem de habilidades do campeão na posição: a prioridade de máximo de Q, W e E e, abaixo, o
 * caminho mais jogado nos primeiros níveis, numa grade de nível por habilidade. Vale para todas
 * as builds, porque vem de todas as partidas da posição que chegaram ao nível 13.
 */
export function SkillOrder({
  skills,
  abilities,
}: {
  readonly skills: ChampionSkills | null;
  readonly abilities: readonly AbilityInfo[];
}) {
  const path = skills?.paths[0];
  const [mainMax, otherMax] = skills?.maxOrders ?? [];
  const byKey = new Map(abilities.map((ability) => [ability.key, ability]));

  return (
    <section aria-labelledby="habilidades-titulo" className="min-w-0">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="habilidades-titulo" className="font-display text-lg font-semibold text-parchment">
          Habilidades
        </h3>
        {skills ? (
          <p className="text-xs text-mist">
            De {skills.games} {skills.games === 1 ? "partida" : "partidas"} na posição que chegaram
            ao nível {SKILL_SAMPLE_LEVEL}, com qualquer build
          </p>
        ) : null}
      </div>

      {skills === null || path === undefined || mainMax === undefined ? (
        <p className="text-sm text-mist">
          Sem ordem de habilidades registrada nesta posição. Ela aparece quando há partidas que
          chegaram ao nível {SKILL_SAMPLE_LEVEL}.
        </p>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <MaxOrder choice={mainMax} byKey={byKey} size={36} />
            <ChoiceStats choice={mainMax} label="das partidas" />
            {otherMax !== undefined && otherMax.pickRate >= 0.1 ? (
              <p className="flex items-center gap-2 text-xs text-mist">
                Também:
                <MaxOrder choice={otherMax} byKey={byKey} size={22} />
                <span className="tabular-nums">{formatPercent(otherMax.pickRate)}</span>
              </p>
            ) : null}
          </div>

          <div>
            <div className="-mx-1 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
              <table className="border-separate border-spacing-1 text-xs">
                <caption className="sr-only">
                  Caminho mais jogado: a habilidade que recebe ponto em cada nível, do 1 ao{" "}
                  {path.value.length}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">
                      <span className="sr-only">Habilidade</span>
                    </th>
                    {path.value.map((_, index) => (
                      <th
                        key={index}
                        scope="col"
                        className="w-6 text-center font-normal text-mist tabular-nums sm:w-7"
                      >
                        {index + 1}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ABILITY_KEYS.map((key, slotIndex) => {
                    const ability = byKey.get(key);
                    return (
                      <tr key={key}>
                        <th scope="row" className="pr-2 text-left font-normal">
                          <span className="flex items-center gap-2">
                            <AbilityIcon ability={ability} abilityKey={key} size={24} />
                            <span className="hidden max-w-36 truncate text-parchment sm:inline">
                              {ability?.name ?? key}
                            </span>
                            <span className="sr-only sm:hidden">{ability?.name ?? key}</span>
                          </span>
                        </th>
                        {path.value.map((slot, index) => {
                          const filled = slot === slotIndex + 1;
                          return (
                            <td
                              key={index}
                              className={`h-6 rounded text-center font-semibold sm:h-7 ${
                                filled ? FILLED[key] : "bg-ink/60"
                              }`}
                            >
                              {filled ? key : null}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-mist">
              Caminho mais jogado: <ChoiceStats choice={path} label="das partidas" inline />
            </p>
          </div>
        </div>
      )}
    </section>
  );
}

/** Q, W e E na ordem de máximo, como ícones com a tecla. */
function MaxOrder({
  choice,
  byKey,
  size,
}: {
  readonly choice: BuildChoice<readonly number[]>;
  readonly byKey: ReadonlyMap<AbilityKey, AbilityInfo>;
  readonly size: number;
}) {
  const keys = choice.value.flatMap((slot) => {
    const key = ABILITY_KEYS[slot - 1];
    return key === undefined ? [] : [key];
  });
  return (
    <span className="flex items-center gap-1.5">
      <span className="sr-only">Prioridade de máximo: {keys.join(", depois ")}.</span>
      {keys.map((key, index) => (
        <span key={key} aria-hidden="true" className="flex items-center gap-1.5">
          {index > 0 ? <span className="text-mist">›</span> : null}
          <span className="relative">
            <AbilityIcon ability={byKey.get(key)} abilityKey={key} size={size} />
            <span className="absolute -right-1 -bottom-1 rounded bg-ink px-1 text-[0.625rem] leading-tight font-bold text-gold-soft">
              {key}
            </span>
          </span>
        </span>
      ))}
    </span>
  );
}

function ChoiceStats({
  choice,
  label,
  inline = false,
}: {
  readonly choice: BuildChoice<readonly number[]>;
  readonly label: string;
  readonly inline?: boolean;
}) {
  const tone = metaWinRateTone(choice.winRate, choice.games);
  const Tag = inline ? "span" : "p";
  return (
    <Tag className={`tabular-nums ${inline ? "" : "text-sm text-mist"}`}>
      <span className="font-semibold text-parchment">{formatPercent(choice.pickRate)}</span> {label}
      , <span className={`font-semibold ${TONE_TEXT[tone]}`}>{formatPercent(choice.winRate)}</span>{" "}
      de vitórias
    </Tag>
  );
}

function AbilityIcon({
  ability,
  abilityKey,
  size,
}: {
  readonly ability: AbilityInfo | undefined;
  readonly abilityKey: AbilityKey;
  readonly size: number;
}) {
  if (ability === undefined) {
    return (
      <span
        aria-hidden="true"
        style={{ width: size, height: size }}
        className="flex shrink-0 items-center justify-center rounded-md border border-line bg-raised text-xs font-bold text-parchment"
      >
        {abilityKey}
      </span>
    );
  }
  return (
    <Image
      src={ability.icon}
      alt=""
      title={ability.name}
      width={size}
      height={size}
      className="shrink-0 rounded-md border border-line bg-ink"
    />
  );
}
