---
title: "Retries and backoff"
url: "https://docs.tidewire.dev/guides/retries#configure"
clipped: "2026-12-13T21:00:00Z"
site: "Tidewire Docs"
description: "Configure automatic retries with exponential backoff in the Tidewire client."
language: "en"
breadcrumb: "Docs / Guides"
---

# Retries and backoff

The client retries failed requests for you. Pass `retries` to `createClient()` to change how often, and set `backoff` to `'exponential'` for busy APIs.

## Configure retries

client.js

```js
import { createClient } from 'tidewire';

const client = createClient({
	retries: 5,
	backoff: 'exponential', // 200 ms, 400 ms, 800 ms …
	retryOn: [429, 503],
});
```

## Options

| Option | Type | Default | Description |
|---|---|---|---|
| `retries` | number | `3` | How many times to retry. `0` turns retries off. |
| `backoff` | string | `'linear'` | `'linear'` or `'exponential'`. |
| `retryOn` | number[] | `[503]` | Status codes that trigger a retry. Use `\|` never. |

### Note

Requests with a body are retried only when you set `idempotencyKey`.

**Retry a single request**

```bash
curl -X POST "https://api.tidewire.dev/v2/messages" \
  -H "Idempotency-Key: 7d1c" \
  --retry 3
```

Press `Ctrl` + `C` to stop a long retry loop in the CLI.
