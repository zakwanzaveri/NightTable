# NightTable Phase 3 Handoff

## Status

Phases 1–3 are implemented. The app uses the Next.js App Router, strict TypeScript, Tailwind CSS, Supabase SSR, and server-only service-role access. Phase 3 adds the live rider mission flow, multi-hub night desk and QR/PIN verification, live impact/custody dashboard, and civic hub onboarding. Run the schema and exercise authenticated database workflows against configured Supabase credentials before deployment.

## Important files

- `src/app/layout.tsx` — root metadata and Plus Jakarta Sans / Noto Sans Arabic font setup.
- `src/app/page.tsx`, `src/app/globals.css` — bilingual landing page and shared emerald/white styles.
- `src/app/login/page.tsx` — static login route with a Suspense boundary.
- `src/app/login/LoginForm.tsx`, `src/app/login/LoginLoading.tsx` — email/password auth, signup/role selection, and one-click staged demo auth.
- `src/app/donor/page.tsx` — progressive three-step donor flow, live safety recalculation, dispatch confirmation, and Realtime tracking.
- `src/app/rider/page.tsx` — vehicle filter, live mission feed, safe countdown, pickup checklist/PIN, realtime status, road map, and QR/drop-off PIN pass.
- `src/app/hub/page.tsx` — selectable civic hubs, night status/demand controls, incoming missions, QR camera/PIN/demo verification.
- `src/app/impact/page.tsx` — four live KPIs, full paginated custody timeline, and map-based civic hub onboarding.
- `src/components/Navbar.tsx` — language control, role navigation, profile badge, and account switching.
- `src/components/DemoQuickLogin.tsx` — shared initialize-if-needed and one-click real demo sign-ins on `/` and `/login`.
- `src/components/KarachiMap.tsx`, `src/components/KarachiMapClient.tsx` — dynamic client-only Leaflet maps, picker/dispatch modes, OSRM route, and Haversine fallback.
- `src/components/SafeCountdown.tsx` — client-only ticking safe-window timer with localized Urdu digits.
- `src/app/api/setup-demo/route.ts` — service-role demo account, hub, and sample dispatch setup.
- `src/app/api/analyze-food/route.ts` — Gemini Vision detection and structured manual-review fallback.
- `src/app/api/batches/route.ts` — create batches and read active/recent batch records.
- `src/app/api/dispatches/claim/route.ts` — conditional atomic dispatch claim.
- `src/app/api/dispatches/pickup/route.ts` — PIN-verified pickup and required partial-rescue safety confirmation.
- `src/app/api/verify-handover/route.ts` — QR/PIN handover verification and demand update.
- `src/app/api/hubs/route.ts` — list, onboard, and update assigned civic hubs.
- `src/lib/types.ts` — shared row and engine result types.
- `src/lib/safetyEngine.ts` — pure deterministic dish and batch triage.
- `src/lib/dispatchMatcher.ts` — Haversine distance, night ETA, feasibility scoring, and vehicle selection.
- `src/lib/i18n.tsx` — typed English/Urdu translations, provider, persisted language choice, and RTL document direction.
- `src/lib/donorPhoto.ts` — donor image compression to 800px JPEG base64 capped at 150 KiB.
- `src/lib/imageCompression.ts` — reusable browser WebP compression to a base64 data URL no larger than 150 KiB.
- `src/lib/api.ts` — API input/identity helpers.
- `src/lib/supabase/client.ts`, `server.ts`, `admin.ts` — browser, cookie-aware server, and server-only service-role clients.
- `supabase/schema.sql` — idempotent tables, indexes, policies, Karachi civic hub seeds, and Realtime publication setup.
- `.env.local.example` — required environment variable names (no secrets).

## Database

