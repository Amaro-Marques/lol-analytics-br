import { beforeEach, describe, expect, it, vi } from "vitest";

interface FakeRedis {
  status: string;
  get: ReturnType<typeof vi.fn>;
  set: ReturnType<typeof vi.fn>;
  listeners: Map<string, Set<() => void>>;
  once: (event: string, handler: () => void) => void;
  off: (event: string, handler: () => void) => void;
}

const { instances } = vi.hoisted(() => ({ instances: [] as FakeRedis[] }));

vi.mock("ioredis", () => ({
  Redis: class {
    status = "ready";
    listeners = new Map<string, Set<() => void>>();
    get = vi.fn<(key: string) => Promise<string | null>>(async () => null);
    set = vi.fn(async () => "OK");

    constructor() {
      instances.push(this as unknown as FakeRedis);
    }

    once(event: string, handler: () => void) {
      const handlers = this.listeners.get(event) ?? new Set();
      handlers.add(handler);
      this.listeners.set(event, handlers);
    }

    off(event: string, handler: () => void) {
      this.listeners.get(event)?.delete(handler);
    }
  },
}));

import { cached } from "./redis";

function redis(): FakeRedis {
  const client = instances[0];
  if (client === undefined) throw new Error("o cliente Redis não foi criado");
  return client;
}

describe("cached", () => {
  beforeEach(async () => {
    process.env.REDIS_URL = "redis://localhost:6379";
    vi.spyOn(console, "warn").mockImplementation(() => {});
    // A primeira chamada cria o cliente falso. As seguintes reaproveitam o mesmo.
    if (instances[0] === undefined) await cached("aquecimento", 1, async () => null);
    const client = redis();
    client.status = "ready";
    client.listeners.clear();
    client.get.mockReset();
    client.set.mockReset();
    client.get.mockResolvedValue(null);
    client.set.mockResolvedValue("OK");
  });

  it("devolve o valor guardado sem buscar de novo", async () => {
    redis().get.mockResolvedValueOnce(JSON.stringify({ n: 2 }));
    const load = vi.fn();

    await expect(cached("hit", 30, load)).resolves.toEqual({ n: 2 });

    expect(load).not.toHaveBeenCalled();
  });

  it("trata null guardado como valor, não como ausência", async () => {
    redis().get.mockResolvedValueOnce("null");
    const load = vi.fn();

    await expect(cached<null>("ausente", 10, load)).resolves.toBeNull();

    expect(load).not.toHaveBeenCalled();
  });

  it("busca de novo quando o JSON guardado está quebrado e substitui a entrada", async () => {
    const client = redis();
    client.get.mockResolvedValueOnce("{");
    const load = vi.fn(async () => ({ n: 1 }));

    await expect(cached("ruim", 30, load)).resolves.toEqual({ n: 1 });

    expect(load).toHaveBeenCalledOnce();
    expect(client.set).toHaveBeenCalledWith("ruim", JSON.stringify({ n: 1 }), "EX", 30);
  });

  it("carrega direto quando o Redis falha na leitura e na gravação", async () => {
    const client = redis();
    client.get.mockRejectedValueOnce(new Error("down"));
    client.set.mockRejectedValueOnce(new Error("down"));

    await expect(cached("erro", 10, async () => "ok")).resolves.toBe("ok");
  });

  it("não espera quando o Redis já está fora", async () => {
    const client = redis();
    client.status = "reconnecting";
    const started = Date.now();

    await expect(cached("fora", 10, async () => "direto")).resolves.toBe("direto");

    expect(Date.now() - started).toBeLessThan(300);
    expect(client.get).not.toHaveBeenCalled();
    expect(client.set).not.toHaveBeenCalled();
  });

  it("espera a primeira conexão e grava o que buscou", async () => {
    const client = redis();
    client.status = "connecting";
    const pending = cached("conectando", 15, async () => "valor");
    client.status = "ready";
    for (const handler of [...(client.listeners.get("ready") ?? [])]) handler();

    await expect(pending).resolves.toBe("valor");
    expect(client.set).toHaveBeenCalledWith("conectando", JSON.stringify("valor"), "EX", 15);
  });

  it("duas chamadas iguais ao mesmo tempo buscam uma vez só", async () => {
    let resolveLoad: (value: number) => void = () => {};
    const load = vi.fn(
      () =>
        new Promise<number>((resolve) => {
          resolveLoad = resolve;
        }),
    );

    const first = cached("igual", 10, load);
    const second = cached("igual", 10, load);
    await vi.waitFor(() => expect(load).toHaveBeenCalledOnce());
    resolveLoad(4);

    await expect(Promise.all([first, second])).resolves.toEqual([4, 4]);
  });

  it("sem REDIS_URL carrega direto", async () => {
    delete process.env.REDIS_URL;
    vi.resetModules();
    const { cached: fresh } = await import("./redis");

    await expect(fresh("sem-url", 10, async () => 7)).resolves.toBe(7);
  });
});
