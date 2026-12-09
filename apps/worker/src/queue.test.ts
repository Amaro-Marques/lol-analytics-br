import { EventEmitter } from "node:events";
import type { Redis } from "ioredis";
import { describe, expect, it } from "vitest";
import { DEFAULT_INGEST_CONFIG } from "./config";
import { createIngestQueue, FAILED_KEEP_SECONDS } from "./queue";

describe("retenção de jobs falhos", () => {
  it("fica em 15 minutos, dentro da janela em que a coleta de ids se repete", () => {
    expect(FAILED_KEEP_SECONDS).toBe(15 * 60);
    expect(FAILED_KEEP_SECONDS * 1000).toBeLessThan(DEFAULT_INGEST_CONFIG.refreshAfterMs);
  });

  it("aplica removeOnFail nas opções dos jobs da fila", async () => {
    const connection = new EventEmitter() as EventEmitter & {
      status: string;
      options: Record<string, unknown>;
      connect: () => Promise<void>;
      disconnect: () => void;
      duplicate: () => unknown;
      defineCommand: () => void;
      info: () => Promise<string>;
      hset: () => Promise<number>;
      quit: () => Promise<string>;
    };
    connection.status = "ready";
    connection.options = {};
    connection.connect = async () => {};
    connection.disconnect = () => {};
    connection.duplicate = () => connection;
    connection.defineCommand = () => {};
    connection.info = async () => "redis_version:7.2.0\r\nmaxmemory_policy:noeviction\r\n";
    connection.hset = async () => 1;
    connection.quit = async () => "OK";

    const queue = createIngestQueue(connection as unknown as Redis);
    queue.on("error", () => {});
    try {
      expect(queue.defaultJobOptions.removeOnFail).toEqual({ age: FAILED_KEEP_SECONDS });
      expect(queue.opts.defaultJobOptions).toMatchObject({
        removeOnComplete: true,
        removeOnFail: { age: FAILED_KEEP_SECONDS },
      });
    } finally {
      await queue.close();
    }
  });
});
