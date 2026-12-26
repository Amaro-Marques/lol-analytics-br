import { beforeEach, describe, expect, it, vi } from "vitest";

interface FakeRedis {
  status: string;
  get: ReturnType<typeof vi.fn>;
  set: ReturnType<typeof vi.fn>;
  pttl: ReturnType<typeof vi.fn>;
  eval: ReturnType<typeof vi.fn>;
  listeners: Map<string, Set<(error?: unknown) => void>>;
  once: (event: string, handler: (error?: unknown) => void) => void;
  on: (event: string, handler: (error?: unknown) => void) => void;
  off: (event: string, handler: (error?: unknown) => void) => void;
  emit: (event: string, error?: unknown) => void;
}

const { instances } = vi.hoisted(() => ({ instances: [] as FakeRedis[] }));

vi.mock("ioredis", () => ({
  Redis: class {
    status = "ready";
    listeners = new Map<string, Set<(error?: unknown) => void>>();
    get = vi.fn<(key: string) => Promise<string | null>>(async () => null);
    set = vi.fn(async () => "OK");
    pttl = vi.fn(async () => -2);
    eval = vi.fn(async () => [1, 0]);

    constructor() {
      instances.push(this as unknown as FakeRedis);
    }

    once(event: string, handler: (error?: unknown) => void) {
      this.on(event, handler);
    }

    on(event: string, handler: (error?: unknown) => void) {
      const handlers = this.listeners.get(event) ?? new Set();
      handlers.add(handler);
      this.listeners.set(event, handlers);
    }

    off(event: string, handler: (error?: unknown) => void) {
      this.listeners.get(event)?.delete(handler);
    }

    emit(event: string, error?: unknown) {
      for (const handler of [...(this.listeners.get(event) ?? [])]) handler(error);
    }
  },
}));

import {
  CacheUnavailableError,
  cached,
  claimInterval,
  evalVisitorScript,
  readCache,
  resetRedisWarningsForTests,
  writeCache,
} from "./redis";

function redis(): FakeRedis {
  const client = instances[0];
  if (client === undefined) throw new Error("o cliente Redis não foi criado");
  return client;
}

