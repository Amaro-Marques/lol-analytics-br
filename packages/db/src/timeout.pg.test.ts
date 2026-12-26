import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { createDb } from "./client";
import { withStatementTimeout } from "./timeout";

const url = process.env.PG_TEST_URL;
if (url === undefined || url === "") {
  throw new Error("PG_TEST_URL é obrigatória neste teste");
}

const connection = createDb(url, 1);

afterAll(async () => {
  await connection.close();
});

describe("withStatementTimeout", () => {
  it("corta consulta lenta e a conexão seguinte não herda o limite", async () => {
    const started = Date.now();
    let failure: unknown;
    try {
      await withStatementTimeout(connection.db, 200, async (tx) => {
        await tx.execute(sql`select pg_sleep(2)`);
      });
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(Error);
    const wrapped = failure as Error & { cause?: unknown };
    const detail = `${wrapped.message} ${wrapped.cause instanceof Error ? wrapped.cause.message : ""}`;
    expect(detail).toMatch(/statement timeout|canceling statement/i);
    expect(Date.now() - started).toBeLessThan(1_500);

    const shown = await connection.db.execute(sql`show statement_timeout`);
    const timeout = Array.isArray(shown)
      ? shown[0]?.statement_timeout
      : (shown as { rows?: { statement_timeout?: string }[] }).rows?.[0]?.statement_timeout;
    expect(timeout).toBe("0");

    const followStarted = Date.now();
    await connection.db.execute(sql`select pg_sleep(0.4)`);
    expect(Date.now() - followStarted).toBeGreaterThanOrEqual(350);
  });
});
