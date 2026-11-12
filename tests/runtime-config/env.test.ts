import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Type } from "@sinclair/typebox";
import {
  createRuntimeConfigAdapterFromEnv,
  createRuntimeConfigFromEnv,
} from "../../src/runtime-config";

const keys = {
  "maintenance-mode": { schema: Type.Boolean(), defaultValue: false },
};

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map((path) => rm(path, { recursive: true, force: true })),
  );
});

describe("environment composition", () => {
  test("creates and hydrates a file-backed client", async () => {
    const directory = await mkdtemp(join(tmpdir(), "runtime-config-env-"));
    directories.push(directory);
    const path = join(directory, "runtime-config.json");
    await writeFile(path, JSON.stringify({ "maintenance-mode": true }));
    const client = createRuntimeConfigFromEnv({
      env: { RUNTIME_CONFIG_BACKEND: "file", RUNTIME_CONFIG_FILE: path },
      keys,
    });
    await client.start();
    expect(client.get("maintenance-mode")).toBe(true);
    await client.close();
  });

  test("requires Valkey settings only for the Valkey backend", () => {
    expect(() =>
      createRuntimeConfigAdapterFromEnv({
        RUNTIME_CONFIG_BACKEND: "valkey",
        RUNTIME_CONFIG_NAMESPACE: "2pm-web",
      }),
    ).toThrow("RUNTIME_CONFIG_VALKEY_DSN is required");
    expect(() =>
      createRuntimeConfigAdapterFromEnv({
        RUNTIME_CONFIG_BACKEND: "valkey",
        RUNTIME_CONFIG_VALKEY_DSN: "valkey://localhost:6379",
      }),
    ).toThrow("RUNTIME_CONFIG_NAMESPACE is required");
    expect(() =>
      createRuntimeConfigAdapterFromEnv({
        RUNTIME_CONFIG_BACKEND: "file",
        RUNTIME_CONFIG_FILE: "./unused.json",
      }),
    ).not.toThrow();
  });

  test("rejects an unknown backend", () => {
    expect(() =>
      createRuntimeConfigAdapterFromEnv({ RUNTIME_CONFIG_BACKEND: "other" }),
    ).toThrow("RUNTIME_CONFIG_BACKEND must be file or valkey");
  });
});
