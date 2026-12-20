# Eventful API

Eventful is a NestJS 12 / TypeScript backend for event discovery, ticket purchases, QR check-in, creator analytics, reminders, and event sharing. PostgreSQL is the source of truth; public event data and creator analytics use cache-aside.

## Requirements

- Node.js 22.19+
- PostgreSQL 16+
- Paystack test or live secret key
- Optional Redis instance for a shared cache (otherwise memory cache is used)
- Optional Resend API key for reminder emails

## Local setup

```powershell
npm ci
Copy-Item .env.example .env
```

Set the values in `.env`, including a PostgreSQL `DATABASE_URL`, a Paystack secret key, and three independent secrets. Generate secrets with:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Keep `.env` private. `APP_URL` is the public base URL of this API and is used to create canonical event-share URLs. `REDIS_URL` is optional; when omitted, the cache is local to the API process. Configure `RESEND_API_KEY` and `EMAIL_FROM` to deliver reminders by email.

Apply database migrations before starting the API:

```powershell
npm run db:migrate
npm run start:dev
```

Drizzle migrations are kept in `drizzle/` and are applied in order. To generate a migration after editing the schema, run `npm run db:generate`, review the generated SQL, then apply it with `npm run db:migrate`.

## API documentation and health

- Swagger UI: `http://localhost:3000/api-docs`
- Versioned API: `http://localhost:3000/api/v1`
- Liveness: `GET /api/v1/health`
- Readiness (checks PostgreSQL): `GET /api/v1/health/ready`
- Public event share page (server-rendered Open Graph metadata): `GET /api/v1/share/:slug`

Swagger documents the versioned API, request DTOs, authentication, and share-link endpoint. Authenticate with a bearer access token using the **Authorize** button.

Useful routes include:

| Method | Route                               | Access                    |
| ------ | ----------------------------------- | ------------------------- |
| `GET`  | `/api/v1/events`                    | Public discovery          |
| `GET`  | `/api/v1/events/slug/:slug`         | Public event details      |
| `GET`  | `/api/v1/share/:slug/links`         | Public social share links |
| `GET`  | `/api/v1/share/:slug`               | Public HTML share page    |
| `POST` | `/api/v1/events`                    | Creator                   |
| `GET`  | `/api/v1/events/my-events`          | Creator                   |
| `POST` | `/api/v1/events/:eventId/purchases` | Eventee                   |
| `GET`  | `/api/v1/tickets/me`                | Eventee                   |
| `POST` | `/api/v1/events/:eventId/check-in`  | Event creator             |
| `GET`  | `/api/v1/analytics/overview`        | Creator                   |
| `GET`  | `/api/v1/analytics/events/:eventId` | Event creator             |

Share links include WhatsApp, X, Facebook, LinkedIn, Telegram, Reddit, and email. The `/api/v1/share/:slug` response is HTML with Open Graph and Twitter card tags so social crawlers can render event previews.

## Cache behavior

| Data                           | TTL        | Invalidation                                          |
| ------------------------------ | ---------- | ----------------------------------------------------- |
| Public event discovery results | 20 seconds | Versioned on event update, publish, cancel, or delete |
| Public event details           | 20 seconds | Versioned on event update, publish, cancel, or delete |
| Creator analytics              | 15 seconds | Expires naturally                                     |

Payment, ticket, inventory, and check-in data are never cached. Set `REDIS_URL` to use Redis as a shared cache across API instances. Without it, the built-in in-memory cache is used per process; multi-instance deployments should configure Redis.

## Tests and build

```powershell
npm run build
npm test
npm run test:e2e
```

The e2e suite runs the HTTP application with mocked persistence. Use a separate test PostgreSQL database for any integration test that applies migrations or writes data.

The PostgreSQL integration suite verifies concurrent ticket reservations and reminder limits against real database transactions and advisory locks. It never uses `DATABASE_URL`; configure a disposable database whose name includes `test`, then run:

```powershell
$env:TEST_DATABASE_URL = "postgresql://<user>:<password>@localhost:5432/eventful_test"
npm run test:integration
```

The suite applies pending migrations and removes the rows it creates. Do not point `TEST_DATABASE_URL` at a development or production database.

## Deployment

The API can run on a Node.js host such as Render or Railway with managed PostgreSQL and optional managed Redis:

1. Configure the required environment variables from `.env.example` in the host's secret settings. Set `NODE_ENV=production`, `APP_URL` to the public API origin, and `PORT` to the port supplied by the host.
2. Set `DATABASE_URL` to the managed PostgreSQL connection string and, optionally, `REDIS_URL` to the managed Redis connection string.
3. Set `CORS_ORIGINS` to a comma-separated list of allowed browser origins. If unset or empty, the API allows browser requests from any origin; restrict this when deploying a browser frontend.
4. Configure the release/pre-deploy command as `npm run db:migrate`. Do not run migrations independently in every API replica.
5. Configure the build command as `npm ci && npm run build` and the start command as `npm run start:prod`.
6. Add the Paystack webhook URL `https://<api-host>/api/v1/payments/paystack/webhook` in the Paystack dashboard. Use Paystack's official test-card documentation while testing with a test secret key.
7. Configure a health check at `/api/v1/health/ready`; confirm Swagger at `/api-docs` after deployment.

No hosting provider or deployment credentials are configured in this repository, so deployment itself must be completed from the chosen hosting account.

## Important configuration

See [.env.example](./.env.example). Keep `QR_SIGNING_SECRET` stable after tickets are issued, and use different strong values for the access and refresh JWT secrets.

## Scope notes and known limitations

- Notifications are delivered as email reminders; there are no in-app notification routes.
- Check-in uses `POST /api/v1/events/:eventId/check-in`.
- Share pages and share-link data are served at `/api/v1/share/:slug` and `/api/v1/share/:slug/links`.
- `GET /api/v1/tickets/me` lists a user's tickets and events. There is no separate upcoming/past filter; public browsing is `GET /api/v1/events`.
- **Refunds are not automated.** If an event is cancelled, or a payment arrives after the seats are gone, the purchase becomes `REFUND_REQUIRED` and shows in the creator's payment analytics. The refund itself is made from the Paystack dashboard.
- **Reminder emails are at-least-once.** If the process stops after the email provider accepts a message but before it is recorded, a retry may send a duplicate.
- **Reminder delivery needs the server running.** A scheduler checks every minute. On a host that sleeps when idle, reminders go out when it wakes.
- **Rate-limit counters are per instance.** This is suitable for a single-instance deployment; use shared storage if scaling horizontally.
- **Email recipients depend on the Resend setup.** Without a verified sending domain, Resend delivers only to the account owner's address. Without `RESEND_API_KEY`, reminders are recorded as `SKIPPED`.
- Money is stored in kobo (integer). Currency is NGN.
- A user may hold at most 5 tickets per event. Unpaid checkouts hold seats for 15 minutes.

## Try it in five minutes

1. Open `/api-docs`. Register a **creator** (`POST /auth/register`) and log in. Click **Authorize** and paste the access token.
2. `POST /events` with a start time in the future. Optionally add `reminders: [{ "amount": 1, "unit": "DAYS" }]`. Then `PATCH /events/:id/publish`.
3. Open `/api/v1/share/<slug>` in a browser, and call `/api/v1/share/<slug>/links`.
4. Register an **eventee** in a second session. `POST /events/:id/purchases`, open the returned Paystack link, and pay with a Paystack test card (see Paystack's test-card docs). A ticket with a QR code appears at `GET /tickets/me`.
5. As the creator, call `POST /events/:id/check-in` with the QR value. Then call `GET /analytics/overview` and `GET /analytics/payments`.
