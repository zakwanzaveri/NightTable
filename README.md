# NightTable

Karachi after-hours surplus food safety and civic hub routing network.

## Local setup

1. Install Node.js 20 or newer and run `npm install`.
2. Copy `.env.local.example` to `.env.local` and add the Supabase URL, anon key, service-role key, and Gemini API key.
3. Run `supabase/schema.sql` in the Supabase SQL editor.
4. Run `npm run dev`, then send `POST http://localhost:3000/api/setup-demo` to seed demo accounts, civic hubs, and the sample dispatch.

The browser Supabase client uses only the public URL and anon key. Service-role and Gemini credentials are accessed only by server routes. Food thumbnails are compressed in the browser to base64 data URLs capped at 150 KiB; the app does not configure Supabase Storage.

The interface supports English and Urdu (RTL), real Supabase sign-in/sign-up, and a three-step donor flow. Maps use Leaflet, CARTO/OSM tiles, Nominatim address search, and OSRM road routing with a Haversine fallback. `supabase/schema.sql` installs a profile-on-signup trigger in addition to the Phase 1 tables and RLS.

Read `BUILD_STATE.md` for the API contracts, database tables, seeded demo account emails, and phase verification status.
