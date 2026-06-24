# Carnot Telematics - Vehicle Usage Analyzer (v2 Simplified)

A lightweight, performant, and clean microservice built on Bun and Hono. This service processes raw telematics device pings and vehicle registers, cleanses sensor noise, runs odometer calculations concurrently using Web Workers, and exposes the data via an $O(1)$ HTTP endpoint.

---

## 🛠️ Getting Started

### 📋 Prerequisites
- **Bun** (version 1.0 or higher) installed on your system.

### 🚀 Running the App
1. Install project dependencies:
   ```bash
   bun install
   ```
2. Start the development server (runs with hot reloading on port 3000):
   ```bash
   bun run dev
   ```
3. Test the endpoints:
   - **Interactive File Testing:** Open [api.rest](file:///home/bikram/Desktop/Projects/Assingments/telemetry-v2/api.rest) and click **Send Request** directly in VS Code / Cursor (requires REST Client extension). It contains pre-configured tests for valid lookups, non-existent IDs, and edge cases like null, undefined, or whitespace parameters.
   - **Command Line:**
     - Base status check: `curl http://localhost:3000/`
     - Fetch usage for device `D2021`: `curl http://localhost:3000/vehicles/D2021/usage`
     - Fetch usage for device with odometer reset `D2009`: `curl http://localhost:3000/vehicles/D2009/usage`

### 🧪 Running Tests
We use Bun's native high-performance test runner.
```bash
bun test
```
This runs unit tests for our multi-pattern timestamp parser, pure odometer calculations (including resets, dropouts, and speed check limits), and integration tests for duplicate resolving and status evaluation.

---

## 📐 Architecture & Separation of Concerns

We adopted a clean, service-oriented layered architecture to achieve a professional separation of concerns:

- **I/O Layer (`src/lib/csvLoader.ts`):** Handles raw CSV reading.
- **Normalisation (`src/lib/timeParser.ts`):** Parses mixed timestamp strings into UTC Dates.
- **Odometer Logic (`src/lib/odometer.ts`):** Pure function computing travel metrics and active days.
- **Web Worker (`src/worker.ts`):** Handles CPU-heavy processing off the main thread.
- **Service Layer (`src/services/telemetry.ts`):** Orchestrates CSV loading, spawns Web Workers, and populates the store.
- **Controller Layer (`src/controllers/vehicles.ts`):** Handles HTTP request parameter validation and response shaping.
- **Routing Layer (`src/routes/vehicles.ts`):** Maps URLs to vehicle controllers.
- **State/Cache Layer (`src/store/usageStore.ts`):** Key-value cache singleton.
- **Server Entry (`src/index.ts`):** Starts Hono and invokes the TelemetryService bootstrap during startup.

---

## 🛠️ Data Issues Handled

1. **Multi-Format Timestamps:** Timestamps in `pings.csv` coexist in four formats (`DD/MM/YYYY HH:mm`, `YYYY-MM-DDTHH:mm:ss`, `DD-Mon-YYYY HH:mm:ss`, and `YYYY-MM-DD HH:mm:ss`). Normalized to UTC.
2. **Transient Zero Dropouts:** Filters out odometer values `== 0` or negative values.
3. **Genuine Odometer Resets:** Detects negative deltas (`delta < 0`) and establishes the reset value as the new baseline without counting the drop as travel distance.
4. **Firmware Sentinel Spikes:** Outlier readings above `500,000` km (such as `9999999.0`) are ignored.
5. **Physics-Violating Jumps:** Ignores legs exceeding a speed threshold of `100 km/h` where distance delta is greater than 2 km.
6. **Duplicate Timestamps:** Deduplicates duplicate timestamps, prioritizing pings containing valid odometer values.
7. **Vehicles with Zero Pings:** Handled as `no_data` with zero distance.
8. **Orphan Pings:** Compute statistics for pings that don't match any registered vehicle, returning partial details with null vehicle properties.
9. **Duplicate Vehicle Registers:** Warns on duplicate vehicle registrations and keeps the first entry.

---

## 🤖 AI Tool Usage

AI tools were used as a pair-programming partner to:
- Identify date-time formats in the raw dataset.
- Refine odometer edge case validation logic (specifically speed-spike filtering).
- Structure TypeScript types and construct test suites.
