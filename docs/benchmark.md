# Telemetry v2 — Performance & Benchmark Report

This document records the throughput benchmarks of the telemetry-v2 service and explains the engineering decisions behind its performance.

---

## 🏃 How to Run

```bash
cd telemetry-v2
bun run benchmark
```

The benchmark boots its own in-memory store (same pipeline as the server), then runs three progressive tests. It does **not** conflict with `bun run dev` or `bun test`.

---

## 📊 Benchmark Results (Actual Run — Bun v1.3.14, Linux x64)

```text
==================================================
       Carnot Telematics v2 — Benchmark Suite
==================================================
Targeting device: D2021

─── 1. Direct Store Lookup (O(1) Map.get) ───
    1 Lakh  (100k) iterations:   16.09 ms  (  6,216,455 ops/sec)
   10 Lakh   (1M)  iterations:   17.58 ms  ( 56,880,078 ops/sec)
    1 Crore (10M)  iterations:   26.00 ms  (384,649,737 ops/sec)
    5 Crore (50M)  iterations:   61.80 ms  (809,015,998 ops/sec)
   10 Crore (100M) iterations:  119.05 ms  (839,998,300 ops/sec)

─── 2. Programmatic Hono app.request() (no TCP) ───
    Measures: routing, parameter parsing, JSON serialisation
  1 Lakh (100k) requests:  824.90 ms  (121,227 req/sec)

─── 3. TCP Loopback Server (real HTTP) ───
  Firing 20,000 requests  |  concurrency = 100
  Result: 1049.30 ms  (19,060 req/sec)
  Status distribution:
    HTTP 200 (OK): 20,000
==================================================
```

---

## 🧠 Deep-Dive Q&A

### Q1: How did the store handle 100M (10 Crore) queries in just 119ms?

This is the ceiling of what an in-memory hash map can do:

- **O(1) Map.get complexity:** All heavy processing (resets, dropouts, speed checks, sorting) happens **once at boot**. By the time a request arrives, it is a pure hash table lookup — no loops, no file reads, no DB calls.
- **JIT Inline Caching:** Bun's V8 runtime identifies that the same `Map.get` call runs in a hot loop and compiles it down to a tight machine-code path using **Inline Caching (IC)**, bypassing normal hash-lookup dispatch overhead.
- **Result:** ~840 million lookups/sec on a single thread. Storage will never be the API bottleneck.

---

### Q2: What does the Programmatic Hono test tell us?

Test 2 bypasses TCP entirely — it calls `app.request()` directly in-process. This isolates the overhead of:
- Hono's `RegExpRouter` matching `:device_id`
- Parameter extraction from the URL
- JSON serialization of the `VehicleUsage` struct
- Response object construction

At **121,000 req/sec**, the routing + serialization layer adds ~8µs per request over the raw Map lookup. This is the cost of the HTTP abstraction.

---

### Q3: Why did the TCP test show 19,000 req/sec instead of 121,000?

Test 3 fires real `fetch()` calls over the loopback network interface. The gap between 121k and 19k comes from:
- **TCP handshakes** and socket setup per connection
- **Kernel syscalls** for `accept()`, `read()`, `write()`
- **HTTP parsing** (headers, method, path)
- **Response serialization** across the network buffer

The test uses `CONCURRENCY = 100` to gate active sockets and prevent `EMFILE` (too many open file descriptors). Even so, 19,000 req/sec on a single-process Bun server with zero caching infrastructure is very fast.

---

### Q4: How do we scale to 100M real HTTP requests per day?

**Daily volume math:** 100M req/day ÷ 86,400 sec = ~1,157 req/sec average. This server already handles **19,000 req/sec** on a single core.

For true production scale:

| Layer | Solution |
|---|---|
| **Scale out** | Place an Nginx/Envoy load balancer in front of 4–8 stateless Bun instances |
| **Connection reuse** | Enable HTTP/2 multiplexing — hundreds of requests per TCP connection |
| **OS tuning** | `net.ipv4.tcp_tw_reuse=1`, `net.core.somaxconn=65535`, `ulimit -n 1000000` |
| **Distributed load testing** | Use k6 or Vegeta across multiple client nodes to avoid saturating the test machine itself |

4 instances × 19,000 req/sec = **76,000 req/sec** → 100M requests completed in under **22 minutes**.

---

## ⚙️ Config Knobs That Affect Performance

All tunable via environment variables (see `src/config.ts`):

| Variable | Default | Effect |
|---|---|---|
| `NUM_WORKERS` | `2` | Number of Web Workers for parallel bootstrap processing |
| `MAX_VALID_ODO` | `500000` | Sentinel cap — higher values = fewer filtered readings |
| `MAX_SPEED_KMH` | `100` | Speed filter threshold — lower = stricter spike rejection |
| `ACTIVE_DAYS_WINDOW_DAYS` | `7` | Activity classification lookback window |
| `PORT` | `3000` | Server listen port |
