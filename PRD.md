# Eventful PRD v2.1

Dec 10, 2026 · @mar

Version 2.1 keeps the v2.0 architecture and fills the gaps found in review: two missing exam requirements, a QR design contradiction, route collisions, and undefined payment, reminder and check-in rules.

## Change log (v2.0 to v2.1)

| # | Area | Change | Reason |
| --- | --- | --- | --- |
| 1 | Events | Added `GET /events/:eventId/attendees` (owner CREATOR) | Exam: creators see who applied to their events |
| 2 | Events | Added `GET /events/attending?when=upcoming\|past` (EVENTEE) | Exam: eventees see the events they can attend |
| 3 | Tickets | QR holds an HMAC-signed token `ticketId.signature`; `qrTokenHash` removed | Storing only a hash made `GET /tickets/:id/qr-code` impossible to re-render |
| 4 | API | Static routes declared before `:id` routes; `ParseUUIDPipe` on all ID params | `/events/my-events` and `/payments/my-payments` collided with `/:id` |
| 5 | Purchases | Reservation expiry via a BullMQ delayed job; late-payment rule defined | Held seats were never released |
| 6 | Payments | Added `GET /payments/callback?reference=` | `PAYSTACK_CALLBACK_URL` had no endpoint |
| 7 | Payments | Webhook idempotency key = `event:data.reference` | Paystack sends no unique event ID |
| 8 | Reminders | Creator defaults copied to each eventee at ticket issue; rescheduled when `startAt` changes | Timing and ownership of defaults were undefined |
| 9 | Events | `COMPLETED` status removed; past events derived from `endAt` | No rule ever set it |
| 10 | Check-in | Window = 3 hours before `startAt` until `endAt` | Window was left open |
| 11 | Deploy | `RUN_WORKER_IN_API` flag; HTTP email API preferred over SMTP | Free hosts charge for workers and often block SMTP |
| 12 | Testing | Tests written per module, not all on 18 Dec | Late testing is the top schedule risk |
| 13 | Purchases | Quantity 1 to 5 per purchase; one PENDING purchase per eventee per event | Quantity rules were an open decision |

Smaller changes: check-in is now `POST /tickets/check-in` with `{ token }`, because the scanner only has the QR token, not the ticket ID. A public `GET /events/slug/:slug` serves share links, and new environment variables `QR_SECRET`, `RESERVATION_TTL_MINUTES` and `RUN_WORKER_IN_API` were added.

ORM decision: the project uses Drizzle ORM instead of Prisma. Drizzle keeps queries close to SQL, which suits the learning goal and the atomic inventory update in the purchase rules. The schema is TypeScript in `src/database/schema.ts`; migrations are plain SQL files in `drizzle/`, created with `npm run db:generate` and applied with `npm run db:migrate`. The stack also moves to NestJS 12.

## Executive summary and goals

Eventful is a NestJS + TypeScript backend API for event discovery, ticketing and check-in, built as one modular monolith with a BullMQ worker. Creators publish events, sell tickets through Paystack, scan QR tickets and see analytics. Eventees discover events, buy or claim tickets, receive QR codes, set reminders and share events.

The submission is backend-only. Swagger UI and a Postman collection demonstrate the API. A frontend is out of scope unless the examiner asks for one.

**Submission deadline:** 20 December 2026, 11:59 PM WAT.

### Success criteria

- Creators register, log in, and create, publish, update and cancel their own events.
- Creators list the eventees who applied to each event.
- Eventees browse published events, buy paid tickets or claim free ones, and list events they are attending.
- A verified payment produces exactly the purchased number of tickets, each with a QR code.
- A ticket can be checked in once only, by the event's creator, inside the check-in window.
- Creators see attendees, tickets sold, scans and revenue, overall and per event.
- Creators set default reminders; eventees add, change or remove their own.
- Every published event has a shareable public URL.
- The API is validated, cached, rate-limited, tested, documented and deployed.

## User roles and authorization

Each account has one role in the MVP. A role never grants access by itself: services also check ownership (the event's `creatorId`, the ticket's `eventeeId`).

| Role | Can do |
| --- | --- |
| CREATOR | Create, publish, update and cancel own events; set default reminders; list attendees; view payments and analytics for own events; check in tickets for own events; share events |
| EVENTEE | Browse published events; buy or claim tickets; view own tickets, payments and attending events; manage own reminders; share events |
| SYSTEM / WORKER | Process verified webhooks, reservation expiry, reminders and emails. Not a login role |
| CHECK\_IN\_STAFF (P2) | Check in tickets for assigned events; no financial data. Deferred |

