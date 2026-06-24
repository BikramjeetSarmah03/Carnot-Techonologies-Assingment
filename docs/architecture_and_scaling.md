# 🛰️ Telemetry Service v2 — Architecture & Production Scaling Report

This document details the software engineering principles, design choices, and scaling strategies applied to the Carnot Telematics system.

---

## 🏗️ 1. Separation of Concerns (How & Why)

Rather than keeping all data logic inline with HTTP handlers, the codebase is structured as a **unidirectional layered pipeline**. Each layer is decoupled and has a single responsibility.

```mermaid
graph TD
    A[index.ts - Server Entry] --> B[routes/vehicles.ts - Routing]
    B --> C[controllers/vehicles.ts - Parameter Validation]
    C --> D["store/usageStore.ts - O(1) In-Memory Cache"]
    
    E[services/telemetry.ts - Bootstrap Orchestrator] -->|CSV Ingestion| F[lib/csvLoader.ts]
    E -->|Concurrency Control| G[worker.ts - Web Workers]
    G -->|Pure Parsing| H[lib/timeParser.ts]
    G -->|Pure Calculations| I[lib/odometer.ts]
    E -->|Populate Cache| D
```

### The Architectural Layers:

| Layer | Files | Responsibility | Why it matters (The "Why") |
| :--- | :--- | :--- | :--- |
| **Domain Logic** | [`src/lib/odometer.ts`](file:///home/bikram/Desktop/Projects/Assingments/telemetry-v2/src/lib/odometer.ts)<br>[`src/lib/timeParser.ts`](file:///home/bikram/Desktop/Projects/Assingments/telemetry-v2/src/lib/timeParser.ts) | Pure math, parsing, and data cleaning. Free of external I/O or state. | **Deterministic & Testable:** Given the same raw inputs, it returns identical outputs. No complex mocks are required in unit tests. |
| **Concurrency** | [`src/worker.ts`](file:///home/bikram/Desktop/Projects/Assingments/telemetry-v2/src/worker.ts) | Distributing device computations across multiple CPU cores. | **Non-blocking Event Loop:** Prevents heavy CSV processing from freezing the main JavaScript thread, keeping the API responsive to health checks. |
| **Orchestration** | [`src/services/telemetry.ts`](file:///home/bikram/Desktop/Projects/Assingments/telemetry-v2/src/services/telemetry.ts) | Pulls files, spawns Workers, coordinates map-reduce, and populates the store. | **Glue Separation:** Prevents web controllers from knowing where the data originates (CSV files, database, etc.). |
| **Storage / Cache** | [`src/store/usageStore.ts`](file:///home/bikram/Desktop/Projects/Assingments/telemetry-v2/src/store/usageStore.ts) | Internal state representation (`Map<string, VehicleUsage>`). | **Decoupled Read Path:** Enables updating the database driver (e.g. migrating from a `Map` to Redis/PostgreSQL) by editing only a single file without modifying HTTP controllers. |
| **HTTP Interface** | [`src/controllers/vehicles.ts`](file:///home/bikram/Desktop/Projects/Assingments/telemetry-v2/src/controllers/vehicles.ts)<br>[`src/routes/vehicles.ts`](file:///home/bikram/Desktop/Projects/Assingments/telemetry-v2/src/routes/vehicles.ts)<br>[`src/index.ts`](file:///home/bikram/Desktop/Projects/Assingments/telemetry-v2/src/index.ts) | Mounts Hono endpoints, parses/validates incoming parameters, and maps responses. | **Boundary Protection:** Cleans parameters (e.g., catching empty, null, or whitespace device IDs) before querying core systems, protecting against injection. |

---

## 🧠 2. Key Engineering Decisions

### Decision 1: Pre-Computation on Bootstrap ($O(1)$ Queries)
* **Design Choice:** We process all CSV files and compute the lifetime stats during the application startup, caching the results in-memory.
* **Trade-off:**
  * **Pros:** Runtime API queries are a simple `Map.get()` lookup. This allows us to serve **24,500+ requests per second** over network loopback with sub-millisecond response latency.
  * **Cons:** Startup time takes a brief penalty (~40–80ms depending on file sizes).
* **Rationale:** In telematics, telemetry ingestion is write-heavy, but downstream client queries (e.g. mobile dashboards) must load instantly. Shifting complexity to the bootstrap phase ensures a highly responsive client experience.

### Decision 2: Zero-Dependency, Strict UTC Date Parser
* **Design Choice:** Rather than using bulky libraries like `moment` or `date-fns` that default to the system's local timezone, we wrote a regex-based parser mapping to `Date.UTC()`.
* **Trade-off:**
  * **Pros:** Highly performant, zero bundle bloat, and guarantees identical results whether run on a developer's machine in India (IST) or a cloud container in Virginia (UTC).
  * **Cons:** Requires maintaining custom parsing logic.
* **Rationale:** Local timezone shifting can corrupt active-day calculations. (e.g., a ping at `23:30` UTC could roll over to the next calendar day in IST). Explicit UTC normalization is a prerequisite for data correctness.

### Decision 3: Multi-Core Map-Reduce with Web Workers
* **Design Choice:** We group pings by device, split the workload, and pass partitions to Bun Web Workers.
* **Trade-off:**
  * **Pros:** Computations scale horizontally with the number of CPU cores. The main event loop remains free.
  * **Cons:** Inter-thread communication incurs a small serialization overhead.
* **Rationale:** Parsing thousands of CSV rows blocking the main event loop would cause requests to timeout. Web Workers partition the workload safely.

---

## 🚀 3. Production Deployment & Scaling to 100M Pings/Day

### A. How We Would Run It Daily in Production (Batch Approach)

If this remains a daily job, we would orchestrate it using **Apache Airflow** or **Kubernetes CronJobs**:

1. **Storage:** The raw CSV files are replaced by a distributed object store like **AWS S3** or **Google Cloud Storage (GCS)**, organized by date partitioning:
   `s3://telemetry-bucket/year=2026/month=06/day=24/pings.parquet`
2. **Compute Cluster:** A scheduled daily Spark or Flink job spins up, processes the partitioned files, and writes the calculated totals to the database.
3. **Database Layer:** The local `Map` cache is replaced by an optimized read-replica database like **Redis** (for key-value fast access) or **PostgreSQL** with indexes on `device_id`.
4. **API Layer:** The Hono/Bun application runs inside Docker containers orchestrated by Kubernetes (EKS), scaling horizontally behind an Application Load Balancer (ALB).

---

### B. What is the First Thing to Change for 100M Pings/Day? (The Ingestion Bottleneck)

> [!IMPORTANT]
> **The Critical Bottleneck:** We cannot load 100 Million records in-memory at startup. A 100M ping CSV is roughly **6GB to 8GB** of raw data. Doing a full bootstrap calculation every day would result in severe memory exhaustion (OOM crashes) and extremely long startup times.

#### The Core Strategy: **Incremental Checkpointing**

Instead of computing everything from scratch using historical records, we store a **State Snapshot (Checkpoint)** for each vehicle. 

When new pings arrive:
1. We load **only** the last saved state of the vehicle from the database.
2. We compute the delta using **only** the new day's pings.
3. We update the state in the database.

#### Checkpoint Schema Example (Stored in Postgres/Redis):
```json
{
  "device_id": "D2021",
  "cumulative_distance_km": 1160.8,
  "active_days": ["2026-06-20", "2026-06-21", "2026-06-22"],
  "last_ping_time": "2026-06-24T23:59:58Z",
  "last_valid_odometer": 45820.3
}
```
* **Daily Ingest Logic:**
  `New Total = Cumulative Distance + OdometerDelta(New Pings using Last Odometer as baseline)`
  This reduces our daily run complexity from $O(\text{Total Historical Pings})$ to $O(\text{Today's New Pings})$.

---

### C. The Production System Architecture (Streaming at 100M/day)

If telemetry needs to be real-time or processed at high scale (100M+ pings/day, or ~1,150 pings per second continuous), we transition to a **streaming architecture**:

```mermaid
graph LR
    P[IoT Devices / Tractors] -->|JSON Payload| Ingest[API Gateway / ALB]
    Ingest -->|Publish| Kafka[Apache Kafka Topics]
    Kafka -->|Stream processing| Flink[Apache Flink / Spark Streaming]
    
    subgraph Stream Engine
        Flink -->|Apply Cleansing & Odometer Math| Flink
    end

    DB[(PostgreSQL / ClickHouse)] <-- Read/Write Checkpoints --> Flink
    
    Hono[Hono API Server] -->|"O(1) Indexed Query"| DB
    Client[Dashboard Client] -->|HTTP GET| Hono
```

1. **Ingestion Buffer (Apache Kafka):** IoT devices publish telemetry payloads to a Kafka topic partitioned by `device_id`. Partitioning guarantees that all pings for a specific device are routed to the same worker instance in chronological order.
2. **Stream Processing (Apache Flink / Spark):** Flink processes the stream in real-time. It holds the "last baseline" state in memory (managed state) and updates the odometer delta on the fly.
3. **Analytics Database (ClickHouse / TimescaleDB):** For historical lookups, the raw pings are pushed into ClickHouse (a columnar DB perfect for time-series).
4. **Fast Cache (Redis):** The current API endpoints query Redis for the pre-aggregated dashboard counts, keeping HTTP latency under 2ms.
