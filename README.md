# ConnectHub — Social Media Platform

Full-stack social media platform built with **React + Vite + TypeScript + Tailwind CSS**, **Node.js + Express.js**, **Supabase (PostgreSQL, Auth, Realtime, Storage)**, and **WebRTC** for live audio, video, and group video calling.

## Project Structure

```
connecthub/
├── client/                  # React + Vite + TypeScript + Tailwind CSS frontend
│   ├── src/
│   │   ├── components/      # Logo, AppLayout, PostCard, StoryViewer, CreateMediaModal, CallModal
│   │   ├── context/         # AuthContext, ThemeContext, CallContext (WebRTC)
│   │   ├── lib/             # Supabase client, typed API wrapper
│   │   ├── pages/           # Landing, Auth, Onboarding, Feed, Explore, Reels, Profile, Chat, Alerts, Activity, Settings, Admin
│   │   └── types/           # TypeScript domain interfaces
│   └── vercel.json          # Vercel SPA routing config
├── server/                  # Node.js + Express.js REST API & WebSocket WebRTC signaling server
│   ├── src/
│   │   ├── config/          # Environment & Supabase client factory
│   │   ├── middleware/      # Auth, Admin guard, Rate limiting, Zod validation
│   │   ├── routes/          # auth, profiles, posts, stories, reels, chat, calls, notifications, explore, reports, settings, upload, admin
│   │   └── services/        # Authenticated WebSocket WebRTC signaling relay (/ws/signaling)
│   ├── tests/               # Node automated API & security test suite
│   └── Dockerfile
├── supabase/
│   └── migrations/          # SQL migrations (schema, RLS policies, storage buckets, triggers)
├── .env.example             # Environment configuration template
├── .gitignore
└── render.yaml              # Render backend deployment config
```

## 1. Supabase Database & Storage Setup

1. Create a new Supabase project at [https://supabase.com](https://supabase.com).
2. Open the **SQL Editor** in your Supabase Dashboard and execute `supabase/ALL_MIGRATIONS.sql` (or run the four numbered files under `supabase/migrations/` in order: `001_initial_schema.sql`, `002_rls_policies.sql`, `003_storage_buckets.sql`, `004_functions_and_triggers.sql`).
3. Copy `.env.example` to `.env` inside `connecthub/` and fill in:
   - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server-only!)
   - `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_URL=http://localhost:5000`
4. To grant administrator access to a user, insert their profile UUID into `public.admin_roles` from the Supabase SQL Editor:
   ```sql
   INSERT INTO public.admin_roles (user_id, role)
   VALUES ('YOUR_USER_UUID', 'super_admin');
   ```

## 2. Run Locally (Single Integrated URL: http://localhost:5000)

```bash
# 1. Install dependencies (first time only)
cd connecthub
npm run install:all

# 2. Build frontend and start the integrated server on http://localhost:5000
npm run build && npm start
# Or simply:
npm run dev
```

Open **http://localhost:5000** — Express serves the React app, REST API (`/api/*`), and WebRTC WebSocket signaling (`/ws/signaling`) from the same port.

## 3. Run Automated Tests & Production Build

```bash
# Backend API & Security tests
npm --prefix server test

# Frontend unit tests
npm --prefix client test

# Frontend TypeScript & Vite production build
npm --prefix client run build
```

## 4. Production Deployment

- **Frontend (Vercel)**: Import `connecthub/client` on Vercel, set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `VITE_API_URL` (your deployed Render backend URL). `vercel.json` handles SPA routing.
- **Backend (Render)**: Deploy using `connecthub/render.yaml`, set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `CLIENT_URL`, `CORS_ORIGINS`, and optional `WEBRTC_TURN_*` credentials.
