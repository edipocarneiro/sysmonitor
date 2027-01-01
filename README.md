# SysMonitor

**Multi-tenant monitoring and incident investigation for web services and servers.**

A database check fails. Two minutes later, the order portal starts returning HTTP 503. SysMonitor lets an on-call engineer replay both signals alongside server metrics and application events, inspect deployment links and verify recovery.

**Java 21 · Spring Boot · Next.js · TypeScript · Go · PostgreSQL · ClickHouse · Redis**

[Explore the screenshots](#product-tour) · [Run the guided demo](#run-locally) · [Read the code](#code-guide) · [Developer checks](#developer-checks)

## Architecture

[![SysMonitor architecture showing the Next.js console and optional Go agent connecting to Spring Boot, Redis sessions, PostgreSQL incidents, ClickHouse history and the worker checking endpoints and reading optional cvENGINE reports.](docs/architecture.png)](docs/architecture.png)

| Capability | Engineering decision |
| --- | --- |
| **Replay an outage** | Align HTTP, TCP, heartbeat, event and host readings in one time window. Keep missing samples distinct from failed checks. |
| **Follow the impact** | Connect environments, servers and monitors through recorded deployments. Switch between the timeline, impact map and event sequence without losing the selected minute. |
| **Separate state from history** | Store inventory, access rules and incidents in PostgreSQL. Query time series and events in ClickHouse. Redis holds user sessions. |
| **Protect tenant boundaries** | Check organization membership and roles on the API. Scope reports, credentials and incidents to the selected organization. |
| **Triage CVEs** | Explore fictional findings without an external account. With an optional connection, collect reports on a schedule and group repeated high or critical findings into internal incidents. |

The API and worker run as separate Java processes. For HTTP monitoring, three consecutive failures trigger an incident. Two successful checks confirm recovery. The worker records each check separately, so the timeline can show failures before the incident opens.

## Product tour

These screenshots come from one [guided installation](#run-locally) with fictional data. To explore the same incident, run `python3 init_demo.py --with-data` and open the snapshot link after signing in. Your clock times will differ. Select any image to inspect it at full size.

### Investigate an outage

Three minutes into the 15-minute window, the orders database starts failing. The order portal follows two minutes later. The snapshot opens at **minute 6**, when both checks are failing but the application still reports events. The hatched gap at minute 2 is a missing sample. Of the 14 database checks that ran, eight failed.

[![Investigation timeline showing eight failed database checks out of fourteen and a later HTTP failure](docs/screenshots/investigation.png)](docs/screenshots/investigation.png)

### Trace the impact

At the same point in time, the impact map connects the production environment to its server, monitors and event stream. The database and portal are both red. This tells the operator where to look next without assuming that one failure caused the other.

[![Impact map showing two failing monitors and a reporting server and event stream](docs/screenshots/impact.png)](docs/screenshots/impact.png)

### Check the fleet

Northwind has an open critical incident affecting its invoice queue. DemoWorks has recovered from two incidents. Demo has no configured sources, so the absence of alerts tells us nothing about its health.

[![Fleet overview comparing incident status and signal coverage across three fictional organizations](docs/screenshots/dashboard.png)](docs/screenshots/dashboard.png)

### Inspect a server

The catalog server has a failed service and only **3.5% of its inodes free**, even though disk space usage is just 30%. The resource history below the current readings helps distinguish a sustained problem from a brief spike.

[![Dark server detail view with a failed service, low free inode count and seven days of CPU, memory and disk readings](docs/screenshots/server.png)](docs/screenshots/server.png)

### Review resolved incidents

DemoWorks has no active incidents. In the last 24 hours, the same TCP monitor triggered two critical incidents. The longer one lasted **6 min 41 s**. Expand **Orders database unavailable** to inspect both occurrences.

[![Organization overview grouping two resolved incidents by source and severity](docs/screenshots/incidents.png)](docs/screenshots/incidents.png)

### Review security findings

Open **DemoWorks → Security → Simulation**. Switch from detection to remediation and recurrence to see which findings return, when an incident reopens and how the alert history changes. The simulation uses fictional CVE identifiers and sends no notifications.

[![Security center with simulated vulnerability severity, incident status and alert history](docs/screenshots/security.png)](docs/screenshots/security.png)

### Investigate on mobile

At **390 × 816**, the expanded chart and both monitor names fit on the first screen. Select **Evidence** to jump to the reading for the selected minute. To match the server and mobile screenshots, enable **Dark theme** in the account menu.

<p align="center">
  <a href="docs/screenshots/mobile.png"><img src="docs/screenshots/mobile.png" width="320" alt="Mobile investigation in dark mode with the chart expanded and two source timelines at minute 6"></a>
</p>

## Code guide

| Engineering question | Start here |
| --- | --- |
| How does a failed check become an incident? | [Monitoring workers](backend/src/main/java/com/monitorplatform/core/monitoring) and [incident handling](backend/src/main/java/com/monitorplatform/core/operations) |
| How are readings aligned across sources? | [Time series logic](frontend/src/lib/investigation.ts) and [investigation board](frontend/src/components/investigation-board.tsx) |
| How are configuration and historical samples stored? | [PostgreSQL and ClickHouse migrations](backend/src/main/resources/db) |
| How does the server agent report telemetry? | [Go agent](agent/internal/agent) and [inventory services](backend/src/main/java/com/monitorplatform/core/inventory) |
| How are CVEs collected without duplicate incidents? | [Collection worker](backend/src/main/java/com/monitorplatform/core/operations/CvEngineCollectionWorker.java) and [incident rules](backend/src/main/java/com/monitorplatform/core/operations/IncidentService.java) |
| How are navigation, responsive layouts and accessibility tested? | [Playwright scenarios and synthetic fixtures](frontend/e2e) |

## Run locally

This public edition is a standalone demo. Choose a guided installation with fictional monitoring history or start with an empty organization. Both create one local administrator. Public releases are updated manually.

**Prerequisites** include Git, Docker with Compose v2 or later and Python 3.9+ to generate the local settings. On Windows, start Docker Desktop in Linux container mode. The first build downloads images, dependencies and fonts. Docker supplies the application runtimes.

### 1. Clone the repository

~~~sh
git clone https://github.com/edipocarneiro/sysmonitor.git
cd sysmonitor
docker compose version
~~~

### 2. Choose a fresh installation

**Guided tour (recommended for reviewers)**

From the repository root, with Docker running, use one command to generate local credentials, build and start the services, and load sample data.

~~~sh
python3 init_demo.py --with-data
~~~

On Windows use `py -3 init_demo.py --with-data`. Save the **snapshot URL** printed at the end, skip step 3 and sign in using step 4. After changing your password, sign in again and open the saved URL.

| Where to look | What to try |
| --- | --- |
| Fleet overview | Compare Northwind’s open critical incident, DemoWorks’ recovery and Demo’s empty inventory. |
| DemoWorks → Investigation | Open the printed link. The database fails in minute 3, the portal follows in minute 5 and both are down at minute 6. Select **Impact** to inspect the deployment or **Sequence** to review the order of events. |
| DemoWorks → Servers → Catalog server | Select **7 days** to see the CPU spike. Inspect the failed service and free inodes. |
| DemoWorks → Security | Select **Simulation** and compare the three stages. No external connection is required. |
| DemoWorks → Overview | Expand the two resolved incidents for the same source in the last 24 hours. |

The guided tour uses real database records with fictional values. All screenshots use this data. Times follow the installation clock and your time zone. The snapshot is static. Live views age naturally, so use the saved link to revisit the incident. No agent or notification credentials are created. Sample checks use reserved `.invalid` domains and are scheduled far in the future.

To print the link again, run `python3 deploy/sample_data.py` with the same stack running. This also retries an interrupted load on a fresh Demo installation without duplicating records. If the build stopped before startup, run step 3 first. The loader adds two organizations to the default single-organization demo and refuses unrelated multi-organization installations. Use it only on a fresh local demo. Never delete existing volumes to switch modes.

**Empty installation**

To generate credentials only, run the following command and continue with step 3.


~~~sh
python3 init_demo.py
~~~

On Windows, use `py -3 init_demo.py`. The script uses the Python standard library and [.env.example](.env.example) to create a local `.env` file. It generates separate passwords for PostgreSQL, ClickHouse and the administrator, plus a 32-byte key for encrypting alert credentials. It will not overwrite an existing file.

Keep this file private. Preserve the database passwords and encryption key for as long as you keep the data volumes.

### 3. Start the services

Run the Docker commands from the repository root.

~~~sh
docker compose --env-file .env -f deploy/docker-compose.yml config --quiet
docker compose --env-file .env -f deploy/docker-compose.yml up -d --build
docker compose --env-file .env -f deploy/docker-compose.yml ps
~~~

Compose starts PostgreSQL, Redis, ClickHouse, the API, the monitoring worker and the frontend. Migrations run at startup. Wait for the [API readiness endpoint](http://localhost:8080/actuator/health/readiness) to report `UP`.

### 4. Sign in

1. Open [localhost:3000/login](http://localhost:3000/login).
2. Sign in as `admin@example.test` using the generated `APP_BOOTSTRAP_ADMIN_PASSWORD` from your local file.
3. Change the password when prompted and open **DemoWorks** for the guided tour or **Demo** for the empty installation.
4. Set `APP_BOOTSTRAP_ENABLED=false` and clear the value of `APP_BOOTSTRAP_ADMIN_PASSWORD` in `.env`. Apply the change below. The account remains in PostgreSQL.

~~~sh
docker compose --env-file .env -f deploy/docker-compose.yml up -d --no-deps backend
~~~

### 5. Send a first reading

Create a system and a demo environment. Add a heartbeat to represent a scheduled task and keep the generated token private. Run the following snippet in a Python interpreter. The hidden prompt keeps the token out of command history.

~~~python
from getpass import getpass
from urllib.request import Request, urlopen

request = Request(
    "http://localhost:8080/api/v1/heartbeat",
    method="POST",
    headers={"X-Heartbeat-Token": getpass("Heartbeat token: ")},
)
with urlopen(request, timeout=5) as response:
    print(response.status)
~~~

Expect HTTP **202**. Check the latest reading on the dashboard. Open Investigation, choose the 15-minute window and move through the timeline. To compare two sources, repeat the exercise with a second heartbeat and pin both sources in the timeline.

The optional Go agent requires an HTTPS endpoint and its own credential. You can evaluate the demo without connecting an external server. External notifications require separate configuration.

## Troubleshooting and shutdown

~~~sh
docker compose --env-file .env -f deploy/docker-compose.yml logs --tail 80 backend monitor-worker frontend
docker compose --env-file .env -f deploy/docker-compose.yml down
~~~

The second command stops the stack and keeps the data volumes. Run the startup command again to resume. Review logs for sensitive information before sharing them.

- **Port conflict** — free ports 3000 and 8080 before startup.
- **Sign-in fails** — check API readiness. The bootstrap password does not reset an existing administrator account.
- **No readings** — check the worker, organization, selected environment and time window.
- **Font download fails** — check whether Docker can reach Google Fonts.

## Optional report integration

The default installation includes the security simulation. **Query cvENGINE** can read an existing report provider using a project-specific, read-only credential. The connector reads stored findings and never starts scans. Automatic collection is off by default. Administrators can select 15 minutes, 1 hour, 6 hours or 24 hours. High and critical active CVEs open internal incidents that require manual resolution.

The [managed report profile](deploy/cvengine) is separate from Docker Compose. It requires a dedicated service, PostgreSQL, TLS and a local management socket. Its public configuration uses the reserved host `reports.example.test`. Replace that placeholder consistently in the service configuration and bridge before enabling it in an isolated environment. The guided demo needs none of these steps. Never paste live credentials into the local HTTP demo.

## Developer checks

For native development, use Java 21+, Node.js 22 and Go 1.23+. Start in the repository root. On Windows, replace `./mvnw` with `.\mvnw.cmd`.

~~~sh
cd backend
./mvnw -Dtest=AlertServiceTests,EventQueryServiceTests test
cd ../frontend
npm ci
npm run typecheck
npm run lint
npm test -- investigation
npx playwright install chromium
npm run test:e2e -- --project=mobile-chromium -g investigation
cd ../agent
go test ./internal/agent -run TestLoadConfig
go vet ./...
~~~

The manual [Local demo workflow](.github/workflows/demo.yml) builds the stack on Linux with disposable credentials. It checks all six services, API readiness, password rotation, login through the frontend proxy, repeatable sample loading and the investigation timeline through the authenticated API. It then signs in with Chromium, checks six tour views at desktop and phone widths, and saves screenshots in the `tour` artifact for three days.

## Demo boundaries

The local configuration uses HTTP on loopback and development cookies. The databases expose no host ports. Keep this Compose stack off the public internet. Use synthetic data and monitor only authorized targets. A production deployment requires a separate review of TLS, secret management, network isolation, data retention and recovery.
