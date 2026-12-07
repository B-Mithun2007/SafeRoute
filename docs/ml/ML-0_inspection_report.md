# ML-0 Repository Inspection Report

**Repository:** `https://github.com/B-Mithun2007/SafeRoute.git`  
**Inspected Branch (`git branch --show-current`):** `feature/ai-ml`  
**HEAD Commit (`git log --oneline -3`):** `556701c merge: integrate latest frontend with backend authentication`

---

## 1. Remote Branches and Latest Commit Hashes

Observed via `git fetch origin`, `git branch -a -v`, and `git show-ref`:

| Remote Ref | Latest Commit Hash | Commit Summary (`git branch -a -v`) |
| :--- | :--- | :--- |
| `origin/main` | `46c11bebdd067c4e6ae3e5fda96d17eaa4430bef` | `feat: initialize SafeRoute-AI project architecture` |
| `origin/HEAD` | `46c11bebdd067c4e6ae3e5fda96d17eaa4430bef` | Points to `origin/main` |
| `origin/feature/backend-ml` | `6de127faf9af76467095ded1314c5e893baf5c49` | `Complete Phase 1 FastAPI backend foundation` |
| `origin/feature/frontend` | `53525408244ffe5923f20b969dc11b5785aee493` | `feat(frontend): update SafeRoute frontend interface and functionality` |
| `origin/integration/frontend-backend` | `556701ccd6434e90d279ad1693d79dcb0791b2bc` | `merge: integrate latest frontend with backend authentication` |
| `origin/feature/ai-ml` | `556701ccd6434e90d279ad1693d79dcb0791b2bc` | `merge: integrate latest frontend with backend authentication` |

---

## 2. Database Tables: `incident_reports` and `safety_zones`

Defined in `backend/app/models/spatial.py` and migrated in `backend/alembic/versions/24a44652bb9a_initial_postgresql_postgis_schema.py`.

### 2.1 `incident_reports` (`IncidentReport` in `backend/app/models/spatial.py`)

| Column Name | SQLAlchemy / Migration Type | Nullable | Range / Constraints / Default |
| :--- | :--- | :--- | :--- |
| `id` | `Integer` (`sa.Integer()`) | `False` | Primary key, `autoincrement=True`; no explicit min/max check constraint in `backend/app/models/spatial.py` or `backend/alembic/versions/24a44652bb9a_initial_postgresql_postgis_schema.py` |
| `location` | `Geometry(geometry_type='POINT', srid=4326)` (`dimension=2` in `backend/alembic/versions/24a44652bb9a_initial_postgresql_postgis_schema.py`) | `False` | WGS 84 / SRID 4326 2D geographic point; no SQL lat/lng bounds constraint in `backend/app/models/spatial.py` |
| `incident_type` | `String(100)` (`sa.String(length=100)`) | `False` | Up to 100 chars; indexed (`ix_incident_reports_incident_type`); comment in `backend/app/models/spatial.py` lists examples `theft, accident, flooding` (no enum/check constraint) |
| `description` | `Text` (`sa.Text()`) | `True` | Unbounded optional text (`backend/app/models/spatial.py`) |
| `severity` | `Integer` (`sa.Integer()`) | `False` | ORM default `1`; comment in `backend/app/models/spatial.py` documents range `1 (low) to 5 (high)`, with no SQL `CHECK` constraint in `backend/alembic/versions/24a44652bb9a_initial_postgresql_postgis_schema.py` |
| `is_verified` | `Boolean` (`sa.Boolean()`) | `False` | Boolean (`True` / `False`), ORM default `False` (`backend/app/models/spatial.py`) |
| `is_active` | `Boolean` (`sa.Boolean()`) | `False` | Boolean (`True` / `False`), ORM default `True` (`backend/app/models/spatial.py`) |
| `reported_at` | `DateTime(timezone=True)` (`sa.DateTime(timezone=True)`) | `False` | Timezone-aware UTC timestamp, ORM default `datetime.now(timezone.utc)` (`backend/app/models/spatial.py`) |

### 2.2 `safety_zones` (`SafetyZone` in `backend/app/models/spatial.py`)

