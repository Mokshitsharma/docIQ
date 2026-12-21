# Deploy docIQ for free: Render + Vercel + MongoDB Atlas

Backend: Render free web service (Docker), from `render.yaml`.
Frontend: Vercel Hobby (free). It forwards `/api/*` to Render, so no CORS setup is needed.
Database: MongoDB Atlas M0 (free).

## 1. Database: MongoDB Atlas M0

1. cloud.mongodb.com -> create a free **M0** cluster.
2. Database Access: add a user with a password. Network Access: allow `0.0.0.0/0` (Render has no fixed IP on the free plan).
3. Connect -> Drivers: copy the connection string and put the database name in it, e.g. `mongodb+srv://user:pass@cluster.mongodb.net/dociq`.

Without `MONGO_URI` the API still starts with an in-memory database, but uploads vanish on every restart.

## 2. Backend: Render

1. render.com -> New -> **Blueprint** -> pick `Mokshitsharma/docIQ`. It reads `render.yaml` (branch `hardening-gaps`, free plan).
2. When asked, set `MONGO_URI` to the Atlas string. Leave `GROQ_API_KEY` empty for extractive answers (no key needed). `DEMO_WORKSPACE_KEY` is generated.
3. Wait for the build (about 5-10 minutes). Check `https://<service>.onrender.com/api/workspaces/demo` returns the demo workspace.

For written answers: set `GROQ_API_KEY` and `LLM_PROVIDER=groq` in the service's Environment. The image caps LLM spend at $0.10 per workspace and $0.50 in total a day; past that, answers fall back to extractive.

## 3. Frontend: Vercel

1. vercel.com -> Add New Project -> import `Mokshitsharma/docIQ`, **Root Directory `frontend`**.
2. Environment variable: `BACKEND_URL` = `https://<service>.onrender.com`
3. Settings -> Git -> Production Branch: `hardening-gaps`. Deploy.

## Free-tier behaviour

- Render free services sleep after 15 idle minutes; the first visit after that waits about a minute. Sleeping uses no instance hours (750 a month per account, shared with the other services).
- 512 MB RAM: the image uses the light local embedder (not MiniLM) and parses PDFs with a 192 MB heap cap.
- Uploaded originals sit on the container's disk and vanish on restart; their text and answers stay in MongoDB, only the download link breaks.
- Demo limits (in the Dockerfile): 5 MB and 100 pages per file, 20 documents per workspace, 300 questions a day, 50 new workspaces a day and 5 an hour per IP.
- Workspace keys live in the visitor's browser. Clearing site data loses access to their own workspaces.
