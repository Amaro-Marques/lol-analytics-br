import type { RegionId } from "@lol/shared/regions";

/** Trabalhos do worker: passos da ingestão (semente, ids e partida) e a agregação de uma região. */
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
    }
  | { readonly name: "aggregate"; readonly data: { readonly region: RegionId } };

/**
 * Chave que impede enfileirar o mesmo trabalho duas vezes enquanto ele ainda está na fila.
 * A semente não tem chave: o agendador a dispara periodicamente.
 *
 * Separador `|`: o BullMQ recusa `:` em jobId, exceto no formato legado de repetição (ver
 * docs/DECISIONS.md, 016). A coleta de ids inclui a profundidade (029): o mesmo jogador em
 * outro nível é outro trabalho. A partida não inclui, porque o detalhe é o mesmo em qualquer
 * nível e a deduplicação evita buscá-lo duas vezes.
 */
export function jobIdFor(job: IngestJob): string | undefined {
  switch (job.name) {
    case "seed":
      return undefined;
    case "match-ids":
      return `match-ids|${job.data.region}|${job.data.puuid}|${job.data.depth}`;
    case "match":
      return `match|${job.data.region}|${job.data.matchId}`;
    case "aggregate":
      return `aggregate|${job.data.region}`;
  }
}
