# infra-kv

Typed clients for the shared infra-kv Valkey instance, published as `@infra/kv`.
The instance backs two kinds of registries: dynamic runtime configuration
(defaults, invalidation, last-known-good) and live infra state (absent keys are
valid values). Both ride the same typed client, adapters, and PubSub
invalidation machinery.

The package has no singleton, implicit environment access, application logger
dependency, or telemetry dependency. Applications pass environment settings
and bridge the logger port at their composition boundary.

## Entrypoints

- `@infra/kv`: the base client, key/channel helpers, and the memory and
  Valkey adapters. Key definitions may omit `defaultValue`; an absent key then
  hydrates to `undefined` and its removal is a valid transition.
- `@infra/kv/runtime-config`: the runtime-config composition over the base
  client with the legacy `RuntimeConfig*` names, required defaults, the file
  backend, and the `RUNTIME_CONFIG_*` environment contract.
- `@infra/kv/runtime-config/react`: the browser store and provider for
  runtime-config registries.

The runtime-config wire format predates this package and is a live contract
with deployed ACL users, the ansible reconcile loop, and Go clients:
`runtime-config:<namespace>:<key>`, channel `runtime-config:<namespace>:changes`,
payload the key name. The golden test `tests/runtime-config/golden.test.ts`
pins these bytes; any change there is a migration, not a refactor.

## Base client

```ts
import { Type } from "@sinclair/typebox";
import { createKvClient, createValkeyAdapter } from "@infra/kv";

const listeners = createKvClient({
  adapter: createValkeyAdapter({
    url: dsn,
    prefix: "infra-kv",
    namespace: "stream-relay",
  }),
  keys: {
    listeners: { schema: Type.Integer() },
  },
  events: { name: "listeners" },
});

const handle = listeners.watch("listeners", ({ value, previousValue }) => {
  console.log({ value, previousValue });
});

await listeners.start();
const count = listeners.get("listeners"); // number | undefined
await handle.unwatch();
await listeners.close();
```

Keys with a `defaultValue` keep the config semantics: missing keys hydrate to
the validated default and the value type excludes `undefined`. Keys without
one keep the state semantics: absent hydrates to `undefined` and a backend
removal transitions the value back to `undefined`.

The Valkey adapter uses separate reader and subscriber connections,
resynchronizes after reconnect, and coalesces concurrent invalidations with a
final reread. Log lines carry the `events.name` noun (default `kv`).

## Runtime config

```ts
import { Type } from "@sinclair/typebox";
import {
  createFileAdapter,
  createRuntimeConfig,
} from "@infra/kv/runtime-config";

const runtime = createRuntimeConfig({
  adapter: createFileAdapter({ path: "./tmp/runtime-config.json" }),
  keys: {
    "maintenance-mode": {
      schema: Type.Boolean(),
      defaultValue: false,
    },
  },
});
await runtime.start();
const enabled = runtime.get("maintenance-mode"); // boolean
```

`watch` emits the hydrated value after `start`, then changed values only.
`start` subscribes before hydrating; initial failures reject with
`HYDRATE_FAILED` so applications never serve with an assumed configuration.
After hydration, refreshes retain the last known good value on connection,
read, document, or validation failures.

### Environment composition

`createRuntimeConfigFromEnv` combines adapter selection and typed client
creation from an explicit environment object:

- `RUNTIME_CONFIG_BACKEND=file|valkey`, defaulting to `file`.
- `RUNTIME_CONFIG_FILE`, defaulting to `./tmp/runtime-config.json`.
- `RUNTIME_CONFIG_VALKEY_DSN`, required for the Valkey backend.
- `RUNTIME_CONFIG_NAMESPACE`, required for the Valkey backend.

### Backends

Valkey storage contracts for namespace `2pm-web` and key `maintenance-mode`:

- Key: `runtime-config:2pm-web:maintenance-mode`
- Channel: `runtime-config:2pm-web:changes`
- Channel payload: `maintenance-mode`

Values are JSON text. Notifications contain only the key name; subscribers
reread the key rather than trusting published values. A writer updates state
and publishes atomically (`MULTI SET ... PUBLISH ... EXEC`). JSON strings need
literal quotes in `valkey-cli`, for example
`SET runtime-config:2pm-web:mail-lane '"mailpace"'`.

Application identities need read and subscribe access only. Writer identities
are separate, and ACL patterns scope each identity to its namespace.

The file backend watches the parent directory so atomic editor saves and
renames work. A missing initial file uses defaults; after a document loads, a
missing or invalid file retains its last known good values. It is for local
development, not production shared filesystems. `createMemoryAdapter` accepts
optional raw JSON values and adds `set(key, raw)` for tests; setting
`undefined` removes the key.

### React

`@infra/kv/runtime-config/react` creates a typed provider and hook:

```tsx
"use client";

import { createReactRuntimeConfig } from "@infra/kv/runtime-config/react";

const reactRuntime = createReactRuntimeConfig(keys);
export const RuntimeConfigProvider = reactRuntime.RuntimeConfigProvider;
export const useRuntimeConfig = reactRuntime.useRuntimeConfig;
```

A server component supplies public initial values and an SSE endpoint
(`/api/runtime-config` in 2pm-web). The provider owns one `EventSource`; SSE
messages are JSON objects of changed keys, unknown keys and invalid values are
ignored, and reconnects must receive a current snapshot from the endpoint.
The entrypoint has a React peer dependency and does not import the Node or
Valkey adapter entrypoints.

## Logging and errors

The optional logger port has `debug`, `info`, `warn`, and `error` methods with
structured fields and a message; the default is silent. Events cover connection
transitions, changed and invalid values, refresh failures, and watcher
failures. Raw values are never logged.

`KvError` exposes a machine-readable `code`; the runtime-config entrypoint
re-exports it as `RuntimeConfigError`. `get` before `start` throws
`NOT_STARTED`; operations after `close` throw `CLOSED`.

## Package layout

- `src/core/`: JSON decoding, TypeBox validation, snapshots, transitions, and
  refresh coalescing
- `src/adapters/`: raw-string storage and invalidation I/O only
- `src/client.ts`: lifecycle, refresh, watcher, and logging orchestration
- `src/events.ts`: event levels, messages, and the logging port
- `src/types.ts`: public contracts and inferred key/value types
- `src/runtime-config/`: the config composition, file backend, and React store

Adapters return raw JSON text and never own defaults, validation, watchers, or
last-known-good decisions.

## Development

```sh
bun install
bun test
bun run typecheck
bun run build
bun run format:check
```

Unit tests need no Valkey server. The Valkey integration suite runs when
`TEST_VALKEY_URL` is set against a disposable instance:

```sh
TEST_VALKEY_URL=valkey://127.0.0.1:6379 bun run test:valkey
```

CI on `develop` publishes an immutable `<next>-dev.<sha>` prerelease under the
`dev` npm dist-tag. CI on `main` additionally runs the integration suite with
an isolated Valkey container, then publishes a stable version to Gitea npm
with changelog, release commit, and tag.
