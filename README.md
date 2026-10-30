# infra-runtime-config

Typed runtime configuration for Bun and Node applications, published as
`@infra/runtime-config`. Valkey holds current values and PubSub delivers change
invalidations. File and memory backends provide the same client contract for
local development and tests.

The package has no singleton, implicit environment access, application logger
dependency, or telemetry dependency. Applications pass environment settings
and bridge the logger port at their composition boundary.

## Client

```ts
import { Type } from "@sinclair/typebox";
import { createFileAdapter, createRuntimeConfig } from "@infra/runtime-config";

const runtime = createRuntimeConfig({
  adapter: createFileAdapter({ path: "./tmp/runtime-config.json" }),
  keys: {
    "maintenance-mode": {
      schema: Type.Boolean(),
      defaultValue: false,
    },
  },
});

const handle = runtime.watch("maintenance-mode", ({ value, previousValue }) => {
  console.log({ value, previousValue });
});

await runtime.start();
const enabled = runtime.get("maintenance-mode"); // boolean
const snapshot = runtime.get(); // complete typed snapshot

await handle.unwatch();
await runtime.close();
```

`watch` emits the hydrated value after `start`, then changed values only.
Register watchers before or after `start`. Callback failures are logged and do
not interrupt other watchers or refreshes. `unwatch` and `close` are idempotent
and non-throwing.

Values returned by `get` and watchers are snapshots. Calling `get()` without a
key returns the complete registry snapshot. Mutation does not alter stored
configuration or future comparisons.

`start` subscribes before hydrating all keys. Initial connection, read, document,
or value failures reject with `HYDRATE_FAILED`; applications must not start
serving with an assumed configuration. A missing key or missing initial file
uses its validated default.

After successful hydration, refreshes retain the last known good value on
connection, read, document, or validation failures. Reconnection performs a
full resynchronization. Concurrent invalidations for one key coalesce, with a
final reread when an invalidation arrives during an active read.

## Environment composition

`createRuntimeConfigFromEnv` combines adapter selection and typed client
creation. The environment object is explicit, so construction remains testable
and no module reads global environment state:

```ts
import { createRuntimeConfigFromEnv } from "@infra/runtime-config";

const runtime = createRuntimeConfigFromEnv({
  env: process.env,
  keys,
});
await runtime.start();
```

Supported settings are:

- `RUNTIME_CONFIG_BACKEND=file|valkey`, defaulting to `file`.
- `RUNTIME_CONFIG_FILE`, defaulting to `./tmp/runtime-config.json`.
- `RUNTIME_CONFIG_VALKEY_DSN`, required for the Valkey backend.
- `RUNTIME_CONFIG_NAMESPACE`, required for the Valkey backend.

`createRuntimeConfigAdapterFromEnv` is also exported for applications that
need to separate adapter selection from client creation.

## Backends

### Valkey

```ts
const runtime = createRuntimeConfig({
  adapter: createValkeyAdapter({
    url: valkeyUrl,
    namespace: "2pm-web",
  }),
  keys,
});
await runtime.start();
```

The adapter uses the `iovalkey` client. DSNs use the `valkey://` scheme, or
`valkeys://` for TLS. For namespace `2pm-web` and key `maintenance-mode`, the
storage contracts are:

- Key: `runtime-config:2pm-web:maintenance-mode`
- Channel: `runtime-config:2pm-web:changes`
- Channel payload: `maintenance-mode`

Values are JSON text. Notifications contain only the key name; subscribers
reread the key rather than trusting published values. The adapter uses separate
reader and subscriber connections and resynchronizes after reconnect.

A writer updates state and publishes the invalidation atomically:

```text
MULTI
SET runtime-config:2pm-web:maintenance-mode true
PUBLISH runtime-config:2pm-web:changes maintenance-mode
EXEC
```

JSON strings need literal quotes in `valkey-cli`, for example
`SET runtime-config:2pm-web:mail-lane '"mailpace"'`.

