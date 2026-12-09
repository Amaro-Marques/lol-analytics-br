import { ENABLED_REGION_IDS, REGIONS } from "@lol/shared/regions";
import { fieldClass } from "./ui";

/**
 * Um select só, com o código (BR1) nas opções: a largura não cresce com "América do Norte".
 * A partir de sm, o código fica transparente e o nome da região selecionada aparece por cima.
 * `<option>` não troca de texto por breakpoint, e dois selects com o mesmo name iriam os dois no GET.
 */
export function BarRegionSelect({
  id,
  defaultRegion,
}: {
  readonly id: string;
  readonly defaultRegion: string;
}) {
  const rules = ENABLED_REGION_IDS.map(
    (regionId) =>
      `.region-field:has(option[value="${regionId}"]:checked) [data-region="${regionId}"]{display:flex}`,
  ).join("");

  return (
    <div className="region-field relative shrink-0">
      <style>{`@media (min-width:40rem){${rules}} .region-field option{color:#e6e9ef;background:#1a2130}`}</style>
      <select
        id={id}
        name="region"
        defaultValue={defaultRegion}
        aria-labelledby={`${id}-rotulo`}
        className={`${fieldClass} h-11 w-[5.25rem] px-2 text-base sm:h-9 sm:w-44 sm:text-sm sm:text-transparent`}
      >
        {ENABLED_REGION_IDS.map((regionId) => (
          <option key={regionId} value={regionId}>
            {regionId.toUpperCase()}
          </option>
        ))}
      </select>
      {ENABLED_REGION_IDS.map((regionId) => (
        <span
          key={regionId}
          aria-hidden="true"
          data-region={regionId}
          className="pointer-events-none absolute inset-y-0 right-6 left-0 hidden items-center truncate px-2 text-sm text-parchment"
        >
          {REGIONS[regionId].label}
        </span>
      ))}
    </div>
  );
}
