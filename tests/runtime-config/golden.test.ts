import { describe, expect, test } from "bun:test";
import {
  runtimeConfigValkeyChannel,
  runtimeConfigValkeyKey,
} from "../../src/runtime-config";
import { kvChannel, kvKey } from "../../src";

/**
 * The runtime-config wire format is a live contract with the infra-kv ACL
 * users, ansible reconcile loop, and deployed Go clients; these exact bytes
 * must survive any refactor of this package.
 */
describe("golden wire format", () => {
  test("runtime-config keys and channels are byte-identical", () => {
    expect(runtimeConfigValkeyKey("2pm-web", "maintenance-mode")).toBe(
      "runtime-config:2pm-web:maintenance-mode",
    );
    expect(runtimeConfigValkeyChannel("infra-stream-relay")).toBe(
      "runtime-config:infra-stream-relay:changes",
    );
    expect(runtimeConfigValkeyKey("test", "upstream")).toBe(
      "runtime-config:test:upstream",
    );
  });

  test("base helpers compose the same shape for new prefixes", () => {
    expect(kvKey("runtime-config", "2pm-web", "maintenance-mode")).toBe(
      runtimeConfigValkeyKey("2pm-web", "maintenance-mode"),
    );
    expect(kvChannel("runtime-config", "infra-stream-relay")).toBe(
      runtimeConfigValkeyChannel("infra-stream-relay"),
    );
  });
});
