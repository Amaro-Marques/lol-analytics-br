import { randomBytes } from "node:crypto";
import { Redis } from "ioredis";
import { afterEach, describe, expect, it } from "vitest";
import type { IngestJob } from "./ingestion/jobs";
import {
  createEnqueueMany,
  createIngestQueue,
  removeWithdrawnRegionSchedulers,
  scheduleAggregation,
  scheduleSeeds,
  type IngestQueue,
} from "./queue";

const REDIS_URL = process.env.REDIS_TEST_URL;
if (REDIS_URL === undefined || REDIS_URL === "") {
  throw new Error("REDIS_TEST_URL é obrigatória para os testes redis");
}
const redisUrl: string = REDIS_URL;

const connections: Redis[] = [];
const queues: IngestQueue[] = [];

function connect(): Redis {
  const redis = new Redis(redisUrl, { maxRetriesPerRequest: null });
  connections.push(redis);
  return redis;
}

async function openQueue(): Promise<IngestQueue> {
  const queue = createIngestQueue(connect(), `ingest-h6b-${randomBytes(4).toString("hex")}`);
  queues.push(queue);
  return queue;
}

afterEach(async () => {
  for (const queue of queues.splice(0)) {
    await queue.obliterate({ force: true });
    await queue.close();
  }
  for (const redis of connections.splice(0)) {
    await redis.quit();
  }
});

describe("fila em lote", () => {
  it("enfileira mais de 500 jobs sem perder nem repetir na quebra em blocos", async () => {
    const queue = await openQueue();
    const enqueueMany = createEnqueueMany(queue);
    const jobs: IngestJob[] = Array.from({ length: 501 }, (_, index) => ({
      name: "match-ids",
      data: { region: "br1", puuid: `p${index}`, depth: 0 },
    }));

    await enqueueMany(jobs);
    expect(await queue.getWaitingCount()).toBe(501);

    const waiting = await queue.getJobs(["waiting"]);
    const puuids = waiting.map((job) => {
      const data = job.data;
      if (data.name !== "match-ids") throw new Error("job inesperado");
      return data.data.puuid;
    });
    expect(new Set(puuids).size).toBe(501);
    expect(puuids.sort()).toEqual(Array.from({ length: 501 }, (_, index) => `p${index}`).sort());

    await enqueueMany(jobs);
    expect(await queue.getWaitingCount()).toBe(501);
  });

  it("addBulk com jobId repetido não duplica o trabalho", async () => {
    const queue = await openQueue();
    const enqueueMany = createEnqueueMany(queue);
    const job: IngestJob = {
      name: "match-ids",
      data: { region: "br1", puuid: "p1", depth: 0 },
    };

    await enqueueMany([job, job]);
    await enqueueMany([job]);

    expect(await queue.getWaitingCount()).toBe(1);
  });

  it("tira o agendador da região retirada e mantém o da região atual", async () => {
    const queue = await openQueue();
    const everyMs = 60 * 60 * 1000;
    await scheduleSeeds(queue, ["br1", "kr"], everyMs);
    await scheduleAggregation(queue, ["br1", "kr"], everyMs);
    const other: IngestJob = { name: "seed", data: { region: "kr" } };
    await queue.upsertJobScheduler(
      "other-kr",
      { every: everyMs },
      { name: other.name, data: other },
    );

    await removeWithdrawnRegionSchedulers(queue, new Set(["br1"]));

    const keys = (await queue.getJobSchedulers()).map((scheduler) => scheduler.key).sort();
    expect(keys).toEqual(["aggregate-br1", "other-kr", "seed-br1"]);
  });
});
