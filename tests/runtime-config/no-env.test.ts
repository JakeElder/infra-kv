import { describe, expect, test } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const sourceFiles = async (directory: string): Promise<string[]> => {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return sourceFiles(path);
      return entry.isFile() && entry.name.endsWith(".ts") ? [path] : [];
    }),
  );
  return files.flat();
};

describe("package composition boundary", () => {
  test("source modules do not read process env", async () => {
    const files = await sourceFiles(join(import.meta.dir, "../../src"));
    const offenders: string[] = [];
    for (const file of files) {
      if ((await readFile(file, "utf8")).includes("process.env")) {
        offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });
});