Application identities need read and subscribe access only. Writer identities
are separate. Key and channel ACL patterns should be scoped to the application
namespace.

### File

```sh
RUNTIME_CONFIG_BACKEND=file
RUNTIME_CONFIG_FILE=./tmp/runtime-config.json
```

The application passes those settings to the composition helper or selects
`createFileAdapter` directly. The file contains one object keyed by logical
configuration name:

```json
{
  "maintenance-mode": false
}
```

The adapter watches the parent directory so atomic editor saves and renames
work. Duplicate events are debounced and every change rereads the document. A
missing initial file uses defaults. After a document has loaded, a missing or
invalid file retains its last known good values.

This backend is for local development, not production shared filesystems.

### Memory

`createMemoryAdapter` accepts optional raw JSON values and adds `set(key, raw)`
for tests. Setting `undefined` removes the key and returns it to its default on
the next refresh. Validation and watcher behavior remain in the same core used
by the Valkey and file backends.

## React

`@infra/runtime-config/react` creates a typed provider and hook from the same
application-owned key definitions:

```tsx
"use client";

import { createReactRuntimeConfig } from "@infra/runtime-config/react";

const reactRuntime = createReactRuntimeConfig(keys);
export const RuntimeConfigProvider = reactRuntime.RuntimeConfigProvider;
export const useRuntimeConfig = reactRuntime.useRuntimeConfig;
```

Use explicit exports rather than destructured exports so RSC tooling can
recognize the client references. A server component supplies public initial
values and an SSE endpoint:

```tsx
<RuntimeConfigProvider
  initialValues={runtime.get()}
  endpoint="/api/runtime-config"
>
  <MaintenanceModeValue />
</RuntimeConfigProvider>
```

A client component reads one value or the complete typed snapshot:

```tsx
const enabled = useRuntimeConfig("maintenance-mode");
const { "maintenance-mode": maintenance } = useRuntimeConfig();
```

The provider owns one `EventSource`. SSE messages are JSON objects containing
one or more changed key values, for example
`{"maintenance-mode":true}`. Unknown keys and invalid values are ignored,
retaining the last known good browser state. Reconnects must receive a current
snapshot from the application endpoint. Only expose public values through the
provider and endpoint. The endpoint must remain available while maintenance
mode is enabled so clients can observe recovery.

The React entrypoint has a React peer dependency and does not import the Node
or Valkey adapter entrypoint.

## Logging and errors

The optional logger port has `debug`, `info`, `warn`, and `error` methods with
structured fields and a message. The default logger is silent. Events cover
connection transitions, changed and invalid values, refresh failures, and
watcher failures. Raw configuration values are never logged.

`RuntimeConfigError` exposes a machine-readable `code`. `get` before `start`
throws `NOT_STARTED`; operations after `close` throw `CLOSED`.

## Package layout

- `src/core/`: defaults, JSON decoding, TypeBox validation, snapshots,
  transitions, and refresh coalescing
- `src/adapters/`: raw-string storage and invalidation I/O only
- `src/client.ts`: lifecycle, refresh, watcher, and logging orchestration
- `src/events.ts`: event names, levels, messages, and payload types
- `src/types.ts`: public contracts and inferred key/value types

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
`TEST_VALKEY_URL` is set:

```sh
TEST_VALKEY_URL=valkey://127.0.0.1:6379 bun run test:valkey
```

It requires a disposable Valkey instance and covers atomic update/publication,
invalid values, and reconnect resynchronization. CI on `develop` runs the unit
tests and checks, then publishes an immutable `<next>-dev.<sha>` prerelease
under the `dev` npm dist-tag, without committing the prerelease version or
creating a git tag. CI on `main` additionally runs the integration suite with
an isolated Valkey container, then follows the `infra-email-templates` release
model: `svu`, stable npm publication to Gitea, changelog, release commit, and
tag. There is no image, Helm chart, or deployment.
