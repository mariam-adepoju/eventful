import type { ConfigService } from '@nestjs/config';
import type { EmailService } from '../email/email.service.js';
import type {
  DueReminder,
  RemindersRepository,
} from './reminders.repository.js';
import { ReminderLimitError } from './reminders.repository.js';
import { RemindersService } from './reminders.service.js';

describe('RemindersService', () => {
  const due: DueReminder = {
    eventId: 'f14d9120-9306-4f79-ae48-75c45245ea31',
    userId: '4dfaa9a7-4ab1-4e77-a5e2-b9ce9bdf3e12',
    offsetMinutes: 60,
    source: 'CREATOR',
    email: 'attendee@example.com',
    name: 'Attendee',
    title: 'Lagos Jazz Night',
    slug: 'lagos-jazz-night-a1b2c3',
    venue: 'Eko Convention Centre',
    startAt: new Date(Date.now() + 60 * 60_000),
  };
  const repo = {
    findDue: vi.fn(),
    claim: vi.fn(),
    findRetryable: vi.fn(),
    claimRetry: vi.fn(),
    findEvent: vi.fn(),
    listEventReminders: vi.fn(),
    insertEventReminders: vi.fn(),
    countUserReminders: vi.fn(),
    insertUserReminder: vi.fn(),
    markSent: vi.fn(),
    markSkipped: vi.fn(),
    markFailed: vi.fn(),
  };
  const email = {
    send: vi.fn(),
    isLive: false,
  };
  const config = { get: vi.fn().mockReturnValue('https://eventful.example') };
  const event = {
    id: due.eventId,
    creatorId: due.userId,
    status: 'PUBLISHED' as const,
    startAt: new Date(Date.now() + 14 * 24 * 60 * 60_000),
  };

  let service: RemindersService;

  beforeEach(() => {
    vi.clearAllMocks();
    repo.findDue.mockResolvedValue([]);
    repo.findRetryable.mockResolvedValue([]);
    repo.findEvent.mockResolvedValue(event);
    repo.listEventReminders.mockResolvedValue([]);
    repo.insertEventReminders.mockResolvedValue([]);
    repo.countUserReminders.mockResolvedValue(0);
    email.isLive = false;
    service = new RemindersService(
      repo as unknown as RemindersRepository,
      email as unknown as EmailService,
      config as unknown as ConfigService,
    );
  });

  it('includes skipped in empty processing stats', async () => {
    await expect(service.processDue()).resolves.toEqual({
      sent: 0,
      failed: 0,
      skipped: 0,
    });
  });

  it('records a delivery as skipped when no provider is configured', async () => {
    repo.findDue.mockResolvedValue([due]);
    repo.claim.mockResolvedValue('delivery-id');
    email.send.mockResolvedValue('SKIPPED');

    await expect(service.processDue()).resolves.toEqual({
      sent: 0,
      failed: 0,
      skipped: 1,
    });

    expect(repo.markSkipped).toHaveBeenCalledWith('delivery-id');
    expect(repo.markSent).not.toHaveBeenCalled();
    expect(repo.markFailed).not.toHaveBeenCalled();
  });

  it('sends a delivery after the repository claims it for retry', async () => {
    repo.findRetryable.mockResolvedValue([
      { ...due, deliveryId: 'stale-delivery-id' },
    ]);
    repo.claimRetry.mockResolvedValue(true);
    email.send.mockResolvedValue('SENT');

    await expect(service.processDue()).resolves.toEqual({
      sent: 1,
      failed: 0,
      skipped: 0,
    });

    expect(repo.claimRetry).toHaveBeenCalledWith('stale-delivery-id');
    expect(repo.markSent).toHaveBeenCalledWith('stale-delivery-id');
  });

  it('passes the creator reminder limit to the atomic insert', async () => {
    await service.addForEvent(due.userId, due.eventId, {
      reminders: [
        { amount: 1, unit: 'WEEKS' },
        { amount: 1, unit: 'DAYS' },
      ],
    });

    expect(repo.insertEventReminders).toHaveBeenCalledWith(
      due.eventId,
      [10_080, 1_440],
      5,
    );
  });

  it('maps an atomic creator reminder limit violation to a bad request', async () => {
    repo.insertEventReminders.mockRejectedValue(new ReminderLimitError());

    await expect(
      service.addForEvent(due.userId, due.eventId, {
        reminders: [{ amount: 1, unit: 'DAYS' }],
      }),
    ).rejects.toThrow('An event can have at most 5 reminders');
  });

  it('passes the eventee reminder limit to the atomic insert', async () => {
    repo.insertUserReminder.mockResolvedValue({
      id: 'reminder-id',
      userId: due.userId,
      eventId: due.eventId,
      offsetMinutes: 1_440,
      createdAt: new Date(),
    });

    await service.addMine(due.userId, due.eventId, {
      amount: 1,
      unit: 'DAYS',
    });

    expect(repo.insertUserReminder).toHaveBeenCalledWith(
      due.userId,
      due.eventId,
      1_440,
      5,
    );
  });

  it('maps an atomic eventee reminder limit violation to a bad request', async () => {
    repo.insertUserReminder.mockRejectedValue(new ReminderLimitError());

    await expect(
      service.addMine(due.userId, due.eventId, {
        amount: 1,
        unit: 'DAYS',
      }),
    ).rejects.toThrow('You can set at most 5 reminders per event');
  });
});
