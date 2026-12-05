import type { RegionId } from "@lol/shared/regions";

/** Trabalhos da ingestão. Cada um é um passo do pipeline: semente, ids e partida. */
export type IngestJob =
  | { readonly name: "seed"; readonly data: { readonly region: RegionId } }
  | {
      readonly name: "match-ids";
      readonly data: { readonly region: RegionId; readonly puuid: string; readonly depth: number };
    }
  | {
      readonly name: "match";
      readonly data: {
        readonly region: RegionId;
        readonly matchId: string;
        readonly depth: number;
      };
    };

/**
 * Chave que impede enfileirar o mesmo trabalho duas vezes enquanto ele ainda está na fila.
 * A semente não tem chave: o agendador a dispara periodicamente.
 *
 * Separador `|`: o BullMQ recusa `:` em jobId, exceto no formato legado de repetição (ver
 * docs/DECISIONS.md, 015).
 */
export function jobIdFor(job: IngestJob): string | undefined {
  switch (job.name) {
    case "seed":
      return undefined;
    case "match-ids":
      return `match-ids|${job.data.region}|${job.data.puuid}`;
    case "match":
      return `match|${job.data.region}|${job.data.matchId}`;
  }
}