| Column Name | SQLAlchemy / Migration Type | Nullable | Range / Constraints / Default |
| :--- | :--- | :--- | :--- |
| `id` | `Integer` (`sa.Integer()`) | `False` | Primary key, `autoincrement=True`; no explicit min/max check constraint in `backend/app/models/spatial.py` or `backend/alembic/versions/24a44652bb9a_initial_postgresql_postgis_schema.py` |
| `name` | `String(200)` (`sa.String(length=200)`) | `False` | Up to 200 chars; indexed (`ix_safety_zones_name`) (`backend/app/models/spatial.py`, `backend/alembic/versions/24a44652bb9a_initial_postgresql_postgis_schema.py`) |
| `description` | `Text` (`sa.Text()`) | `True` | Unbounded optional text (`backend/app/models/spatial.py`) |
| `boundary` | `Geometry(geometry_type='POLYGON', srid=4326)` (`dimension=2` in `backend/alembic/versions/24a44652bb9a_initial_postgresql_postgis_schema.py`) | `True` | WGS 84 / SRID 4326 2D polygon geometry (`backend/app/models/spatial.py`) |
| `safety_score` | `Float` (`sa.Float()`) | `True` | Comment in `backend/app/models/spatial.py` documents normalized range `[0.0, 1.0]` (`1.0 = highest reported safety`), with no SQL `CHECK` constraint in `backend/alembic/versions/24a44652bb9a_initial_postgresql_postgis_schema.py` |
| `is_active` | `Boolean` (`sa.Boolean()`) | `False` | Boolean (`True` / `False`), ORM default `True` (`backend/app/models/spatial.py`) |
| `created_at` | `DateTime(timezone=True)` (`sa.DateTime(timezone=True)`) | `False` | Timezone-aware UTC timestamp, ORM default `datetime.now(timezone.utc)` (`backend/app/models/spatial.py`) |
| `updated_at` | `DateTime(timezone=True)` (`sa.DateTime(timezone=True)`) | `False` | Timezone-aware UTC timestamp, ORM default and `onupdate` `datetime.now(timezone.utc)` (`backend/app/models/spatial.py`) |

---

## 3. API Endpoints Registered in `backend/app/main.py`

In `backend/app/main.py` (lines 121–165), the following endpoints are actually registered via `app.include_router(...)` and `@app.get("/")`:

| Method | Path | Handler / Router Source |
| :--- | :--- | :--- |
| `GET` | `/` | `read_root()` directly in `backend/app/main.py` |
| `GET` | `/api/health` | `api_health_check()` via `health_router` (`backend/app/routes/health.py`, registered in `backend/app/main.py` and exported in `backend/app/routes/__init__.py`) |
| `POST` | `/api/auth/register` | `register()` via `auth_router` (`backend/app/routes/auth.py`, registered in `backend/app/main.py` and exported in `backend/app/routes/__init__.py`) |
| `POST` | `/api/auth/login` | `login()` via `auth_router` (`backend/app/routes/auth.py`, registered in `backend/app/main.py` and exported in `backend/app/routes/__init__.py`) |
| `GET` | `/api/db-health` | `db_health_check()` via `db_health_router` (`backend/app/routes/db_health.py`, registered in `backend/app/main.py` and exported in `backend/app/routes/__init__.py`) |