`profiles`, `hubs`, `food_batches`, `batch_dishes`, `dispatches`, and `custody_logs` are created by `supabase/schema.sql`. The schema enables RLS, creates a signup trigger that writes the selected role/name into `profiles`, seeds the six specified Karachi civic hubs without duplicating matching names, and adds `food_batches`, `dispatches`, `hubs`, and `custody_logs` to `supabase_realtime`. There is no Supabase Storage bucket or Storage configuration. Custody logs have no update/delete policies. Hub update/onboarding APIs require an authenticated hub manager with an assigned hub; the API permits that manager to select and operate any verified hub for the staged multi-hub workflow.

## Phase 2 behavior and routes

- `I18nProvider` exposes `EN | اردو`, persists the selected language in local storage, updates `html.lang`, and sets `html.dir` to `rtl` for Urdu. UI strings and safety labels are available in natural Urdu script.
- `/` presents the midnight-rescue steps, Donor/Rider/Hub Desk workspaces, and the shared staged demo sign-in card; `/login` supports real Supabase sign-in/sign-up and the same three one-click demo-account sign-ins. Demo setup is called only when local demo readiness is absent; a failed quick login reinitializes once and retries.
- `/donor` has one wizard step visible at a time: compressed JPEG photo or manual examples, free-text venue/address with Nominatim search/GPS/map pin, cooking time/storage/hygiene, editable dish-by-dish triage, matching hub, dispatch, pickup PIN, and Realtime status tracker. Photo analysis uses the existing `POST /api/analyze-food` contract; dispatch uses the existing `POST /api/batches` contract and recalculates safety on the server.
- `KarachiMap` imports its client component with `next/dynamic` and `ssr: false`; the client loads Leaflet CSS. Picker mode sets a single pickup point. Dispatch mode defaults to pickup+matched-hub pins, fetches a real OSRM driving route, falls back to Haversine ETA/distance, and offers an opt-in all-hubs layer.
- `/rider` calls the existing dispatch claim, pickup, and handover APIs. `/hub` calls the existing hub list/update APIs for the manager's assigned hub. `/impact` derives its counts from the existing batch and hub read APIs. No additional backend endpoints were added in Phase 2.

## API contracts

- `POST /api/setup-demo` — no body. Ensures the three auto-confirmed demo accounts (`donor@nighttable.pk`, `rider@nighttable.pk`, `hub@nighttable.pk`, password `NightTable123!`), six hubs, and one sample dispatch when there are no batches. Returns `{ ok, accounts: [{ email, id }], hubs_ensured, sample_dispatch_created }`.
- `POST /api/analyze-food` — body `{ imageBase64, hoursSinceCooked, storageType, hygiene: { hygiene_sealed, hygiene_clean_utensils, hygiene_dairy_separated } }`. Returns dish triage, `fallback_used`, and `needs_manual_review`; image-detection/API failures return an empty triage with manual review required.
- `POST /api/batches` — authenticated donor; body `{ venue_name, address_text, lat, lng, thumbnail_base64?, hours_since_cooked, storage_type, hygiene, dishes: [{ name, category, estimated_servings, ai_confidence?, source? }] }`. Server recalculates safety. Returns `{ batch, dishes, dispatch, hub, triage }` (201); blocked or unroutable batches are rejected (422). Sensitive PIN/token columns are not included by `GET`.
- `GET /api/batches` — returns `{ batches, nextOffset }` with joined dish, dispatch/hub, and custody-log data in 100-row pages. Default view contains active batches and records from the last seven days; `?history=all&offset=N` pages the full audit history. Pickup PIN is never returned. QR token/drop-off PIN are returned only to an authenticated hub manager or the rider assigned to that dispatch.
- `POST /api/dispatches/claim` — authenticated rider; body `{ dispatchId }`. Returns `{ dispatch, batch }`; competing claims receive 409.
- `POST /api/dispatches/pickup` — assigned rider; body `{ dispatchId, pickupPin, safetyGateConfirmed }`. Returns `{ dispatch, batch }`.
- `POST /api/verify-handover` — assigned rider or assigned hub manager; body `{ qrToken }` or `{ batchId, dropoffPin }`; hub managers also send the selected `{ hubId }`. Returns `{ batch, dispatch }`; requires in-transit status and an unexpired safe window.
- `GET /api/hubs` — returns `{ hubs }` for verified civic hubs.
- `POST /api/hubs` — authenticated hub manager assigned to a hub; body `{ name, area, lat, lng, contact_desk?, capacity_meals?, is_open_night? }`. Adds a verified civic hub and returns `{ hub }` (201).
- `PATCH /api/hubs` — authenticated hub manager assigned to a hub; body `{ hubId, is_open_night?, current_demand_meals? }`. The selected verified hub can be any civic hub; demand presets are saved immediately.

