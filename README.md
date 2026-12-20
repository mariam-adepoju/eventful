# Eventful API

Eventful is a NestJS 12 / TypeScript backend for event discovery, ticket purchases (Paystack), QR check-in, creator analytics, reminders, and social sharing. PostgreSQL is the source of truth; public event data and creator analytics use a cache-aside layer.

- **Live API:** https://eventful-8wj5.onrender.com/api/v1
- **Swagger docs:** https://eventful-8wj5.onrender.com/api-docs
- **Repository:** https://github.com/mariam-adepoju/eventful

> The live instance runs on a free Render plan, which sleeps after about 15 minutes of inactivity. The first request after a quiet period can take 30 to 50 seconds. Reminder emails are sent by a scheduler, so they go out once the instance is awake.

## Features

| Exam requirement | Where it lives |
| --- | --- |
| Authentication and authorization (creators and eventees) | JWT access and refresh tokens, role guards (`CREATOR`, `EVENTEE`) |
| Creators see their events and who applied | `GET /events/my-events`, `GET /events/:id/attendees` |
| Eventees see events and attend them | `GET /events`, `POST /events/:id/purchases`, `GET /tickets/me` |
| QR generated on ticket purchase, used to verify the eventee | Signed QR on each ticket, `POST /events/:id/check-in` |
| Social sharing | `GET /share/:slug/links`, `GET /share/:slug` (Open Graph page) |
| Notifications and reminders (creator and eventee set their own) | `POST /events/:id/reminders`, `POST /events/:id/my-reminders`, email via Resend |
| Creator analytics (all-time and per event, bought vs scanned) | `GET /analytics/overview`, `/analytics/events`, `/analytics/events/:id` |
| Paystack payments, creators can see payment details | `/payments/*`, `GET /analytics/payments` |
| Cache layer | Redis when `REDIS_URL` is set, in-memory otherwise |
| Rate limiting | `@nestjs/throttler` (global limit plus stricter limits on auth and purchases) |
| Unit and integration tests | Vitest unit, e2e and PostgreSQL integration suites |
| API documentation | Swagger at `/api-docs` |

## Requirements

- Node.js 22.19+
- PostgreSQL 16+ (Neon works well)
- Paystack test or live secret key
- Optional: Redis instance for a shared cache (otherwise memory cache is used)
- Optional: Resend API key for reminder emails

## Local setup

```powershell
npm ci
Copy-Item .env.example .env
```

Fill in `.env` (see the table below). Generate each secret with:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Keep `.env` private and never commit it. Then apply migrations and start the API:

```powershell
npm run db:migrate
npm run start:dev
```

Migrations live in `drizzle/` and run in order. After editing the schema, run `npm run db:generate`, review the SQL, then `npm run db:migrate`.

## Environment variables

See [.env.example](./.env.example) for the full list. The important ones:

| Variable | Required | Purpose |
| --- | --- | --- |
| `NODE_ENV` | yes | `development` or `production` |
| `PORT` | yes | HTTP port (the host provides it in production) |
| `APP_URL` | yes | Public base URL of this API with no trailing slash. Used for share URLs and the Paystack callback |
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `JWT_ACCESS_SECRET` | yes | At least 32 characters. Must differ from the refresh secret |
| `JWT_REFRESH_SECRET` | yes | At least 32 characters. Must differ from the access secret |
| `QR_SIGNING_SECRET` | yes | Signs ticket QR codes. Do not change it once tickets exist, or every issued QR stops working |
| `PAYSTACK_SECRET_KEY` | yes | Paystack secret key. Also used to verify webhook signatures |
| `REDIS_URL` | no | Enables the Redis cache. Without it a per-process memory cache is used |
| `RESEND_API_KEY` | no | Enables reminder emails. Without it, reminders are recorded as `SKIPPED` |
| `EMAIL_FROM` | no | Sender address for reminder emails |
| `CORS_ORIGINS` | no | Comma-separated allowed browser origins. Unset means any origin is allowed |
| `TEST_DATABASE_URL` | tests only | Disposable database for the integration suite |

## API documentation and health

- Swagger UI: `/api-docs` (use **Authorize** and paste a bearer access token)
- Versioned API: `/api/v1`
- Liveness: `GET /api/v1/health`
- Readiness (checks PostgreSQL): `GET /api/v1/health/ready`

Common routes:

| Method | Route | Access |
| --- | --- | --- |
| `POST` | `/api/v1/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout` | Public / authenticated |
| `GET` | `/api/v1/events` | Public discovery |
| `GET` | `/api/v1/events/slug/:slug` | Public event details |
| `GET` | `/api/v1/share/:slug/links` | Public social share links |
| `GET` | `/api/v1/share/:slug` | Public HTML share page |
| `POST` | `/api/v1/events` | Creator |
| `GET` | `/api/v1/events/my-events` | Creator |
| `POST` | `/api/v1/events/:eventId/purchases` | Eventee |
| `GET` | `/api/v1/tickets/me` | Eventee |
| `POST` | `/api/v1/events/:eventId/check-in` | Event creator |
| `GET` | `/api/v1/analytics/overview` | Creator |
| `GET` | `/api/v1/analytics/events/:eventId` | Event creator |

