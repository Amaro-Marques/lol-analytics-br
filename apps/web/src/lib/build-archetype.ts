import type { ItemTraits } from "./ddragon";

export type BuildArchetypeId =
  | "cura-escudo"
  | "tanque"
  | "bruiser"
  | "hibrida"
  | "ap-vida"
  | "ap"
  | "critico"
  | "letalidade"
  | "ad";

/** Tipo da build e o motivo, para a etiqueta e a dica dela. */
export interface BuildArchetype {
  readonly id: BuildArchetypeId;
  readonly label: string;
  /** O que nos itens (e na runa) levou ao tipo, em linguagem de jogador. */
  readonly reason: string;
}

/** Runas principais que protegem aliados: Invocação: Aery (8214) e Guardião (8465). */
const PROTECTIVE_KEYSTONES: ReadonlySet<number> = new Set([8214, 8465]);

const ARCHETYPES: Readonly<Record<BuildArchetypeId, Omit<BuildArchetype, "id">>> = {
  "cura-escudo": {
    label: "Cura e escudo",
    reason: "runa que protege aliados e itens com regeneração de mana",
  },
  tanque: { label: "Tanque", reason: "vida e resistências, sem dano" },
  bruiser: { label: "Bruiser", reason: "dano físico com vida ou resistências" },
  hibrida: { label: "Híbrida", reason: "dano físico e mágico" },
  "ap-vida": { label: "AP com vida", reason: "poder de habilidade com vida" },
  ap: { label: "AP", reason: "poder de habilidade" },
  critico: { label: "Crítico", reason: "dano físico com acerto crítico" },
  letalidade: { label: "Letalidade", reason: "dano físico com letalidade" },
  ad: { label: "AD", reason: "dano físico" },
};

/**
 * Tipo da build pela runa principal e pelos dois itens dela. É uma estimativa pelos atributos dos
 * itens no Data Dragon: um item híbrido pode puxar para o lado errado. Sem dados dos itens, null.
 *
 * `championTags` são as classes do campeão no Data Dragon. Atirador com item de vida (Ezreal com
 * Força da Trindade) não vira bruiser: a vida do item não muda o papel dele.
 */
export function buildArchetype(
  keystone: number,
  items: readonly (ItemTraits | undefined)[],
  championTags: readonly string[] = [],
): BuildArchetype | null {
  const known = items.filter((traits): traits is ItemTraits => traits !== undefined);
  if (known.length === 0) return null;

  const any = (trait: keyof ItemTraits) => known.some((traits) => traits[trait]);
  const physical = any("physical");
  const magic = any("magic");
  const defense = any("health") || any("armor") || any("magicResist");

  const id = ((): BuildArchetypeId | null => {
    if (PROTECTIVE_KEYSTONES.has(keystone) && any("manaRegen") && !physical) return "cura-escudo";
    if (physical && magic) return "hibrida";
    if (physical) {
      if (defense && !championTags.includes("Marksman")) return "bruiser";
      if (any("crit")) return "critico";
      if (any("lethality")) return "letalidade";
      return "ad";
    }
    if (magic) return any("health") ? "ap-vida" : "ap";
    return defense ? "tanque" : null;
  })();
  return id === null ? null : { id, ...ARCHETYPES[id] };
}
