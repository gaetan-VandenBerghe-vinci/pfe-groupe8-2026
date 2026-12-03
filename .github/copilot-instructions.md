# Copilot instructions

## Repository shape

This repository contains two independently run applications:

- `backend/` is a Rust 2024 Axum API. `main.rs` creates a PostgreSQL pool and shared `AppState`, then mounts router modules from `controllers/`. Handlers delegate database work to `services/`, and request/response types live in `models/`.
- `frontend/` is an Angular standalone application. `src/main.ts` bootstraps `App` with providers from `app.config.ts`; routes are in `app.routes.ts`, and API-facing types and HTTP calls live in `src/app/models/` and `src/app/services/`.
- PostgreSQL is defined in `backend/compose.yaml`. The backend reads `DATABASE_URL` (through `dotenvy`) and binds to port `3000`. SQL setup files are under `backend/migration/`; startup does not apply them automatically.

The frontend schedule service targets port `3000` and expects `/seances` to return `Seance[]` JSON, with optional `activite`, `du`, and `au` filters. The backend mounts that API from `controllers/seances.rs`; keep its response fields and French names aligned with `frontend/src/app/models/aqualine.model.ts`. `/reservations/temporaire` is a read-only development endpoint for the seeded temporary client; its seed SQL is a manual development script, not an automatically applied migration.

## Build, test, and lint

Run commands from the indicated application directory:

| Purpose | Command |
| --- | --- |
| Backend build | `cd backend && cargo build` |
| Backend tests | `cd backend && cargo test` |
| One Rust test (replace with a test-name filter) | `cd backend && cargo test <test_name>` |
| Rust formatting check | `cd backend && cargo fmt --check` |
| Rust lint | `cd backend && cargo clippy --all-targets -- -D warnings` |
| Start the frontend | `cd frontend && npm start` |
| Frontend production build | `cd frontend && npm run build` |
| Frontend tests | `cd frontend && npm test` |
| One frontend test | `cd frontend && npm test -- --filter "should create the app"` |
| Frontend tests in one spec file | `cd frontend && npm test -- --include app/app.spec.ts` |

There is no configured frontend lint script. Angular unit tests use Vitest.

## Project conventions

- For backend features, follow the existing module flow: define serializable/extractable data in `models`, put SQL operations in `services`, expose Axum handlers and route construction in `controllers`, and mount the router in `main.rs`. Use the shared `AppState` for database access and update SQL setup under `backend/migration/` when the schema changes.
- Keep frontend API contracts in the model interfaces and use the shared `AqualineService`/Angular `HttpClient` for API calls rather than duplicating requests in components. The project uses strict TypeScript settings; preserve typed contracts and avoid `any`.
- Frontend components are standalone and use separate HTML and SCSS files. Follow the Angular-specific guidance in `frontend/AGENTS.md`; in particular, maintain WCAG AA accessibility and use the existing Angular patterns for state and templates.
- User-facing content is French, and the seance model/API fields use the existing French names (including snake_case fields). Preserve these names across frontend/backend boundaries unless deliberately changing the contract on both sides.
- Frontend formatting is configured in `frontend/.prettierrc` (100-column width, single quotes).
