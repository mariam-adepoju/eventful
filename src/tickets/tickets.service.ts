import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Paginated } from '../common/dto/paginated.js';
import type { Ticket } from '../database/schema.js';
import { EventsService } from '../events/event.service.js';
import { AttendeesQueryDto } from './dto/attendees-query.dto.js';
import { CheckInDto } from './dto/check-in.dto.js';
import { MyTicketsQueryDto } from './dto/my-tickets-query.dto.js';
import { QrService } from './qr.service.js';
import { assertCheckInWindow } from './tickets.rules.js';
import { TicketsRepository } from './tickets.repository.js';

const publicTicket = (t: Ticket) => ({
  id: t.id,
  eventId: t.eventId,
  checkedInAt: t.checkedInAt,
  issuedAt: t.createdAt,
});

@Injectable()
export class TicketsService {
  constructor(
    private readonly repo: TicketsRepository,
    private readonly events: EventsService,
    private readonly qr: QrService,
  ) {}
  // get one of my tickets, with its QR code image
  async getMine(userId: string, ticketId: string) {
    const row = await this.repo.findWithEvent(ticketId);
    if (!row) throw new NotFoundException('Ticket not found');
    if (row.ticket.userId !== userId)
      throw new ForbiddenException('This is not your ticket');
    const code = this.qr.createCode(row.ticket.id);
    return {
      ...publicTicket(row.ticket),
      event: row.event,
      qr: { code, image: await this.qr.toImage(code) },
    };
  }
  // list all my tickets
  async listMyTickets(userId: string, query: MyTicketsQueryDto) {
    const { items, total } = await this.repo.findByUser(
      userId,
      query.page,
      query.limit,
    );
    return new Paginated(
      items.map((r) => ({
        ...publicTicket(r.ticket),
        event: r.event,
        qrCode: this.qr.createCode(r.ticket.id),
      })),
      total,
      query.page,
      query.limit,
    );
  }
  // creator checks in an attendee at the door
  async checkIn(creatorId: string, eventId: string, dto: CheckInDto) {
    const event = await this.events.getMine(creatorId, eventId);
    assertCheckInWindow(event);

    const ticketId = this.qr.verifyCode(dto.code.trim());
    if (!ticketId) throw new BadRequestException('Invalid ticket code');

    const found = await this.repo.findWithHolder(ticketId);
    if (!found) throw new NotFoundException('Ticket not found');
    if (found.ticket.eventId !== eventId)
      throw new BadRequestException('This ticket is for a different event');

    const updated = await this.repo.checkIn(ticketId);
    if (!updated) {
      const when = found.ticket.checkedInAt?.toISOString() ?? 'earlier';
      throw new ConflictException(
        `Ticket already used (checked in at ${when})`,
      );
    }
    return { ticketId, holder: found.holder, checkedInAt: updated.checkedInAt };
  }
  // list attendees for my event, with their check-in status
  async listAttendees(
    creatorId: string,
    eventId: string,
    query: AttendeesQueryDto,
  ) {
    await this.events.getMine(creatorId, eventId); // ownership check
    const { items, total } = await this.repo.findAttendees(
      eventId,
      query.checkedIn,
      query.page,
      query.limit,
    );
    return new Paginated(items, total, query.page, query.limit);
  }
}