describe("cached", () => {
  beforeEach(async () => {
    process.env.REDIS_URL = "redis://localhost:6379";
    vi.spyOn(console, "warn").mockImplementation(() => {});
    resetRedisWarningsForTests();
    // A primeira chamada cria o cliente falso. As seguintes reaproveitam o mesmo.
    if (instances[0] === undefined) await cached("aquecimento", 1, async () => null);
    const client = redis();
    client.status = "ready";
    client.get.mockReset();
    client.set.mockReset();
    client.pttl.mockReset();
    client.eval.mockReset();
    client.get.mockResolvedValue(null);
    client.set.mockResolvedValue("OK");
    client.eval.mockResolvedValue([1, 0]);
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

  it("com o Redis fora, usa o carregamento alternativo e não grava", async () => {
    const client = redis();
    client.status = "reconnecting";
    const load = vi.fn(async () => "com redis");

    await expect(cached("fora-alt", 10, load, async () => "sem redis")).resolves.toBe("sem redis");

    expect(load).not.toHaveBeenCalled();
    expect(client.set).not.toHaveBeenCalled();
  });

  it("com erro na leitura, usa o carregamento alternativo e não grava", async () => {
    const client = redis();
    client.get.mockRejectedValueOnce(new Error("down"));
    const load = vi.fn(async () => "com redis");

    await expect(cached("erro-alt", 10, load, async () => "sem redis")).resolves.toBe("sem redis");

    expect(load).not.toHaveBeenCalled();
    expect(client.set).not.toHaveBeenCalled();
  });

  it("com o Redis de pé, não usa o carregamento alternativo", async () => {
    const fallback = vi.fn(async () => "sem redis");

    await expect(cached("de-pe", 10, async () => "com redis", fallback)).resolves.toBe("com redis");

    expect(fallback).not.toHaveBeenCalled();
    expect(redis().set).toHaveBeenCalledWith("de-pe", JSON.stringify("com redis"), "EX", 10);
  });

  it("readCache devolve o guardado, e nada quando não há valor ou o Redis falha", async () => {
    const client = redis();
    client.get.mockResolvedValueOnce(JSON.stringify({ n: 3 }));
    await expect(readCache("k")).resolves.toEqual({ n: 3 });
    await expect(readCache("k")).resolves.toBeUndefined();
    client.get.mockRejectedValueOnce(new Error("down"));
    await expect(readCache("k")).resolves.toBeUndefined();
  });

  it("claimInterval reserva de forma atômica e informa quanto falta a quem perde", async () => {
    const client = redis();
    await expect(claimInterval("trava", 120)).resolves.toEqual({ claimed: true });
    expect(client.set).toHaveBeenCalledWith("trava", "1", "EX", 120, "NX");

    client.set.mockResolvedValueOnce(null);
    client.pttl.mockResolvedValueOnce(45_000);
    await expect(claimInterval("trava", 120)).resolves.toEqual({ claimed: false, waitMs: 45_000 });
  });

  it("escrita e reserva lançam CacheUnavailableError com o Redis fora ou com erro", async () => {
    const client = redis();
    client.set.mockRejectedValue(new Error("down"));
    await expect(writeCache("k", 10, 1)).rejects.toBeInstanceOf(CacheUnavailableError);
    await expect(claimInterval("k", 10)).rejects.toBeInstanceOf(CacheUnavailableError);

    client.status = "reconnecting";
    await expect(writeCache("k", 10, 1)).rejects.toBeInstanceOf(CacheUnavailableError);
    await expect(claimInterval("k", 10)).rejects.toBeInstanceOf(CacheUnavailableError);
  });

  it("várias falhas seguidas do Redis geram um aviso, e outra queda depois de voltar gera outro", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const client = redis();
    warn.mockClear();

    const refused = Object.assign(new Error("connect ECONNREFUSED redis://localhost:6379"), {
      code: "ECONNREFUSED",
    });
    client.emit("error", refused);
    client.emit("error", refused);
    client.emit("error", refused);
    expect(
      warn.mock.calls.filter((call) => String(call[0]).includes("Redis indisponível")),
    ).toHaveLength(1);
    expect(warn).toHaveBeenCalledWith("Redis indisponível; a página segue sem cache", {
      code: "ECONNREFUSED",
    });
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(
      /redis:\/\/|localhost:6379|ECONNREFUSED redis/,
    );

    client.emit("ready");
    client.emit("error", refused);
    expect(
      warn.mock.calls.filter((call) => String(call[0]).includes("Redis indisponível")),
    ).toHaveLength(2);
  });

  it("dez falhas seguidas geram um aviso por operação, sem a chave nem o objeto, e voltam depois de 1 minuto", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const client = redis();
    warn.mockClear();
    resetRedisWarningsForTests();

    const playerKey = "profile:v4:br1:NomeJogador#BR1";
    const capKey = "visitor-cap:v1:profile:abcd1234";
    const refused = Object.assign(new Error(`READONLY ${playerKey}`), { code: "READONLY" });

    client.get.mockRejectedValue(refused);
    client.set.mockRejectedValue(refused);
    client.eval.mockRejectedValue(refused);

    for (let i = 0; i < 10; i += 1) {
      await cached(playerKey, 10, async () => "ok");
      await readCache(playerKey);
      await writeCache(playerKey, 10, { n: 1 }).catch(() => undefined);
      await evalVisitorScript("return 1", [capKey], []);
    }

    const operationWarns = warn.mock.calls.filter((call) =>
      /leitura do cache|gravação do cache|teto por visitante/.test(String(call[0])),
    );
    expect(operationWarns).toHaveLength(3);
    expect(warn).toHaveBeenCalledWith("Redis indisponível na leitura do cache", {
      family: "profile",
      code: "READONLY",
    });
    expect(warn).toHaveBeenCalledWith("Redis indisponível na gravação do cache", {
      family: "profile",
      code: "READONLY",
    });
    expect(warn).toHaveBeenCalledWith("Redis indisponível no teto por visitante", {
      family: "visitor-cap",
      code: "READONLY",
    });
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(
      /NomeJogador|BR1|profile:v4|visitor-cap:v1/,
    );

    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 60_000);
    warn.mockClear();
    await readCache(playerKey);
    await writeCache(playerKey, 10, { n: 1 }).catch(() => undefined);
    await evalVisitorScript("return 1", [capKey], []);
    expect(
      warn.mock.calls.filter((call) =>
        /leitura do cache|gravação do cache|teto por visitante/.test(String(call[0])),
      ),
    ).toHaveLength(3);
    vi.useRealTimers();
  });

  it("JSON inválido avisa só a família da chave", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const client = redis();
    warn.mockClear();
    resetRedisWarningsForTests();
    client.get.mockResolvedValueOnce("{");

    await cached("profile:v4:br1:NomeJogador#BR1", 10, async () => ({ n: 1 }));

    expect(warn).toHaveBeenCalledWith("Cache Redis com JSON inválido; buscando de novo", {
      family: "profile",
    });
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/NomeJogador|BR1|profile:v4/);
  });

  it("sem REDIS_URL carrega direto", async () => {
    delete process.env.REDIS_URL;
    vi.resetModules();
    const { cached: fresh } = await import("./redis");

    await expect(fresh("sem-url", 10, async () => 7)).resolves.toBe(7);
  });
});
