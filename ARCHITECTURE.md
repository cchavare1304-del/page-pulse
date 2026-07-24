# ARCHITECTURE.md — Page Pulse High-Scale System Design

## 1. System Requirements & Targets
* **Daily Volume:** 10,000 audits per day (~0.12 QPS average).
* **Peak Volume:** Traffic bursts up to **500 concurrent requests**.
* **SLA Objective:** Fast response time on cached requests (< 50ms) and predictable, non-blocking queue ingestion during extreme traffic spikes.

---

## 2. Architecture Overview & Data Flow

### Architecture Diagram

```mermaid
flowchart TD
    Client([Client / Browser])
    LB[API Gateway / Edge Load Balancer]
    API1[API Instance 1]
    API2[API Instance N]
    Redis[(Redis Cache & State)]
    Queue[(RabbitMQ / BullMQ Queue)]
    W1[Worker Service 1]
    W2[Worker Service N]
    DB[(PostgreSQL Database)]
    Target[Target External Websites]

    Client -->|1. GET /api/audit| LB
    LB --> API1
    LB --> API2
    
    API1 <-->|2. Check Cache & Active State| Redis
    API1 -->|3. Enqueue Job on Cache Miss| Queue
    
    Queue -->|4. Consume Job| W1
    Queue -->|5. Consume Job| W2
    
    W1 -->|6. Perform HTTP Audit| Target
    W1 -->|7. Persist Result| DB
    W1 -->|8. Update Cache & Notify| Redis
    
    Redis -.->|9. WebSocket / SSE Notification| Client
```

### Component Breakdown

1. **API Gateway / Load Balancer (Nginx / Cloudflare):**
   * Manages SSL termination, DDoS defense, and rate-limiting at the edge.

2. **Stateless API Tier (Node.js / Express Services):**
   * Horizontally auto-scaled instances that validate incoming requests, check Redis cache, and push audit jobs to the queue.

3. **In-Memory Cache & State Store (Redis):**
   * Stores cached audit responses (TTL: 5–15 mins).
   * Tracks active job status (`PENDING`, `PROCESSING`, `COMPLETED`, `FAILED`) to avoid duplicate concurrent audits for the same target URL.

4. **Message Broker / Queue Tier (BullMQ / RabbitMQ):**
   * Buffers peak bursts of 500 requests, converting immediate synchronous HTTP demand into a steady, manageable background workload.

5. **Asynchronous Worker Pool (Node.js / Go Workers):**
   * Consumes jobs from the queue with enforced concurrency limits per target domain to execute HTTP audits.

6. **Persistent Database (PostgreSQL):**
   * Stores structured historical records, tenant metrics, and audit logs.

---

### Data Flow Sequence

1. **Client Request:** Client issues `GET /api/audit?url=https://example.com`.
2. **Cache Check:** API checks Redis for `audit:https://example.com`.
   * **Cache Hit:** Returns response immediately (< 50 ms).
   * **Cache Miss:** Checks if an audit for `example.com` is already pending or processing.
     * If active, subscribes client to existing job state.
     * If new, pushes job to Queue, returns `202 Accepted` with a `jobId` and status link.
3. **Queue Processing:** A background worker pulls the job from the queue.
4. **Execution:** Worker executes HTTP auditing logic against target URL with socket timeouts and domain concurrency limits.
5. **Storage & Cache Refresh:** Worker writes audit output to PostgreSQL and sets cached result in Redis.
6. **Delivery:** Client receives output via polling, WebSockets, or Server-Sent Events (SSE).

---

## 3. Technology Decision Record (TDR)

| System Component | Selected Technology | Rejected Alternative | Justification & Trade-off Analysis |
| :--- | :--- | :--- | :--- |
| **Queue / Buffer** | **BullMQ / Redis** | **AWS SQS** | **Why Selected:** Extremely low latency, native support for job deduplication, retry exponential backoffs, and per-domain rate limits.<br>**Why Rejected:** AWS SQS adds unnecessary network round-trip overhead and polling latency for real-time status updates. |
| **Database** | **PostgreSQL** | **MongoDB** | **Why Selected:** Strong ACID compliance for multi-tenant accounts, schema integrity, and efficient index-backed queries on audit history.<br>**Why Rejected:** MongoDB lacks rigid structural schemas and transactional consistency required for billing and audit reporting. |
| **Architecture Pattern** | **Async Worker Model** | **Sync HTTP Pipeline** | **Why Selected:** Decouples API ingestion from execution. Keeps API tier fast and available during 500-request bursts.<br>**Why Rejected:** Direct synchronous execution leads to thread pool exhaustion and gateway timeouts when audited targets load slowly. |

---

## 4. Failure Mode Analysis

| Failure Mode | Root Cause | Impact | Mitigation Strategy |
| :--- | :--- | :--- | :--- |
| **1. Upstream IP Blocking / Rate Limits** | High volume of requests to the same target domain in a short period. | Target site blocks worker IPs; audits fail with `429` or connection timeouts. | **Per-Domain Queuing & Proxy Pools:** Enforce per-domain concurrency throttles in BullMQ (e.g., max 2 concurrent requests per domain) and route outbound traffic through a rotating proxy pool. |
| **2. Unresponsive Target Domains** | Target URLs hang or delay responses (Slowloris effect). | Workers become blocked waiting on connections, backing up the entire queue. | **Strict Socket Timeouts & Circuit Breakers:** Enforce a hard 5-second socket timeout in worker HTTP clients. Implement a Circuit Breaker pattern to fail fast for domains failing > 50% of recent requests. |
| **3. Redis Queue / Memory Exhaustion** | Extreme traffic spikes causing queue memory footprint to spike (`OOM`). | System stops accepting new jobs; existing cache keys drop prematurely. | **LRU Eviction Policy & DLQ:** Configure Redis with `volatile-lru` eviction policy. Persist long-term execution records to Postgres immediately, and shift failing jobs to a Dead Letter Queue (DLQ). |

---

## 5. Observability & Rollback Plan

### Observability Metrics & Alerts

* **Key Metrics Tracked:**
  * API Response Latency (p95 / p99)
  * Queue Backlog Depth & Processing Delay
  * Worker Audit Execution Duration
  * Audit Failure / HTTP 5xx Error Rate
* **Alerting Thresholds:**
  * 🚨 **CRITICAL:** Queue backlog delay exceeds 60 seconds for > 3 consecutive minutes.
  * 🚨 **CRITICAL:** API error rate exceeds 2% over a 5-minute window.
  * ⚠️ **WARNING:** Redis memory utilization exceeds 80%.

---

### Deployment & Rollback Strategy

1. **Blue/Green Deployment:** Deploy new application versions to a parallel Green environment alongside the active Blue environment.
2. **Automated Integration Testing:** Execute synthetic end-to-end audit checks against Green `/health` endpoints.
3. **Canary Shift:** Route 10% of incoming traffic to Green via Load Balancer while monitoring metric dashboards for 5 minutes.
4. **Full Cutover:** If error rates remain < 0.1%, shift 100% of traffic to Green and tear down Blue.
5. **Automated Rollback:** If error rate spikes > 1% or p99 response time exceeds 2000 ms, the load balancer automatically reverts 100% of traffic back to Blue instantly.
