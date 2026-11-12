import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, unlink, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Type } from "@sinclair/typebox";
import {
  createFileAdapter,
  createRuntimeConfig,
} from "../../src/runtime-config";
import { eventually, testLogger } from "../helpers";

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map((path) => rm(path, { recursive: true, force: true })),
  );
});

const fixture = async () => {
  const directory = await mkdtemp(join(tmpdir(), "runtime-config-"));
  directories.push(directory);
  return { directory, path: join(directory, "runtime-config.json") };
};

const writeAtomic = async (path: string, contents: string): Promise<void> => {
  const temporary = `${path}.next`;
  await writeFile(temporary, contents);
  await rename(temporary, path);
};

const keys = {
  "maintenance-mode": { schema: Type.Boolean(), defaultValue: false },
};

describe("file adapter", () => {
  test("uses defaults for a missing initial file", async () => {
    const { path } = await fixture();
    const client = createRuntimeConfig({
      adapter: createFileAdapter({ path }),
      keys,
    });
    await client.start();
    expect(client.get("maintenance-mode")).toBe(false);
    await client.close();
  });

  test("reloads atomically replaced files and retains invalid last state", async () => {
    const { path } = await fixture();
    await writeFile(path, JSON.stringify({ "maintenance-mode": true }));
    const { log, records } = testLogger();
    const client = createRuntimeConfig({
      adapter: createFileAdapter({ path, debounceMs: 5 }),
      keys,
      log,
    });
    await client.start();
    expect(client.get("maintenance-mode")).toBe(true);

    await writeAtomic(path, JSON.stringify({ "maintenance-mode": false }));
    await eventually(() => expect(client.get("maintenance-mode")).toBe(false));

    await writeAtomic(path, "{invalid");
    await eventually(() =>
      expect(
        records.some((record) => record.message.includes("refresh failed")),
      ).toBe(true),
    );
    expect(client.get("maintenance-mode")).toBe(false);
    expect(JSON.stringify(records)).not.toContain("{invalid");

    await writeAtomic(path, JSON.stringify({ "maintenance-mode": true }));
    await eventually(() => expect(client.get("maintenance-mode")).toBe(true));
    await client.close();
  });

  test("retains the last document when the file temporarily disappears", async () => {
    const { path } = await fixture();
    await writeFile(path, JSON.stringify({ "maintenance-mode": true }));
    const { log, records } = testLogger();
    const client = createRuntimeConfig({
      adapter: createFileAdapter({ path, debounceMs: 5 }),
      keys,
      log,
    });
    await client.start();

    await unlink(path);
    await eventually(() =>
      expect(
        records.some((record) => record.message.includes("refresh failed")),
      ).toBe(true),
    );
    expect(client.get("maintenance-mode")).toBe(true);
    await client.close();
  });
});
