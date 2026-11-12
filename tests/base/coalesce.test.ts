import { describe, expect, test } from "bun:test";
import { CoalescedTask } from "../../src/core/coalesce";

describe("CoalescedTask", () => {
  test("drains a pending request after a failed active task", async () => {
    let calls = 0;
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const task = new CoalescedTask(async () => {
      calls += 1;
      if (calls === 1) {
        await gate;
        throw new Error("read failed");
      }
    });

    const first = task.request();
    const pending = task.request();
    release!();
    await expect(first).rejects.toThrow("read failed");
    await expect(pending).rejects.toThrow("read failed");
    expect(calls).toBe(2);
  });
});
