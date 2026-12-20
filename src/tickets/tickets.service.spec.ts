import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { TicketsService } from './tickets.service.js';

describe('TicketsService', () => {
  const repo = {
    findWithEvent: vi.fn(),
    findWithHolder: vi.fn(),
    checkIn: vi.fn(),
    findByUser: vi.fn(),
    findAttendees: vi.fn(),
  };
  const events = { getMine: vi.fn() };
  const qr = {
    createCode: vi.fn(),
    toImage: vi.fn(),
    verifyCode: vi.fn(),
  };
  const service = new TicketsService(
    repo as never,
    events as never,
    qr as never,
  );
  const startAt = new Date(Date.now() + 60 * 60_000);
  const event = {
    id: 'event-id',
    creatorId: 'creator-id',
    status: 'PUBLISHED' as const,
    startAt,
    endAt: new Date(startAt.getTime() + 60 * 60_000),
  };
  const ticket = {
    id: 'ticket-id',
    userId: 'attendee-id',
    eventId: 'event-id',
    checkedInAt: null,
    createdAt: new Date(),
  };

  beforeEach(() => vi.clearAllMocks());

  it('returns a QR image only to the ticket owner', async () => {
    repo.findWithEvent.mockResolvedValue({ ticket, event });
    qr.createCode.mockReturnValue('signed-code');
    qr.toImage.mockResolvedValue('data:image/png;base64,image');

    await expect(
      service.getMine('attendee-id', 'ticket-id'),
    ).resolves.toMatchObject({
      id: 'ticket-id',
      event,
      qr: { code: 'signed-code', image: 'data:image/png;base64,image' },
    });
    await expect(
      service.getMine('another-user', 'ticket-id'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('checks in a valid ticket once and rejects invalid or cross-event codes', async () => {
    events.getMine.mockResolvedValue(event);
    qr.verifyCode.mockReturnValue('ticket-id');
    repo.findWithHolder.mockResolvedValue({
      ticket,
      holder: { id: 'attendee-id', name: 'Ada' },
    });
    repo.checkIn.mockResolvedValue({ ...ticket, checkedInAt: new Date() });

    await expect(
      service.checkIn('creator-id', 'event-id', { code: ' signed-code ' }),
    ).resolves.toMatchObject({
      ticketId: 'ticket-id',
      holder: { name: 'Ada' },
    });
    expect(qr.verifyCode).toHaveBeenCalledWith('signed-code');

    qr.verifyCode.mockReturnValue(null);
    await expect(
      service.checkIn('creator-id', 'event-id', { code: 'bad' }),
    ).rejects.toBeInstanceOf(BadRequestException);

    qr.verifyCode.mockReturnValue('ticket-id');
    repo.findWithHolder.mockResolvedValue({
      ticket: { ...ticket, eventId: 'other-event' },
      holder: { id: 'attendee-id', name: 'Ada' },
    });
    await expect(
      service.checkIn('creator-id', 'event-id', { code: 'signed-code' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects check-in when the ticket was already used', async () => {
    events.getMine.mockResolvedValue(event);
    qr.verifyCode.mockReturnValue('ticket-id');
    repo.findWithHolder.mockResolvedValue({ ticket, holder: {} });
    repo.checkIn.mockResolvedValue(undefined);

    await expect(
      service.checkIn('creator-id', 'event-id', { code: 'signed-code' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('checks event ownership before returning attendees', async () => {
    events.getMine.mockRejectedValue(new ForbiddenException());
    await expect(
      service.listAttendees('other-creator', 'event-id', {
        page: 1,
        limit: 20,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.findAttendees).not.toHaveBeenCalled();
  });
});
