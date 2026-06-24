# Telemetry v2 - Production System Architecture (100M+ Pings/Day)

This document describes how to scale the telematics microservice to handle **100 Million+ raw pings per day** (averaging ~1,150 pings/sec, peaking at 10,000+ pings/sec) in a real-world, high-volume production environment.

---

## 📐 High-Level Architecture Diagram

```mermaid
flowchart TD
    subgraph Ingestion Layer [1. Ingestion Layer]
        Tractors[Tractors / IoT Devices] -->|Protobuf / HTTPS| API_Gateway[API Gateway / Envoy]
        API_Gateway -->|Route| Ingest_Svc[Ingest Services stateless]
    end

    subgraph Streaming & Buffering [2. Streaming & Buffering]
        Ingest_Svc -->|Produce Partitioned by device_id| Kafka[Apache Kafka Topic: pings.raw]
        Kafka -.->|Kafka Connect| S3_Raw[AWS S3 Data Lake Parquet]
    end

    subgraph Processing Layer [3. Processing Layer]
        Kafka -->|Consume Partitioned by device_id| Flink[Apache Flink / Stream Processing]
        Flink <-->|RocksDB Stateful checkpoint| Flink_State[(Flink State Store)]
        
        %% ClickHouse Ingestion Pipeline %%
        Kafka -->|Kafka Engine Queue| CH_Kafka_Queue[ClickHouse Kafka Queue Table]
        CH_Kafka_Queue -->|Materialized View Pipeline| CH_Pings_Raw[(ClickHouse raw_pings table)]
        CH_Pings_Raw -->|MV Aggregations| CH_Usage_Agg[(ClickHouse vehicle_usage_mv)]
    end

    subgraph Serving Layer [4. Serving & Caching Layer]
        Flink -->|Write Aggregates| Redis[(Redis Cache)]
        Flink -->|Write Aggregates| DB_Postgres[(PostgreSQL DB)]
        
        User_App[User Application / Web UI] -->|"GET /vehicles/:id/usage"| API_Svc[API Query Service]
        API_Svc -->|"1. Read Cache O(1)"| Redis
        API_Svc -->|2. Query OLAP / Aggregates| CH_Usage_Agg
        API_Svc -->|3. Metadata / Relational| DB_Postgres
        
        DB_Postgres -.->|Sync Replica| DB_Replica[(Postgres Read Replica)]
    end
```

---

## 🛠️ Step-by-Step Architecture Walkthrough

### 1. Ingestion Layer
IoT devices publish telemetry packets containing location, ignition state, and odometer readings.
- **Protocols:** Using **gRPC** or **Protocol Buffers (Protobuf)** over HTTP/2 instead of JSON. This reduces payload sizes by 60–80%, saving network costs and parsing overhead.
- **API Gateway (Envoy/Kong):** Handles rate-limiting, SSL termination, and routes requests to the ingestion service.
- **Ingestion Service:** A highly optimized, stateless microservice written in Go or Rust. It performs basic schema checks (e.g. format validation) and pushes the payload immediately to Kafka, returning `202 Accepted` in `< 5ms`.

---

### 2. Message Broker & Buffering (Kafka)
Kafka decouples ingestion from compute, protecting down-stream processing clusters from surges.
- **Topic:** `telemetry.pings.raw`
- **Partitioning Strategy (Critical Decision):** The topic is partitioned by `device_id`. Because Kafka guarantees order *only within a partition*, hashing the partition key on `device_id` ensures that all pings from a specific tractor go to the same partition and are consumed sequentially by a single thread, maintaining strict chronological integrity.
- **Cold Storage Backup:** A **Kafka Connect S3 Sink** flushes pings from Kafka directly into an **AWS S3 Data Lake** in compressed **Apache Parquet** format.

---

### 3. Processing Layer

#### Option A: Stateful Stream Processing (Real-time updates)
- **Technology:** **Apache Flink** or **Kafka Streams**.
- **Stateful Incremental Processing:** Flink maintains a persistent state cache (backed by **RocksDB**) per `device_id`.
- The state checkpoint stores: `last_valid_odometer`, `last_valid_timestamp`, `total_distance_km`, and the set of `active_days` for the current month.
- When new pings arrive daily, we only run calculations on the new pings relative to the checkpointed state, increment the metrics, and update the state store.

#### Option B: Columnar OLAP Time-Series Processing (ClickHouse Pipeline)
For high-volume, cost-effective telemetry storage and real-time aggregations (see **Section 5**).

---

### 4. Database & Serving Layer
We store the aggregated results in a relational database like **PostgreSQL** with read replicas.
- **Cache (Redis):** Cache computed usage profiles in Redis with a TTL of 1 hour.
- **API Query Service:** A stateless microservice. It checks Redis first. If it's a miss, it queries the Postgres Read Replica and populates Redis.

---

## ⚡ 5. Columnar Time-Series Storage (ClickHouse Integration)

In an enterprise IoT platform running at 100M+ pings/day, ClickHouse is optimized to ingest, compress, and run analytical queries over billions of telemetry points.

### ClickHouse Architecture Schema

#### 1. Target Storage Table (`telemetry_pings`)
Uses the `MergeTree` engine, which continuously merges data parts in the background. Note the use of specialized compression codecs for timeseries fields:
```sql
CREATE TABLE telemetry.telemetry_pings (
    device_id LowCardinality(String),
    ts DateTime CODEC(DoubleDelta, LZ4),
    ignition Enum8('OFF' = 0, 'ON' = 1),
    odometer_km Float64 CODEC(Gorilla, ZSTD)
) ENGINE = MergeTree()
PARTITION BY toYYYYMM(ts)
ORDER BY (device_id, ts);
```
- `LowCardinality(String)`: Optimizes storage for device IDs by replacing strings with numeric keys in index blocks.
- `ORDER BY (device_id, ts)`: Physically sorts data on disk by device and time, making queries for a specific tractor's chronological odometer path exceptionally fast.

#### 2. Virtual Queue Table (Kafka Connector)
This table binds directly to the Kafka topic:
```sql
CREATE TABLE telemetry.kafka_pings_queue (
    device_id String,
    ts String,
    ignition String,
    odometer_km String
) ENGINE = Kafka
SETTINGS 
    kafka_broker_list = 'kafka-broker-1:9092,kafka-broker-2:9092',
    kafka_topic_list = 'telemetry.pings.raw',
    kafka_group_name = 'clickhouse-ingest-group',
    kafka_format = 'JSONEachRow',
    kafka_num_consumers = 4;
```

#### 3. Materialized View Pipeline
A pipeline that reads from the queue, executes parsing functions, and writes to the main storage table:
```sql
CREATE MATERIALIZED VIEW telemetry.mv_pings_to_storage TO telemetry.telemetry_pings AS
SELECT
    device_id,
    assumeNotNull(coalesce(
        parseDateTimeOrNull(ts), -- YYYY-MM-DD HH:mm:ss
        parseDateTimeBestEffortOrNull(ts) -- Other formats
    )) AS ts,
    if(upper(ignition) = 'ON', 'ON', 'OFF')::Enum8('OFF' = 0, 'ON' = 1) AS ignition,
    with parseFloat64OrNull(odometer_km) as odo
    SELECT if(odo < 0 OR odo > 500000.0, NULL, odo) AS odometer_km;
```
