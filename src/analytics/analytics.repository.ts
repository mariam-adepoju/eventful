import { Injectable } from '@nestjs/common';
import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import {
  events,
  purchases,
  tickets,
  users,
  type PurchaseStatus,
} from '../database/schema.js';

// read only reporting queries. Deliberately reads several tables (events, tickets, purchases, users), query is per creator
@Injectable()
export class AnalyticsRepository {
  constructor(private readonly database: DatabaseService) {}

  private get db() {
    return this.database.db;
  }

  async eventCountsByStatus(creatorId: string) {
    return this.db
      .select({ status: events.status, count: sql<number>`count(*)::int` })
      .from(events)
      .where(eq(events.creatorId, creatorId))
      .groupBy(events.status);
  }

  // Confirmed tickets, distinct buyers and scans, for all of a creator's events or just one.
  async ticketTotals(creatorId: string, eventId?: string) {
    const [row] = await this.db
      .select({
        issued: sql<number>`count(${tickets.id})::int`,
        uniqueBuyers: sql<number>`count(distinct ${tickets.userId})::int`,
        checkedIn: sql<number>`count(${tickets.checkedInAt})::int`,
        buyersCheckedIn: sql<number>`(count(distinct ${tickets.userId}) filter (where ${tickets.checkedInAt} is not null))::int`,
      })
      .from(tickets)
      .innerJoin(events, eq(events.id, tickets.eventId))
      .where(
        and(
          eq(events.creatorId, creatorId),
          eventId ? eq(events.id, eventId) : undefined,
        ),
      );
    return (
      row ?? { issued: 0, uniqueBuyers: 0, checkedIn: 0, buyersCheckedIn: 0 }
    );
  }

  // Purchases grouped by status. Amounts are kobo (sum is cast to text: it can exceed 32 bits).
  async paymentsByStatus(creatorId: string, eventId?: string) {
    const rows = await this.db
      .select({
        status: purchases.status,
        count: sql<number>`count(*)::int`,
        amount: sql<string>`coalesce(sum(${purchases.totalAmount}), 0)::text`,
      })
      .from(purchases)
      .innerJoin(events, eq(events.id, purchases.eventId))
      .where(
        and(
          eq(events.creatorId, creatorId),
          eventId ? eq(events.id, eventId) : undefined,
        ),
      )
      .groupBy(purchases.status);
    return rows.map((r) => ({
      status: r.status,
      count: r.count,
      amount: Number(r.amount),
    }));
  }

  // One row per event with its numbers, newest first.
  async eventsBreakdown(creatorId: string, page: number, limit: number) {
    const mine = this.db
      .select({ id: events.id })
      .from(events)
      .where(eq(events.creatorId, creatorId));

    const ticketAgg = this.db
      .select({
        eventId: tickets.eventId,
        issued: sql<number>`count(*)::int`.as('issued'),
        buyers: sql<number>`count(distinct ${tickets.userId})::int`.as(
          'buyers',
        ),
        checkedIn: sql<number>`count(${tickets.checkedInAt})::int`.as(
          'checked_in',
        ),
      })
      .from(tickets)
      .where(inArray(tickets.eventId, mine))
      .groupBy(tickets.eventId)
      .as('ticket_agg');

    const revenueAgg = this.db
      .select({
        eventId: purchases.eventId,
        revenue: sql<string>`sum(${purchases.totalAmount})::text`.as('revenue'),
      })
      .from(purchases)
      .where(
        and(eq(purchases.status, 'PAID'), inArray(purchases.eventId, mine)),
      )
      .groupBy(purchases.eventId)
      .as('revenue_agg');

    const where = eq(events.creatorId, creatorId);
    const [items, [totalRow]] = await Promise.all([
      this.db
        .select({
          id: events.id,
          title: events.title,
          status: events.status,
          startAt: events.startAt,
          price: events.price,
          capacity: events.capacity,
          ticketsSold: events.ticketsSold,
          issued: sql<number>`coalesce(${ticketAgg.issued}, 0)`.mapWith(Number),
          buyers: sql<number>`coalesce(${ticketAgg.buyers}, 0)`.mapWith(Number),
          checkedIn: sql<number>`coalesce(${ticketAgg.checkedIn}, 0)`.mapWith(
            Number,
          ),
          revenue: sql<string>`coalesce(${revenueAgg.revenue}, '0')`.mapWith(
            Number,
          ),
        })
        .from(events)
        .leftJoin(ticketAgg, eq(ticketAgg.eventId, events.id))
        .leftJoin(revenueAgg, eq(revenueAgg.eventId, events.id))
        .where(where)
        .orderBy(desc(events.startAt), desc(events.id))
        .limit(limit)
        .offset((page - 1) * limit),
      this.db.select({ total: count() }).from(events).where(where),
    ]);
    return { items, total: totalRow?.total ?? 0 };
  }

  // Payment records (with buyer details) across a creator's events.
  async findPayments(
    creatorId: string,
    filters: { eventId?: string; status?: PurchaseStatus },
    page: number,
    limit: number,
  ) {
    const where = and(
      eq(events.creatorId, creatorId),
      filters.eventId ? eq(purchases.eventId, filters.eventId) : undefined,
      filters.status ? eq(purchases.status, filters.status) : undefined,
    );
    const [items, [totalRow]] = await Promise.all([
      this.db
        .select({
          id: purchases.id,
          reference: purchases.reference,
          status: purchases.status,
          quantity: purchases.quantity,
          unitPrice: purchases.unitPrice,
          totalAmount: purchases.totalAmount,
          currency: purchases.currency,
          paidAt: purchases.paidAt,
          createdAt: purchases.createdAt,
          event: { id: events.id, title: events.title },
          buyer: { id: users.id, name: users.name, email: users.email },
        })
        .from(purchases)
        .innerJoin(events, eq(events.id, purchases.eventId))
        .innerJoin(users, eq(users.id, purchases.userId))
        .where(where)
        .orderBy(desc(purchases.createdAt), desc(purchases.id))
        .limit(limit)
        .offset((page - 1) * limit),
      this.db
        .select({ total: count() })
        .from(purchases)
        .innerJoin(events, eq(events.id, purchases.eventId))
        .where(where),
    ]);
    return { items, total: totalRow?.total ?? 0 };
  }
}
