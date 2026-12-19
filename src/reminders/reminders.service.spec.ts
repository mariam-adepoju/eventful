import type { ConfigService } from '@nestjs/config';
import type { EmailService } from '../email/email.service.js';
import type {
  DueReminder,
  RemindersRepository,
} from './reminders.repository.js';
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
    markSent: vi.fn(),
    markSkipped: vi.fn(),
    markFailed: vi.fn(),
  };
  const email = {
    send: vi.fn(),
    isLive: false,
  };
  const config = { get: vi.fn().mockReturnValue('https://eventful.example') };

  let service: RemindersService;

  beforeEach(() => {
    vi.clearAllMocks();
    repo.findDue.mockResolvedValue([]);
    repo.findRetryable.mockResolvedValue([]);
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
});
