import { sql } from 'drizzle-orm';
import {
  check,
  index,
  uniqueIndex,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

export const roleEnum = pgEnum('role', ['CREATOR', 'EVENTEE']);

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  /** Hash of the user's current refresh token. One active session per user. */
  hashedRefreshToken: text('hashed_refresh_token'),
  role: roleEnum('role').notNull().default('EVENTEE'),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});
export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;

export type Role = (typeof roleEnum.enumValues)[number]; // 'CREATOR' | 'EVENTEE'

export const eventStatusEnum = pgEnum('event_status', [
  'DRAFT',
  'PUBLISHED',
  'CANCELLED',
]);

export const events = pgTable(
  'events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    creatorId: uuid('creator_id')
      .notNull()
      .references(() => users.id),
    title: text('title').notNull(),
    slug: text('slug').notNull().unique(),
    description: text('description').notNull(),
    category: text('category').notNull(),
    venue: text('venue'),
    address: text('address'),
    onlineUrl: text('online_url'),
    imageUrl: text('image_url'),
    startAt: timestamp('start_at', { withTimezone: true }).notNull(),
    endAt: timestamp('end_at', { withTimezone: true }).notNull(),
    timezone: text('timezone').notNull().default('Africa/Lagos'),
    price: integer('price').notNull().default(0), // kobo; 0 = free
    currency: text('currency').notNull().default('NGN'),
    capacity: integer('capacity').notNull(),
    ticketsSold: integer('tickets_sold').notNull().default(0),
    status: eventStatusEnum('status').notNull().default('DRAFT'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index('events_creator_idx').on(t.creatorId),
    index('events_status_start_idx').on(t.status, t.startAt),
    index('events_category_idx').on(t.category),
    check('events_capacity_positive', sql`${t.capacity} > 0`),
    check('events_price_not_negative', sql`${t.price} >= 0`),
    check('events_ends_after_start', sql`${t.endAt} > ${t.startAt}`),
    check(
      'events_not_oversold',
      sql`${t.ticketsSold} >= 0 AND ${t.ticketsSold} <= ${t.capacity}`,
    ),
    check(
      'events_has_location',
      sql`(${t.venue} IS NOT NULL AND btrim(${t.venue}) <> '') OR (${t.onlineUrl} IS NOT NULL AND btrim(${t.onlineUrl}) <> '')`,
    ),
  ],
);

export type Event = typeof events.$inferSelect;
export type NewEvent = typeof events.$inferInsert;
export type EventStatus = (typeof eventStatusEnum.enumValues)[number];

export const purchaseStatusEnum = pgEnum('purchase_status', [
  'PENDING', // seats held, waiting for payment (15 min)
  'PAID',
  'FAILED', // cancelled by the buyer or Paystack init failed
  'EXPIRED', // hold ran out before payment
  'REFUND_REQUIRED', // money received but we could not issue tickets
]);

export const purchases = pgTable(
  'purchases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id),
    quantity: integer('quantity').notNull(),
    unitPrice: integer('unit_price').notNull(), // kobo, copied from the event at purchase time
    totalAmount: integer('total_amount').notNull(), // kobo
    currency: text('currency').notNull(),
    status: purchaseStatusEnum('status').notNull().default('PENDING'),
    reference: text('reference').notNull().unique(), // our id for the Paystack transaction
    authorizationUrl: text('authorization_url'),
    accessCode: text('access_code'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index('purchases_user_idx').on(t.userId),
    index('purchases_event_status_idx').on(t.eventId, t.status),
    index('purchases_status_expires_idx').on(t.status, t.expiresAt),
    // A user can only have ONE unpaid checkout per event (stops seat hoarding).
    uniqueIndex('purchases_one_pending_per_user_event')
      .on(t.userId, t.eventId)
      .where(sql`${t.status} = 'PENDING'`),
    check('purchases_quantity_positive', sql`${t.quantity} > 0`),
    check(
      'purchases_total_matches',
      sql`${t.totalAmount} = ${t.quantity} * ${t.unitPrice}`,
    ),
  ],
);

/** One row per admitted person. QR codes and check-in (next module) hang off this table. */
export const tickets = pgTable(
  'tickets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    purchaseId: uuid('purchase_id')
      .notNull()
      .references(() => purchases.id),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    checkedInAt: timestamp('checked_in_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index('tickets_purchase_idx').on(t.purchaseId),
    index('tickets_event_idx').on(t.eventId),
    index('tickets_user_idx').on(t.userId),
  ],
);

export type Purchase = typeof purchases.$inferSelect;
export type Ticket = typeof tickets.$inferSelect;
export type PurchaseStatus = (typeof purchaseStatusEnum.enumValues)[number];

// Reminder set by the CREATOR: every ticket holder of the event gets an email at this offset.
export const eventReminders = pgTable(
  'event_reminders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    offsetMinutes: integer('offset_minutes').notNull(), // minutes BEFORE the event starts
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex('event_reminders_event_offset_uq').on(
      t.eventId,
      t.offsetMinutes,
    ),
    check(
      'event_reminders_offset_range',
      sql`${t.offsetMinutes} BETWEEN 5 AND 43200`,
    ),
  ],
);

// Reminder set by an EVENTEE for themselves, for any published event.
export const userReminders = pgTable(
  'user_reminders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    offsetMinutes: integer('offset_minutes').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex('user_reminders_user_event_offset_uq').on(
      t.userId,
      t.eventId,
      t.offsetMinutes,
    ),
    index('user_reminders_event_idx').on(t.eventId),
    check(
      'user_reminders_offset_range',
      sql`${t.offsetMinutes} BETWEEN 5 AND 43200`,
    ),
  ],
);

export const deliveryStatusEnum = pgEnum('reminder_delivery_status', [
  'PENDING',
  'SENT',
  'FAILED',
  'SKIPPED',
]);

// One row per (event, person, offset) we have tried to email. The unique index is what makes
// each reminder email go out at most once, even if several servers run the scheduler together.

export const reminderDeliveries = pgTable(
  'reminder_deliveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    offsetMinutes: integer('offset_minutes').notNull(),
    source: text('source').notNull(), // 'CREATOR' | 'SELF'
    status: deliveryStatusEnum('status').notNull().default('PENDING'),
    attempts: integer('attempts').notNull().default(0),
    error: text('error'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex('reminder_deliveries_once_uq').on(
      t.eventId,
      t.userId,
      t.offsetMinutes,
    ),
    index('reminder_deliveries_status_idx').on(t.status, t.attempts),
  ],
);

export type EventReminder = typeof eventReminders.$inferSelect;
export type UserReminder = typeof userReminders.$inferSelect;
