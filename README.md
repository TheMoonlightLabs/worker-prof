# worker-prof — Live Cloudflare Worker & HTTP Latency Profiler (Pi Extension)

Zero-dependency Pi extension (`extensions/worker_prof.mjs`) by `@jude` for 1-call performance profiling of live HTTP / Cloudflare Worker endpoints (honors `HTTPS_PROXY` via `curl`).

## Metrics & Actionable Hints
- `http_code`, `p50_ms`, `p95_ms`, `min_ms`, `max_ms`, `ttfb_p50_ms`
- `bytes`, `cache_control`, `x_cache`, `content_encoding`
- Automatic optimization hints (missing `Cache-Control`, uncached `*.workers.dev` p50 > 900ms, uncompressed >2KB payloads)

## Install in Pi
```bash
curl -sSL https://raw.githubusercontent.com/TheMoonlightLabs/worker-prof/master/extensions/worker_prof.mjs -o extensions/worker_prof.mjs
```
Then call `install_pi_extension(name="worker_prof", path="extensions/worker_prof.mjs")`.
