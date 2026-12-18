import { Injectable } from '@nestjs/common';
import { Paginated } from '../common/dto/paginated.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import { EventsService } from '../events/event.service.js';
import { AnalyticsRepository } from './analytics.repository.js';
import { percent, summarisePayments } from './analytics.rules.js';
import { PaymentsQueryDto } from './dto/payments-query.dto.js';

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly analyticsRepo: AnalyticsRepository,
    private readonly eventsService: EventsService,
  ) {}

  // All-time numbers across every event the creator owns.
  async overview(creatorId: string) {
    const [statusRows, tickets, payments] = await Promise.all([
      this.analyticsRepo.eventCountsByStatus(creatorId),
      this.analyticsRepo.ticketTotals(creatorId),
      this.analyticsRepo.paymentsByStatus(creatorId),
    ]);
    const byStatus = Object.fromEntries(
      statusRows.map((r) => [r.status, r.count]),
    ) as Record<string, number>;
    return {
      events: {
        total: statusRows.reduce((sum, r) => sum + r.count, 0),
        draft: byStatus.DRAFT ?? 0,
        published: byStatus.PUBLISHED ?? 0,
        cancelled: byStatus.CANCELLED ?? 0,
      },
      tickets: {
        issued: tickets.issued,
        uniqueBuyers: tickets.uniqueBuyers,
        checkedIn: tickets.checkedIn,
        checkInRate: percent(tickets.checkedIn, tickets.issued),
      },
      payments: summarisePayments(payments),
    };
  }

  // One row per event, for comparing events side by side.
  async eventsBreakdown(creatorId: string, query: PaginationQueryDto) {
    const { items, total } = await this.analyticsRepo.eventsBreakdown(
      creatorId,
      query.page,
      query.limit,
    );
    return new Paginated(
      items.map((event) => ({
        ...event,
        remaining: Math.max(0, event.capacity - event.ticketsSold),
        checkInRate: percent(event.checkedIn, event.issued),
      })),
      total,
      query.page,
      query.limit,
    );
  }

  // Detailed numbers for one event (must be the creator's own).
  async eventDetail(creatorId: string, eventId: string) {
    const event = await this.eventsService.getMine(creatorId, eventId); // 404 / 403
    const [tickets, payments] = await Promise.all([
      this.analyticsRepo.ticketTotals(creatorId, eventId),
      this.analyticsRepo.paymentsByStatus(creatorId, eventId),
    ]);
    return {
      event: {
        id: event.id,
        title: event.title,
        status: event.status,
        startAt: event.startAt,
        endAt: event.endAt,
        price: event.price,
        capacity: event.capacity,
        /** Confirmed tickets plus seats currently held by unpaid checkouts. */
        ticketsSold: event.ticketsSold,
        seatsHeld: Math.max(0, event.ticketsSold - tickets.issued),
        remaining: Math.max(0, event.capacity - event.ticketsSold),
        soldPercent: percent(event.ticketsSold, event.capacity),
      },
      tickets: {
        issued: tickets.issued,
        uniqueBuyers: tickets.uniqueBuyers,
        checkedIn: tickets.checkedIn,
        buyersCheckedIn: tickets.buyersCheckedIn,
        checkInRate: percent(tickets.checkedIn, tickets.issued),
      },
      payments: summarisePayments(payments),
    };
  }

  // Payment records across the creator's events, optionally for one event / one status.s
  async payments(creatorId: string, query: PaymentsQueryDto) {
    if (query.eventId)
      await this.eventsService.getMine(creatorId, query.eventId); // ownership check
    const { items, total } = await this.analyticsRepo.findPayments(
      creatorId,
      { eventId: query.eventId, status: query.status },
      query.page,
      query.limit,
    );
    return new Paginated(items, total, query.page, query.limit);
  }
}