Protected API routes require a valid Supabase session and a matching `profiles.role`. `GET /api/batches` only projects QR/drop-off credentials for the assigned rider or a hub manager, and never returns the pickup PIN. Hub managers can verify only a batch whose selected hub matches the dispatch destination. The setup endpoint requires `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`; client auth also requires `NEXT_PUBLIC_SUPABASE_ANON_KEY`; Gemini analysis requires `GEMINI_API_KEY` for AI detection, otherwise it gracefully requests manual review.

## Phase 3 behavior

- `/rider` persists the selected vehicle to the rider profile, filters open dispatches by vehicle and open destination, and listens to `dispatches`/`food_batches` Realtime changes. Active missions show a ticking safe-window clock, route map, Google Maps links, safe/discard pack checklist, mandatory partial-rescue safety confirmation, pickup PIN entry, and assigned-rider QR/drop-off PIN credentials.
- `/hub` defaults to the manager's assigned hub and allows selecting any verified civic hub. Night status and the 50/100/150/200 demand presets save through `PATCH /api/hubs`; incoming assigned/in-transit missions update from Realtime. QR scanning imports `html5-qrcode` only when started in the browser; PIN and active-demo verification use the same handover endpoint. The server verifies that selected `hubId` matches the dispatch destination.
- `/impact` computes delivered safe meals, discarded food items, active rescues, and verified hubs from current database records. It loads rescue history using 100-row pages, shows immutable custody events (including newly recorded `SAFETY_CHECKED` events), and falls back to created/safety timestamps for older batches missing those entries. Hub managers can add verified civic hubs with a clickable Karachi map pin and open-tonight setting.
- `custody_logs` is included in the idempotent Realtime publication setup. Batch creation now appends `BATCH_CREATED` and `SAFETY_CHECKED` custody events. The impact page subscribes to batch, dispatch, hub, and custody changes.
- `src/components/SafeCountdown.tsx` updates every second in the browser and formats countdown digits for Urdu without reading `window` during server rendering.

## Verification

- Project scaffold created with Next.js App Router, TypeScript, Tailwind CSS, and ESLint.
- TypeScript strict mode is enabled.
- `npm run lint` passed after Phase 3 changes.
- `npx tsc --noEmit` passed after Phase 3 changes.
- `npm run build` passed; Next.js 16.5.3 compiled and prerendered the site with all app pages and API handlers.
- English and Urdu translation key parity passed (291 strings per locale).
- `next.config.ts` has only the required Turbopack CSS/root configuration; no Vercel-incompatible custom server configuration is present.
- Supabase schema application, demo-user creation, camera permissions, and database-backed auth/Realtime flows still require validation against the target Supabase project/browser.

## Vercel deployment notes

- Configure `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `GEMINI_API_KEY` in the Vercel project environment; never expose the service-role or Gemini key as a `NEXT_PUBLIC_*` variable.
- Apply `supabase/schema.sql` to the target Supabase project before using the app, and confirm the `supabase_realtime` publication includes the four app tables.
- No Supabase Storage bucket is required. Photo analysis uses client-compressed base64 JPEG payloads.
- The production `npm run build` passed locally. Supabase credentials and a deployed Vercel preview were not available for live integration verification.
