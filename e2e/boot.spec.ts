import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const root = fileURLToPath(new URL("..", import.meta.url));
const nextBin = path.join(root, "apps/web/node_modules/next/dist/bin/next");
const bootTimeoutMs = 30_000;

/** Porta que o sistema diz estar livre agora. Uma fixa podia estar ocupada por outro processo. */
function freePort(): Promise<string> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => {
        if (address !== null && typeof address === "object") resolve(String(address.port));
        else reject(new Error("sem porta livre"));
      });
    });
  });
}

function stopChild(child: ChildProcess): void {
  if (child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  child.kill();
}

test("next start encerra quando INGEST_REGIONS é inválida", async () => {
  const child = spawn(
    process.execPath,
    [nextBin, "start", "--hostname", "127.0.0.1", "--port", await freePort()],
    {
      cwd: path.join(root, "apps/web"),
      env: {
        ...process.env,
        INGEST_REGIONS: "oc1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  let output = "";
  child.stdout?.on("data", (chunk: Buffer | string) => {
    output += chunk.toString();
  });
  child.stderr?.on("data", (chunk: Buffer | string) => {
    output += chunk.toString();
  });

  try {
    const exitCode = await new Promise<number | null>((resolve, reject) => {
      const timer = setTimeout(() => {
        stopChild(child);
        reject(new Error(`next start não encerrou em ${bootTimeoutMs} ms. Saída:\n${output}`));
      }, bootTimeoutMs);

      child.on("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.on("exit", (code) => {
        clearTimeout(timer);
        resolve(code);
      });
    });

    expect(exitCode).toBe(1);
    expect(output).toMatch(/INGEST_REGIONS/);
    const apiKey = process.env.RIOT_API_KEY;
    if (apiKey) {
      expect(output).not.toContain(apiKey);
    }
  } finally {
    stopChild(child);
  }
});

test("next start encerra quando E2E=1 e VERCEL=1", async () => {
  const child = spawn(
    process.execPath,
    [nextBin, "start", "--hostname", "127.0.0.1", "--port", await freePort()],
    {
      cwd: path.join(root, "apps/web"),
      env: {
        ...process.env,
        E2E: "1",
        VERCEL: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  let output = "";
  child.stdout?.on("data", (chunk: Buffer | string) => {
    output += chunk.toString();
  });
  child.stderr?.on("data", (chunk: Buffer | string) => {
    output += chunk.toString();
  });

  try {
    const exitCode = await new Promise<number | null>((resolve, reject) => {
      const timer = setTimeout(() => {
        stopChild(child);
        reject(new Error(`next start não encerrou em ${bootTimeoutMs} ms. Saída:\n${output}`));
      }, bootTimeoutMs);

      child.on("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.on("exit", (code) => {
        clearTimeout(timer);
        resolve(code);
      });
    });

    expect(exitCode).toBe(1);
    expect(output).toMatch(/E2E/);
    expect(output).toMatch(/VERCEL/);
    const apiKey = process.env.RIOT_API_KEY;
    if (apiKey) {
      expect(output).not.toContain(apiKey);
    }
  } finally {
    stopChild(child);
  }
});
