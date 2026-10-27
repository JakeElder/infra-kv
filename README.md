# infra-runtime-config

Typed runtime configuration for Bun and Node applications, published as
`@infra/runtime-config`. Redis holds current values and PubSub delivers change
invalidations. File and memory backends provide the same client contract for
local development and tests.

The package has no singleton, environment access, application logger
dependency, or telemetry dependency. Applications select an adapter and bridge
the logger port at their composition boundary.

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

await handle.unwatch();
await runtime.close();
```

`watch` emits the hydrated value after `start`, then changed values only.
Register watchers before or after `start`. Callback failures are logged and do
not interrupt other watchers or refreshes. `unwatch` and `close` are
idempotent and non-throwing.

Object values returned to `get` and watchers are snapshots. Mutating them does
not alter the stored configuration or future change comparisons.

`start` subscribes before hydrating all keys. Initial connection, read, document,
or value failures reject with `HYDRATE_FAILED`; applications must not start
serving with an assumed configuration. A missing key or missing initial file
uses its validated default.

After successful hydration, refreshes retain the last known good value on
connection, read, document, or validation failures. Reconnection performs a
full resynchronization. Concurrent invalidations for one key coalesce, with a
final reread when an invalidation arrives during an active read.

## Backends

### Redis

```ts
const runtime = createRuntimeConfig({
  adapter: createRedisAdapter({
    url: redisUrl,
    namespace: "2pm-web",
  }),
  keys,
});
await runtime.start();
```

For namespace `2pm-web` and key `maintenance-mode`, the storage contracts are:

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

Application identities need read and subscribe access only. Writer identities
are separate. Key and channel ACL patterns should be scoped to the application
namespace.

### File

```sh
RUNTIME_CONFIG_BACKEND=file
RUNTIME_CONFIG_FILE=./tmp/runtime-config.json
```

The application reads those settings and selects `createFileAdapter`; the
package itself never reads them. The file contains one object keyed by logical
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
by Redis and file backends.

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

Unit tests need no Redis server. The Redis integration suite runs when
`TEST_REDIS_URL` is set:

```sh
TEST_REDIS_URL=redis://127.0.0.1:6379 bun run test:redis
```

It requires a disposable Redis instance and covers atomic update/publication,
invalid values, and reconnect resynchronization. CI starts an isolated Redis
container, runs all tests and checks, then follows the `infra-email-templates`
release model: `svu`, npm publication to Gitea, changelog, release commit, and
tag. There is no image, Helm chart, or deployment.
