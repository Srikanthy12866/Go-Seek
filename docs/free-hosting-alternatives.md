# Free Hosting Alternatives to Render (No Credit Card Required)

## Why Render's Free Hours Ran Out

Render's free tier provides **750 free instance hours/month** across web services.
Running 3–4 services (`go-seek-backend`, `auth-service`, `email-service`, `Atonomous-Agent`) with a 10-minute keep-alive ping (`keep-alive.yml`) keeps every service awake 24/7:

- 1 always-on service ≈ **720 hours/month** (fits inside 750 hours)
- 4 always-on services ≈ **2,880 hours/month** (exhausts the monthly quota in ~1 week)

---

## Top Free Alternatives (No Credit Card Required)

| Platform | Best For | Free Tier (No Card) | Catch / Limitations |
| :--- | :--- | :--- | :--- |
| **ClawCloud Run** | Docker, Spring Boot, multi-service backends | **\$5/month recurring credit** via GitHub login (requires GitHub account ≥ 180 days old). Runs Docker containers, Spring Boot, Postgres, and Redis without forced sleeping while within credit. | Credits are shared across CPU/RAM; tune JVM heap (`-Xmx256m`–`512m`) to stay inside budget. |
| **Hugging Face Spaces** | Docker, Python (`Atonomous-Agent`), Spring Boot | **2 vCPU + 16 GB RAM** free Docker runtime. Generous memory headroom for Java/AI workloads. | Sleeps after 48 hours of inactivity; serves HTTP on port `7860`; free tier is aimed at public spaces. |
| **Leapcell** | Node.js, Python, Go, Rust APIs | Sign in with GitHub, up to **20 serverless projects** + free PostgreSQL. Scales to zero with no idle hour burn. | Best suited for lightweight runtimes rather than heavy Spring Boot JVMs. |
| **Back4app Containers** | Lightweight Docker microservices | GitHub-connected Docker deployments, completely card-free. | Small container RAM (256 MB) on the free tier; best for Node/Python/email services rather than Spring Boot. |
| **Cloudflare Pages / Vercel** | React / Vite frontend (`Go-Seek` web UI) | Unlimited static hosting and global CDN, no credit card. | Static frontend / serverless functions only (not long-running Java backends). |

> **Note:** Platforms such as **Koyeb**, **Fly.io**, **Railway**, and **Oracle Cloud** require a credit card for identity/anti-abuse verification even on their free tiers.

---

## Recommended Split-Stack Strategy (0 Credit Cards)

Instead of putting every service under one free quota, split workloads by runtime and offload stateful services:

1. **Spring Boot services (`go-seek-backend`, `auth-service`)**
   - Deploy via Docker on **ClawCloud Run** or **Hugging Face Spaces** (16 GB RAM handles JVM workloads comfortably).
2. **Python / AI agent (`Atonomous-Agent`)**
   - Deploy on **Hugging Face Spaces** or **Leapcell**.
3. **Lightweight microservices (`email-service`)**
   - Deploy on **Leapcell** or **Back4app Containers**.
4. **Frontend (`Go-Seek` web UI)**
   - Deploy on **Cloudflare Pages** or **Vercel** (zero compute-hour consumption).
5. **Managed Database & Redis (Card-Free Tiers)**
   - **PostgreSQL:** [Neon](https://neon.tech) or [Supabase](https://supabase.com)
   - **Redis:** [Upstash](https://upstash.com) (serverless Redis; pairs cleanly with `spring-boot-starter-data-redis` / `spring-session-data-redis`)
6. **Optimize `keep-alive.yml`**
   - Disable keep-alive pings on non-critical services or schedule them only during active hours so you don't burn idle hours unnecessarily.