Guards: `JwtAuthGuard` authenticates, `RolesGuard` with `@Roles()` checks the role, and services enforce ownership with a 403 (or 404 to avoid revealing other creators' event IDs).

## Functional requirements and endpoints

All routes are prefixed `/api/v1`. In each controller, static routes are declared before `:id` routes, and every ID parameter uses `ParseUUIDPipe`.

### Authentication and users

Passwords are hashed with bcrypt (cost 12). Access tokens last 15 minutes; refresh tokens last 7 days, are stored hashed, rotate on every refresh and are revoked on logout.

| Method | Endpoint | Access |
| --- | --- | --- |
| POST | /auth/register | Public, rate-limited |
| POST | /auth/login | Public, rate-limited |
| POST | /auth/refresh | Refresh token |
| POST | /auth/logout | Authenticated |
| GET | /auth/me | Authenticated |
| PATCH | /users/me | Authenticated |

### Events and discovery

Creators create drafts, publish them and cancel them. Public discovery shows only PUBLISHED events, with pagination, search, and filters for category, date range and location. Publishing rejects past start dates; capacity cannot drop below `ticketsSold`.

| Method | Endpoint | Access |
| --- | --- | --- |
| POST | /events | CREATOR |
| GET | /events | Public: discovery |
| GET | /events/my-events | CREATOR: own events, all statuses |
| GET | /events/attending?when=upcoming\|past | EVENTEE: events with a valid ticket **(new)** |
| GET | /events/slug/:slug | Public: share-link lookup |
| GET | /events/:eventId | Public if published; owner otherwise |
| PATCH | /events/:eventId | Owner |
| DELETE | /events/:eventId | Owner: drafts only |
| PATCH | /events/:eventId/publish | Owner |
| PATCH | /events/:eventId/cancel | Owner |
| GET | /events/:eventId/attendees | Owner: ticket holders with check-in status, paginated **(new)** |

### Purchases and tickets

One ticket type per event. Free events skip Paystack and issue tickets at once; paid events create a PENDING purchase that holds seats for 15 minutes.

| Method | Endpoint | Access |
| --- | --- | --- |
| POST | /events/:eventId/purchases | EVENTEE: `{ quantity: 1–5 }` |
| GET | /tickets/my-tickets | EVENTEE |
| GET | /tickets/:ticketId | Ticket owner or event owner |
| GET | /tickets/:ticketId/qr-code | Ticket owner: PNG data URL |
| POST | /tickets/verify | Event owner: `{ token }` returns ticket validity without checking in |
| POST | /tickets/check-in | Event owner: `{ token }` checks in atomically |

### Payments (Paystack)

The server initializes transactions with amount in kobo, currency, email and a unique reference, and saves a PENDING payment first. Success is confirmed only by server-side verification or a signed webhook, never by a client redirect.

| Method | Endpoint | Access |
| --- | --- | --- |
| POST | /payments/initialize | EVENTEE: `{ purchaseId }` returns `authorization_url` |
| GET | /payments/callback?reference= | Public: Paystack redirect, verifies server-side **(new)** |
| POST | /payments/webhook | Paystack: HMAC SHA-512 of raw body checked against `x-paystack-signature` |
| GET | /payments/verify/:reference | Purchase owner |
| GET | /payments/my-payments | EVENTEE |
| GET | /payments/:paymentId | Payer or event owner |
| GET | /events/:eventId/payments | Owner |

### Reminders and notifications

Preset offsets: 1 hour, 12 hours, 1 day, 3 days, 7 days. Custom offsets from 15 minutes to 30 days are also accepted.

| Method | Endpoint | Access |
| --- | --- | --- |
| PUT | /events/:eventId/reminder-settings | Owner: `{ offsetsMinutes: number[] }` |
| POST | /events/:eventId/reminders | EVENTEE with ticket |
| GET | /reminders/my-reminders | Authenticated |
| PATCH | /reminders/:reminderId | Owner |
| DELETE | /reminders/:reminderId | Owner |
| GET | /notifications | Authenticated |
| PATCH | /notifications/:notificationId/read | Owner |

### Analytics

All analytics are scoped to the authenticated creator's events. Tickets sold counts VALID and USED tickets; attendees counts check-ins.

| Method | Endpoint | Returns |
| --- | --- | --- |
| GET | /analytics/overview | Events, tickets sold, unique buyers, check-ins, revenue, all time |
| GET | /analytics/events/:eventId | Same metrics for one event, plus capacity and attendance rate |
| GET | /analytics/revenue?from=&to=&groupBy=day\|week | Revenue over time |
| GET | /analytics/tickets | Tickets sold per event |
| GET | /analytics/attendance | Check-ins and attendance rate per event |

Attendance rate = checked-in tickets ÷ (VALID + USED tickets) × 100.

### Sharing

Every published event has a stable URL `APP_BASE_URL/events/<slug>`. The share endpoint returns ready-made links for WhatsApp, X, Facebook, LinkedIn, email and copy-link.

| Method | Endpoint | Access |
| --- | --- | --- |
| GET | /events/:eventId/share | Public: title, description, canonical URL, platform links |
| POST | /events/:eventId/share | Optional: `{ platform }` records a share |

## Business rules

### Purchase and payment lifecycle

1. The eventee requests 1–5 tickets. One transaction runs `UPDATE events SET tickets_sold = tickets_sold + :q WHERE id = :id AND status = 'PUBLISHED' AND tickets_sold + :q <= capacity`. Zero rows updated means sold out (409).
2. **Free event:** the purchase is marked PAID and tickets are issued in the same transaction.
3. **Paid event:** the purchase is PENDING with `reservationExpiresAt` = now + 15 minutes, and a BullMQ delayed job is scheduled for that time.
4. On `charge.success` (webhook) or a successful verify call, the server checks reference, amount, currency and status. It then marks the payment SUCCESS and the purchase PAID, and issues one ticket per seat, all in one transaction.
5. When the expiry job runs and the purchase is still PENDING, it becomes EXPIRED and the seats are released (`tickets_sold - quantity`).
6. **Late payment** (success arrives after expiry): if seats are still available, take them again and issue tickets. If not, mark the payment SUCCESS with purchase FAILED, notify the eventee and flag it for a manual refund.
7. An eventee may have only one PENDING purchase per event. A new request returns the existing one.

### Idempotency

- The webhook key is `event:data.reference` (for example `charge.success:EVT_ab12`), stored in `WebhookEvent.providerEventId` with a unique constraint. A duplicate delivery returns 200 and does nothing.
- Ticket issuance only runs when the purchase moves from PENDING to PAID (`updateMany ... WHERE status = 'PENDING'`), so the webhook and the verify call can't both issue tickets.

### QR tickets and check-in

- QR payload = `ticketId.HMAC_SHA256(ticketId, QR_SECRET)`, base64url. It contains no personal data and can be regenerated at any time.
- Verify recomputes the signature with a constant-time comparison, then loads the ticket.
- Check-in requires: valid signature, ticket VALID, event owned by the scanner, event not cancelled, and current time between 3 hours before `startAt` and `endAt`.
- Check-in inserts a `CheckIn` row (unique `ticketId`) and sets the ticket to USED in one transaction. A second scan returns 409 with the first scan time.

### Reminders

- When a ticket is issued, the creator's default offsets are copied into the eventee's reminders (`source = CREATOR_DEFAULT`). The eventee can delete them or add their own (`EVENTEE_CUSTOM`).
- Only reminders whose `remindAt` is in the future are scheduled. `(eventId, userId, offsetMinutes)` is unique, so duplicates are impossible.
- Each reminder is a BullMQ delayed job with `jobId = reminder:<id>`, 3 attempts and exponential backoff.
- When `startAt` changes, all SCHEDULED reminders are recalculated and their jobs replaced. When an event is cancelled, they become CANCELLED and holders receive a cancellation notice.

### Event status

- States: DRAFT → PUBLISHED → CANCELLED. Past events are PUBLISHED with `endAt` < now; there is no COMPLETED status.
- Once tickets are sold, the creator cannot change price or currency, or reduce capacity below `ticketsSold`. Date changes are allowed and trigger reminder rescheduling plus an update notice.
- Cancelling stops sales and marks tickets CANCELLED. Payment records are kept; refunds are a manual P2 workflow.

## Data model

PostgreSQL with Drizzle ORM 0.45 and drizzle-kit 0.31 for migrations. Money is stored as integers in kobo; all times are UTC, with the event's timezone kept for display. The schema in `src/database/schema.ts` (Step 1) implements this table.

| Entity | Key fields | Constraints |
| --- | --- | --- |
| User | id, name, email, passwordHash, role | email unique |
| RefreshToken | userId, tokenHash, expiresAt, revokedAt | tokenHash unique |
| Event | creatorId, title, slug, description, category, venue/address/onlineUrl, startAt, endAt, timezone, price, currency, capacity, ticketsSold, status | slug unique; index (status, startAt) |
| Purchase | eventId, eventeeId, quantity, unitPrice, totalAmount, status, reservationExpiresAt | index (status, reservationExpiresAt) |
| Payment | purchaseId, provider, reference, amount, currency, status, channel, paidAt | reference unique; purchaseId unique |
| Ticket | purchaseId, eventId, eventeeId, ticketCode, status | ticketCode unique |
| CheckIn | ticketId, eventId, scannedById, scannedAt | ticketId unique |
| EventReminderSetting | eventId, offsetsMinutes\[\] | eventId unique |
| Reminder | eventId, userId, offsetMinutes, remindAt, source, status, jobId | (eventId, userId, offsetMinutes) unique |
| Notification | userId, type, title, message, readAt, deliveryStatus, attempts | index (userId, createdAt) |
| WebhookEvent | provider, providerEventId, eventType, payload | providerEventId unique |
| ShareEvent | eventId, platform, userId | index eventId |

`Event.ticketsSold` counts paid tickets plus seats held by PENDING purchases. It is changed only through the atomic update in the purchase rules.

## Architecture, stack, caching and security

One NestJS modular monolith plus a BullMQ worker that shares the same codebase. Controllers stay thin; business rules live in services; the database is reached only through the Drizzle client provided by `DatabaseModule`.

```
src/
  main.ts            helmet, CORS, /api/v1, ValidationPipe, Swagger, rawBody
  app.module.ts
  config/            Joi-validated env
  database/          DatabaseModule (global), Drizzle schema
  common/            guards, decorators, filters, interceptors
  health/
  modules/
    auth/ users/ events/ purchases/ payments/ tickets/
    reminders/ notifications/ analytics/ sharing/
  infrastructure/    redis (cache + BullMQ connection), email
  worker.ts          standalone worker entry point
test/                e2e tests
```

### Stack

| Area | Choice |
| --- | --- |
| Framework | NestJS 12, Express adapter, TypeScript strict |
| Database / ORM | PostgreSQL 16, Drizzle ORM 0.45 (drizzle-kit migrations) |
| Auth | @nestjs/jwt, passport-jwt, bcrypt |
| Validation | class-validator, class-transformer, global ValidationPipe (whitelist, forbidNonWhitelisted) |
| Cache | Redis via @nestjs/cache-manager |
| Jobs | BullMQ via @nestjs/bullmq |
| Payments | Paystack REST API with fetch; HMAC SHA-512 webhook check |
| QR | qrcode |
| Email | HTTP email API (Resend or Brevo); Nodemailer only where SMTP is allowed |
| Security | helmet, @nestjs/throttler with Redis storage, CORS allowlist |
| Docs | @nestjs/swagger at /api-docs, plus a Postman collection |
| Tests | Jest, @nestjs/testing, Supertest |

### Caching (cache-aside)

| Data | TTL | Invalidation |
| --- | --- | --- |
| Public event list | 2 minutes | Key includes filters and page; list keys cleared on publish, update or cancel |
| Public event detail | 5 minutes | Cleared on update, publish or cancel |
| Categories | 1 hour | None |
| Creator analytics | 60 seconds | TTL only |
| Payments, tickets, check-in, inventory | Never cached | PostgreSQL is the source of truth |

### Security

- Rate limits: 100 requests/min per IP globally; 5/min on login and register; 10/min on payment initialize; 60/min on ticket verify and check-in. The webhook route is excluded.
- Short-lived access tokens; refresh tokens hashed, rotated and revocable.
- Ownership checks on every protected operation.
- Paystack signature checked against the raw body; secrets kept only in environment variables.
- Logs never contain passwords, tokens, QR payloads or Paystack secrets.
- Jobs use bounded retries with backoff; failed jobs are kept for inspection.

## Testing, API conventions and deployment

### Testing

Each module ships with its tests in the same step. Paystack and email are always mocked; tests run against a separate database on port 5433.

| Type | Must cover |
| --- | --- |
| Unit | Auth service, event rules, amount calculation, QR sign and verify, reminder time calculation, analytics maths |
| Integration | Ownership checks, atomic inventory, payment state changes, ticket issuance, reminder persistence |
| End-to-end | Register → create and publish event → purchase → mocked webhook → ticket → check-in → analytics |
| Failure cases | Duplicate webhook, two purchases racing for the last seat, double check-in, eventee creating an event, creator editing another creator's event, eventee reading analytics |

### API conventions

- Success responses: the resource, or `{ data, meta: { page, limit, total } }` for lists. Default page size 20, maximum 100.
- Error responses: `{ success: false, statusCode, error, message, path, timestamp }`.
- Status codes: 200, 201, 204, 400, 401, 403, 404, 409, 422, 429.
- Swagger documents auth, roles, DTOs, query parameters and error cases. A Postman collection with environment variables is exported to `docs/`.

### Deployment

- API on a Node.js host (for example Render or Railway), managed PostgreSQL (for example Neon) and managed Redis.
- `drizzle-kit migrate` runs on every release.
- The worker runs as its own process when the host allows it. Otherwise `RUN_WORKER_IN_API=true` starts the BullMQ processors inside the API process.
- Check the Redis plan's command limits, because BullMQ polls Redis continuously.
- The README lists the deployed base URL, Swagger URL, setup steps, environment variable names and Paystack test-card steps.

### Environment variables

```
NODE_ENV, PORT, APP_BASE_URL, CORS_ORIGINS
DATABASE_URL, REDIS_URL
JWT_ACCESS_SECRET, JWT_ACCESS_EXPIRES_IN, JWT_REFRESH_SECRET, JWT_REFRESH_EXPIRES_IN
QR_SECRET
PAYSTACK_SECRET_KEY, PAYSTACK_PUBLIC_KEY, PAYSTACK_CALLBACK_URL
EMAIL_API_KEY, EMAIL_FROM   (or EMAIL_HOST, EMAIL_PORT, EMAIL_USER, EMAIL_PASSWORD for SMTP)
RESERVATION_TTL_MINUTES=15
RUN_WORKER_IN_API=false
```

## Schedule, priorities and definition of done

Step 1 is complete. The remaining eight steps finish on 19 December, leaving 20 December as a buffer for submission.

*Chart: Every feature is built by Dec 19, leaving Dec 20 to submit (build schedule · 9 steps, 1 deadline)*

Build the critical path first: auth → events → purchase and payment → ticket and QR → check-in → analytics. Each step includes its own tests.

### Priorities

| Priority | Scope |
| --- | --- |
| P0: required core | Auth and roles; event CRUD, discovery, attendees and attending lists; free and paid ticket flow; Paystack verify and webhook; QR tickets and check-in; creator analytics |
| P1: required engineering | Redis cache; reminders and notifications; share URLs; rate limiting; unit, integration and e2e tests; Swagger and Postman; deployment and README |
| P2: extensions | Ticket tiers; discount codes; refunds; check-in staff; SMS or push; share analytics |

### Definition of done

- [ ] Users register, log in and reach only the endpoints their role allows.
- [ ] Creators create, publish, update and cancel their own events, and list each event's attendees.
- [ ] Eventees browse events, register for free or paid events, and list the events they are attending.
- [ ] Paystack test payments are verified server-side; duplicate webhooks change nothing.
- [ ] A successful purchase creates exactly the purchased number of tickets; expired holds release their seats.
- [ ] QR tickets verify securely and cannot be checked in twice.
- [ ] Creators see sales, revenue and attendance overall and per event.
- [ ] Creator default and eventee reminders are scheduled and delivered by background jobs.
- [ ] Shareable event URLs work.
- [ ] Redis caching, rate limiting, tests and Swagger docs are in place.
- [ ] The API and worker are deployed, and the README explains how to run and test the project.

### Decision: what "apply" means

In Eventful, an eventee applies to an event by buying a ticket, or by claiming a free one. There is no creator approval step. The exam brief supports this in three places:

- It says QR codes are generated "when the tickets are bought", so a ticket exists as soon as payment succeeds, with no approval gate before it.
- Analytics ask "how many eventees bought tickets and had their QR code scanned", which describes buying, then scanning, with no approval stage between.
- Creators see "those that have applied to their events", which `GET /events/:eventId/attendees` answers by listing ticket holders with payment and check-in status.

Approval-based registration is out of scope. If it is ever needed, it is a P2 extension that adds a PENDING\_APPROVAL state before payment.