Share links cover WhatsApp, X, Facebook, LinkedIn, Telegram, Reddit and email. The `/share/:slug` response is HTML with Open Graph and Twitter card tags so social crawlers render previews.

## Cache behavior

| Data | TTL | Invalidation |
| --- | --- | --- |
| Public event discovery results | 20 seconds | Versioned on event update, publish, cancel, or delete |
| Public event details | 20 seconds | Versioned on event update, publish, cancel, or delete |
| Creator analytics | 15 seconds | Expires naturally |

Payment, ticket, inventory, check-in and payment-list data are never cached. If the cache store fails, the API falls back to a normal database read. Set `REDIS_URL` to share the cache across instances; without it each process uses its own memory cache.

## Tests and build

```powershell
npm run build
npm test
npm run test:e2e
```

- **Unit tests:** services and pure rule functions (Vitest).
- **e2e tests:** the HTTP app with mocked persistence.
- **Integration tests (`test:integration`):** verify concurrent ticket reservations and reminder limits against a real PostgreSQL database, including transactions and advisory locks. They never use `DATABASE_URL`. Configure a disposable database whose name includes `test`:

```powershell
$env:TEST_DATABASE_URL = "postgresql://<user>:<password>@localhost:5432/eventful_test"
npm run test:integration
```

The suite applies pending migrations and removes the rows it creates. Never point `TEST_DATABASE_URL` at a development or production database.

## Deployment (Render)

The live service uses a Render Web Service with Neon PostgreSQL and optional Upstash Redis.

1. **Build command:** `npm ci --include=dev && npm run build`
2. **Start command:** `npm run start:prod` (runs `node dist/main.js`)
3. **Health check path:** `/api/v1/health/ready`
4. Set `NODE_VERSION=22` and `NODE_ENV=production`.
5. Add the environment variables from the table above in the host's secret settings. Set `APP_URL` to exactly the service URL (`https://eventful-8wj5.onrender.com`), with no quotes, spaces or trailing slash.
6. **Migrations:** the free plan has no pre-deploy command, so run `npm run db:migrate` from a trusted machine with `DATABASE_URL` pointing at the production database. On a paid plan, use `npm run db:migrate` as the pre-deploy command. Do not run migrations in every replica.
7. **Paystack webhook:** in the Paystack dashboard (Settings, API Keys and Webhooks) set the webhook URL to `https://eventful-8wj5.onrender.com/api/v1/payments/paystack/webhook`. Signatures are verified with `PAYSTACK_SECRET_KEY`. Test with Paystack's official test cards while using a test key.
8. Confirm Swagger at `/api-docs`.
9. Optional: point an uptime monitor at `/api/v1/health` every 10 minutes so the free instance stays awake and reminders keep firing.

## Scope notes and known limitations

- Notifications are delivered as email reminders. There are no in-app notification routes.
- Check-in uses `POST /api/v1/events/:eventId/check-in`.
- Share data is served at `/api/v1/share/:slug` and `/api/v1/share/:slug/links`.
- `GET /api/v1/tickets/me` lists a user's tickets and events. There is no separate upcoming/past filter. Public browsing is `GET /api/v1/events`.
- **Refunds are not automated.** If an event is cancelled, or a payment arrives after the seats are gone, the purchase becomes `REFUND_REQUIRED` and shows in the creator's payment analytics. The refund itself is made from the Paystack dashboard.
- **Reminder emails are at-least-once.** If the process stops after the email provider accepts a message but before it is recorded, a retry may send a duplicate.
- **Reminder delivery needs the server running.** A scheduler checks every minute. On a host that sleeps when idle, reminders go out when it wakes.
- **Rate-limit counters are per instance.** This suits a single-instance deployment. Use shared storage if scaling horizontally.
- **Email recipients depend on the Resend setup.** Without a verified sending domain, Resend delivers only to the account owner's address. Without `RESEND_API_KEY`, reminders are recorded as `SKIPPED`.
- **CORS is open when `CORS_ORIGINS` is unset.** Authentication uses bearer tokens (no cookies), which limits the impact. Set `CORS_ORIGINS` when a browser frontend exists.
- Money is stored in kobo (integer). Currency is NGN.
- A user may hold at most 5 tickets per event. Unpaid checkouts hold seats for 15 minutes.

## Try it in five minutes

1. Open `/api-docs`. Register a **creator** (`POST /auth/register`) and log in. Click **Authorize** and paste the access token.
2. `POST /events` with a start time in the future. Optionally add `reminders: [{ "amount": 1, "unit": "DAYS" }]`. Then `PATCH /events/:id/publish`.
3. Open `/api/v1/share/<slug>` in a browser, and call `/api/v1/share/<slug>/links`.
4. Register an **eventee** in a second session. `POST /events/:id/purchases`, open the returned Paystack link, and pay with a Paystack test card. A ticket with a QR code appears at `GET /tickets/me`.
5. As the creator, call `POST /events/:id/check-in` with the QR value. Then call `GET /analytics/overview` and `GET /analytics/payments`.