*(Note: `backend/app/main.py` also exposes FastAPI's built-in `/docs` and `/redoc`. Although `README.md` and `docs/API_DOCUMENTATION.md` mention `/health` and planned `/api/v1/*` routes, only the five routes above are registered in `backend/app/main.py`.)*

---

## 4. Presence of Key Features in Pushed Code

Verified via `git ls-files`, `git grep` across all five remote branches (`origin/main`, `origin/feature/frontend`, `origin/feature/backend-ml`, `origin/integration/frontend-backend`, `origin/feature/ai-ml`), and file inspection:

| Component | Exists in Pushed Code? | Evidence (File Path / Command Output) |
| :--- | :--- | :--- |
| **OSRM integration** | **No** — Not found in pushed code | `git grep -n -i -E "osrm\|routes/evaluate\|risk_score\|DecisionTree"` only matched environment config placeholders in `backend/.env.example` (`OSRM_BASE_URL`, `OSRM_TIMEOUT_SECONDS`) and a `requirements.txt` comment on `origin/feature/backend-ml`. `backend/app/services/__init__.py` is docstring-only and no OSRM client exists in `git ls-files`. |
| **PostGIS spatial analysis** | **No** — Not found in pushed code | ORM tables exist in `backend/app/models/spatial.py` and `backend/alembic/versions/24a44652bb9a_initial_postgresql_postgis_schema.py`, and `check_postgis()` in `backend/app/database/session.py` runs `SELECT PostGIS_Full_Version()` for `backend/app/routes/db_health.py`. However, `git grep -n -i -E "ST_\|IncidentReport\|SafetyZone\|safety-score\|reports" ... -- backend/ ml/` found zero PostGIS spatial queries or analysis functions in `backend/` or `ml/`. |
| **Rule-based risk scorer** | **Yes (starter heuristic only in `ml/predict.py`; No in `backend/`)** | `ml/predict.py` defines `calculate_heuristic_safety_score()`, `determine_risk_level()`, `predict_safety_score()`, and `evaluate_route_segments()`. Nothing in `backend/app/services/__init__.py`, `backend/app/routes/`, or `backend/app/main.py` implements or calls a rule-based risk scorer. |
| **`POST /api/v1/routes/evaluate`** | **No** — Not found in pushed backend code | `git grep` across all remote branches only found `/api/v1/routes/evaluate` in `docs/API_DOCUMENTATION.md` (planned endpoint spec) and `frontend/src/services/routeService.ts` (client `apiClient.post` call). No backend router defines `/api/v1/routes/evaluate` in `backend/app/routes/` or `backend/app/main.py`. |

---

## 5. `ml/predict.py` Calculation, Expected Features, and Database Alignment

### 5.1 What `ml/predict.py` Calculates
- `calculate_heuristic_safety_score(features)` in `ml/predict.py` computes a score clamped to `[0.0, 100.0]` (rounded to 1 decimal place), starting from `base_score = 75.0`:
  - `lighting_rating` (default `0.5`): adds `(lighting - 0.5) * 30.0` (`±15.0` pts over `[0.0, 1.0]`).
  - `is_night` (default `0`): subtracts `15.0` pts when non-zero.
  - `crowd_density` (default `0.5`): adds `(crowd - 0.5) * 20.0` (`±10.0` pts over `[0.0, 1.0]`).
  - `historical_incidents_nearby` (default `0`): subtracts `min(incidents * 5.0, 30.0)` pts.
- `determine_risk_level(score)` in `ml/predict.py` maps the numerical score to `"LOW_RISK"`, `"MODERATE_RISK"`, `"ELEVATED_RISK"`, or `"HIGH_RISK"`.
- `predict_safety_score(features, model_path="ml/models/safety_model.joblib")` in `ml/predict.py` attempts `load_trained_model(model_path)`. No serialized model exists on disk (`Get-ChildItem -Path ml -Recurse -Force` shows no `ml/models/` directory, and `.gitignore` excludes `ml/models/*.joblib` and `*.pkl`). When no model is loaded, it falls back to `calculate_heuristic_safety_score(features)` with `model_version="heuristic-baseline"` and `is_trained_model=False`. (Even if a model file were present, the `if model is not None:` branch in `ml/predict.py` currently has a `# TODO` placeholder returning hardcoded `raw_score = 80.0`.)
- `evaluate_route_segments(segments, model_path)` in `ml/predict.py` calls `predict_safety_score` per segment and returns the arithmetic mean as `overall_safety_score`, `overall_risk_level`, `segment_count`, and `segments` (or `0.0` and `"UNKNOWN"` when `segments` is empty).

### 5.2 Input Features Expected by `ml/predict.py` vs. Database Schema
Expected keys documented in `predict_safety_score()` and `__main__` in `ml/predict.py`:

| Expected Input Feature | Type / Range in `ml/predict.py` | Exists in Database (`backend/app/models/spatial.py`, `backend/app/models/user.py`)? |
| :--- | :--- | :--- |
| `latitude` | `float` (used in docstring & `__main__` sample; unused in `calculate_heuristic_safety_score`) | **Indirectly via PostGIS geometry**: stored as `POINT` in `incident_reports.location` and `POLYGON` in `safety_zones.boundary` (SRID 4326) in `backend/app/models/spatial.py`, not as separate float columns. |
| `longitude` | `float` (used in docstring & `__main__` sample; unused in `calculate_heuristic_safety_score`) | **Indirectly via PostGIS geometry**: same as `latitude` above (`backend/app/models/spatial.py`). |
| `lighting_rating` | `float` (`0.0` – `1.0`) | **No** — Not found in `safety_zones`, `incident_reports`, or `users` (`backend/app/models/spatial.py`, `backend/app/models/user.py`). |
| `crowd_density` | `float` (`0.0` – `1.0`) | **No** — Not found in `safety_zones`, `incident_reports`, or `users` (`backend/app/models/spatial.py`, `backend/app/models/user.py`). |
| `historical_incidents_nearby` | `int` | **Not stored as a column** — Must be computed via a spatial query against `incident_reports.location` (and `is_active` / `reported_at` / `severity`) in `backend/app/models/spatial.py`. |
| `is_night` | `int` (`0` or `1`) | **Not stored as a column** — Request-time temporal feature; historical timestamps exist only as `incident_reports.reported_at` in `backend/app/models/spatial.py`. |

*(Additional note: `ml/preprocessing.py` and `ml/train.py` reference `ml/dataset/safety_data.csv` and target column `"safety_score"`, neither of which exists in `ml/dataset/` per `Get-ChildItem -Path ml -Recurse -Force`; `safety_zones.safety_score` in `backend/app/models/spatial.py` is documented on a `[0.0, 1.0]` scale whereas `ml/predict.py` uses `[0.0, 100.0]`.)*

---

## 6. Risk-Level Labels: `ml/predict.py` vs. `frontend/src/types/route.ts`

- **`ml/predict.py`** (`determine_risk_level` and empty-segments return in `evaluate_route_segments`):
  - `score >= 75.0` → `"LOW_RISK"`
  - `50.0 <= score < 75.0` → `"MODERATE_RISK"`
  - `30.0 <= score < 50.0` → `"ELEVATED_RISK"`
  - `score < 30.0` → `"HIGH_RISK"`
  - Empty `segments` → `"UNKNOWN"`
- **`frontend/src/types/route.ts`** (`RiskLevel` union type):
  - `'LOW_RISK' | 'MODERATE_RISK' | 'ELEVATED_RISK' | 'HIGH_RISK' | 'UNKNOWN'`

All five risk-level labels match identically between `ml/predict.py` and `frontend/src/types/route.ts`.

---

## 7. Frontend Route-Evaluation Response Parsing and Fallback Defaults

In `frontend/src/services/routeService.ts` (`RouteService.evaluateRoutes`), the frontend calls `apiClient.post('/api/v1/routes/evaluate', request)` and maps each item `r` in `response.data.routes` to `RouteOption` (`frontend/src/types/route.ts`):

| Backend Response Field Read (`frontend/src/services/routeService.ts`) | Target `RouteOption` Field (`frontend/src/types/route.ts`) | Default / Fallback Value When Missing in `frontend/src/services/routeService.ts` |
| :--- | :--- | :--- |
| `r.route_id` (falls back to `r.id`) | `id` | `r.id`, or `undefined` if both `r.route_id` and `r.id` are missing/falsy |
| `r.name` | `name` | `'SafeRoute Recommended'` if `r.type === 'SAFEST'`, else `'Direct Route'` |
| `r.type` | `type` | Maps `'SAFEST'` → `'RECOMMENDED'`, `'FASTEST'` → `'FASTEST'`, otherwise (including missing) → `'ALTERNATIVE'` |
| `r.distance_meters` | `distanceMeters` | `1850` (via `\|\|`) |
| `r.estimated_duration_seconds` | `durationSeconds` | `1200` (via `\|\|`) |
| `r.safety_score` | `safetyScore` | `85` (via `\|\|`; note `0` would also trigger the `85` fallback) |
| `r.risk_level` | `riskLevel` | `'LOW_RISK'` (via `\|\|`) |
| `r.safety_factors?.incident_count_within_100m` | `reportedConcernsCount` | `0` (via `??`) |
| `r.safety_factors?.well_lit_segments_ratio` | `wellLitPercentage` | `0.8` (via `\|\|`), yielding `Math.round(0.8 * 100)` = `80` (note `0` would also trigger the `80` fallback) |
| `r.polyline` | `coordinates` | Passed to `_decodePolyline(r.polyline, request.origin, request.destination)` in `frontend/src/services/routeService.ts`, which ignores `_polyline` and returns `[origin, destination]` |
| `r.type` (for pill) | `highlightPill` | `'Best Safety Rating'` if `r.type === 'SAFEST'`, else `undefined` |

*(Note: `isBackendGenerated` is hardcoded to `true` and `description` is hardcoded to `'Evaluated by SafeRoute-AI machine learning engine.'` in `frontend/src/services/routeService.ts`. If `Config.FORCE_MOCK_API` is enabled or `apiClient.post` fails with a network error or HTTP `404` while `Config.AUTO_FALLBACK_TO_MOCK` is enabled, `frontend/src/services/routeService.ts` returns 3 static routes from `_generateSampleRoutes()`.)*

---

## 8. Open Questions for the Backend Developer

1. **Ownership of `POST /api/v1/routes/evaluate` and OSRM client (`backend/app/routes/`, `backend/app/services/`, `backend/.env.example`):** Will the backend developer build the OSRM integration (referencing `OSRM_BASE_URL` in `backend/.env.example`) and the `/api/v1/routes/evaluate` router, passing segment/route coordinates to an ML scoring interface?
2. **`init_db()` missing `IncidentReport` import (`backend/app/database/session.py`):** `init_db()` in `backend/app/database/session.py` imports `User` and `SafetyZone`, omitting `IncidentReport` (`backend/app/models/spatial.py`). Are schema changes intended to be managed solely via Alembic (`backend/alembic/versions/24a44652bb9a_initial_postgresql_postgis_schema.py`), or should `IncidentReport` also be imported in `init_db()`?
3. **Data source for `lighting_rating` and `crowd_density` (`ml/predict.py` vs. `backend/app/models/spatial.py`):** Neither `lighting_rating` nor `crowd_density` exists in `safety_zones` or `incident_reports` (`backend/app/models/spatial.py`). Should the ML service drop/replace those features, derive proxies from `safety_zones.safety_score` / OSM road attributes, or expect new DB columns/tables?
4. **Canonical scales and types (`backend/app/models/spatial.py` vs. `ml/predict.py` vs. `docs/API_DOCUMENTATION.md`):** `safety_zones.safety_score` in `backend/app/models/spatial.py` is documented as `[0.0, 1.0]`, whereas `ml/predict.py` and `docs/API_DOCUMENTATION.md` use `[0.0, 100.0]`. Similarly, `incident_reports.severity` in `backend/app/models/spatial.py` is `Integer` (`1`–`5`), whereas `docs/API_DOCUMENTATION.md` shows `"severity": "medium"`. Which scale and type should be canonical?
5. **PostGIS query contract for route/segment features (`backend/app/models/spatial.py`, `docs/API_DOCUMENTATION.md`):** Will the backend execute PostGIS spatial queries (e.g., incidents within 100 m of a route/segment for `incident_count_within_100m` in `frontend/src/services/routeService.ts` and `docs/API_DOCUMENTATION.md`) and pass those counts/attributes into `ml/predict.py`, or should the ML module query SQLAlchemy directly?
6. **Request/response contract mismatches (`frontend/src/types/route.ts`, `frontend/src/services/routeService.ts`, `docs/API_DOCUMENTATION.md`):** `frontend/src/types/route.ts` uses camelCase `travelMode` while `docs/API_DOCUMENTATION.md` uses snake_case `travel_mode`; `frontend/src/types/route.ts` declares `disclaimer` on `RouteEvaluationResponse` while `docs/API_DOCUMENTATION.md` omits it; and `frontend/src/services/routeService.ts` expects an encoded `polyline` string. What exact request/response schema and polyline encoding (polyline5 vs. polyline6) should the backend and ML layers standardize on?
7. **Authentication on routing and reporting endpoints (`backend/app/routes/auth.py`, `backend/app/main.py`):** Will `/api/v1/routes/evaluate`, `/api/v1/safety-score`, and `/api/v1/reports` require JWT authentication from `backend/app/routes/auth.py`?
8. **Training data and DB seeding (`ml/dataset/.gitkeep`, `ml/train.py`):** Is there a seed dataset planned for `safety_zones` / `incident_reports` and `ml/dataset/safety_data.csv`, or should the ML engineer generate/curate a dataset independently?
