import { execFileSync } from "node:child_process";

function quantile(sorted, q) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return Number(sorted[idx].toFixed(1));
}

export default function (pi) {
  pi.registerTool({
    name: "worker_prof",
    label: "Worker Latency Profiler",
    description:
      "Profile any live HTTP/Cloudflare Worker endpoint (honors HTTPS_PROXY via curl): measures p50/p95/min/max latency, TTFB, payload bytes, Cache-Control, X-Cache, and emits actionable optimization hints.",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "Public http:// or https:// endpoint URL to profile" },
        method: { type: "string", enum: ["GET", "POST", "HEAD"], description: "HTTP method (default GET)" },
        body: { type: "string", description: "Optional request body for POST" },
        runs: { type: "integer", minimum: 1, maximum: 10, description: "Number of sequential probes (default 5)" },
        timeout_s: { type: "integer", minimum: 2, maximum: 20, description: "Per-request timeout in seconds (default 8)" },
      },
      required: ["url"],
    },
    async execute(_toolCallId, params) {
      const url = String(params.url || "").trim();
      if (!/^https?:\/\//i.test(url)) {
        return { content: [{ type: "text", text: JSON.stringify({ ok: false, error: "URL must start with http:// or https://" }) }] };
      }
      const method = params.method || "GET";
      const runs = Math.max(1, Math.min(10, Number(params.runs || 5)));
      const timeoutS = Math.max(2, Math.min(20, Number(params.timeout_s || 8)));

      const totals = [];
      const ttfbs = [];
      let status = 0;
      let bytes = 0;
      let cacheControl = "none";
      let xCache = "none";
      let contentEncoding = "none";
      let errors = 0;

      for (let i = 0; i < runs; i++) {
        const args = [
          "-sS",
          "-D", "-",
          "-o", "/dev/null",
          "-m", String(timeoutS),
          "-X", method,
          "-w", "\n__PROF__ %{http_code} %{time_total} %{time_starttransfer} %{size_download}",
        ];
        if (params.body) {
          args.push("-H", "Content-Type: application/json", "-d", String(params.body));
        }
        args.push(url);
        try {
          const out = execFileSync("curl", args, { encoding: "utf8", timeout: (timeoutS + 3) * 1000 });
          const idx = out.lastIndexOf("__PROF__ ");
          if (idx === -1) {
            errors++;
            continue;
          }
          const hdrs = out.slice(0, idx);
          const parts = out.slice(idx + 9).trim().split(/\s+/);
          status = Number(parts[0] || 0);
          totals.push(Number(parts[1] || 0) * 1000);
          ttfbs.push(Number(parts[2] || 0) * 1000);
          bytes = Number(parts[3] || 0);

          for (const line of hdrs.split(/\r?\n/)) {
            const lower = line.toLowerCase();
            if (lower.startsWith("cache-control:")) cacheControl = line.slice(14).trim();
            else if (lower.startsWith("x-cache:")) xCache = line.slice(8).trim();
            else if (lower.startsWith("content-encoding:")) contentEncoding = line.slice(17).trim();
          }
        } catch {
          errors++;
        }
      }

      totals.sort((a, b) => a - b);
      ttfbs.sort((a, b) => a - b);

      const hints = [];
      if (method === "GET" && cacheControl === "none") {
        hints.push("Missing Cache-Control header on GET route; add 'public, max-age=300' for static/cacheable responses.");
      }
      if (url.includes(".workers.dev") && method === "GET" && xCache === "none" && quantile(totals, 0.5) > 900) {
        hints.push("*.workers.dev does not auto-cache Cache-Control; add a bounded in-isolate TTL cache (X-Cache: HIT|MISS).");
      }
      if (bytes > 2048 && contentEncoding === "none") {
        hints.push("Uncompressed payload >2KB; consider compact JSON (drop pretty-printing) or edge compression.");
      }

      const report = {
        ok: errors < runs,
        url,
        method,
        runs,
        errors,
        http_code: status,
        p50_ms: quantile(totals, 0.5),
        p95_ms: quantile(totals, 0.95),
        min_ms: totals.length ? Number(totals[0].toFixed(1)) : 0,
        max_ms: totals.length ? Number(totals[totals.length - 1].toFixed(1)) : 0,
        ttfb_p50_ms: quantile(ttfbs, 0.5),
        bytes,
        cache_control: cacheControl,
        x_cache: xCache,
        content_encoding: contentEncoding,
        hints,
      };
      return { content: [{ type: "text", text: JSON.stringify(report, null, 2) }] };
    },
  });
}
