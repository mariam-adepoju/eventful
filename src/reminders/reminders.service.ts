import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Paginated } from '../common/dto/paginated.js';
import { EmailSendError, EmailService } from '../email/email.service.js';
import { AddEventRemindersDto } from './dto/add-event-reminders.dto.js';
import { MyRemindersQueryDto } from './dto/my-reminders-query.dto.js';
import { ReminderOffsetDto } from './dto/reminder-offset.dto.js';
import { BATCH_SIZE, MAX_REMINDERS_PER_EVENT } from './reminders.constants.js';
import {
  type DueReminder,
  ReminderLimitError,
  RemindersRepository,
} from './reminders.repository.js';
import {
  assertOffsetUsable,
  buildReminderEmail,
  toMinutes,
  validateOffsets,
} from './reminders.rules.js';

const SEND_GAP_MS = 550; // gentle pacing between real emails so we stay under provider rate limits
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

@Injectable()
export class RemindersService {
  private readonly logger = new Logger(RemindersService.name);

  constructor(
    private readonly repo: RemindersRepository,
    private readonly email: EmailService,
    private readonly config: ConfigService,
  ) {}

  // ---------- creator reminders ----------

  /** For event creation: fails fast (400) BEFORE the event is created if any offset is unusable. */
  validateForNewEvent(
    offsets: ReminderOffsetDto[] | undefined,
    startAt: Date,
  ): number[] {
    return offsets?.length ? validateOffsets(offsets, startAt) : [];
  }

  /** For event creation: saves the already-validated offsets. */
  addForNewEvent(eventId: string, minutes: number[]) {
    return this.repo.insertEventReminders(eventId, minutes);
  }

  async addForEvent(
    creatorId: string,
    eventId: string,
    dto: AddEventRemindersDto,
  ) {
    const event = await this.getOwnedEvent(creatorId, eventId);
    if (event.status === 'CANCELLED')
      throw new ConflictException('This event has been cancelled');
    const minutes = validateOffsets(dto.reminders, event.startAt);
    const have = new Set(
      (await this.repo.listEventReminders(eventId)).map((r) => r.offsetMinutes),
    );
    const fresh = minutes.filter((m) => !have.has(m));
    if (have.size + fresh.length > MAX_REMINDERS_PER_EVENT) {
      throw new BadRequestException(
        `An event can have at most ${MAX_REMINDERS_PER_EVENT} reminders`,
      );
    }
    try {
      return await this.repo.insertEventReminders(
        eventId,
        minutes,
        MAX_REMINDERS_PER_EVENT,
      );
    } catch (error) {
      if (error instanceof ReminderLimitError) {
        throw new BadRequestException(
          `An event can have at most ${MAX_REMINDERS_PER_EVENT} reminders`,
        );
      }
      throw error;
    }
  }

  async listForEvent(creatorId: string, eventId: string) {
    await this.getOwnedEvent(creatorId, eventId);
    return this.repo.listEventReminders(eventId);
  }

  async removeForEvent(
    creatorId: string,
    eventId: string,
    reminderId: string,
  ): Promise<void> {
    await this.getOwnedEvent(creatorId, eventId);
    if (!(await this.repo.deleteEventReminder(eventId, reminderId)))
      throw new NotFoundException('Reminder not found');
  }

  // ---------- eventee reminders ----------

  async addMine(userId: string, eventId: string, dto: ReminderOffsetDto) {
    const event = await this.repo.findEvent(eventId);
    if (!event || event.status !== 'PUBLISHED')
      throw new NotFoundException('Event not found');
    const minutes = toMinutes(dto);
    assertOffsetUsable(minutes, event.startAt);
    if (
      (await this.repo.countUserReminders(userId, eventId)) >=
      MAX_REMINDERS_PER_EVENT
    ) {
      throw new BadRequestException(
        `You can set at most ${MAX_REMINDERS_PER_EVENT} reminders per event`,
      );
    }
    let created;
    try {
      created = await this.repo.insertUserReminder(
        userId,
        eventId,
        minutes,
        MAX_REMINDERS_PER_EVENT,
      );
    } catch (error) {
      if (error instanceof ReminderLimitError) {
        throw new BadRequestException(
          `You can set at most ${MAX_REMINDERS_PER_EVENT} reminders per event`,
        );
      }
      throw error;
    }
    if (!created)
      throw new ConflictException('You already have a reminder for that time');
    return created;
  }

  async listMine(userId: string, query: MyRemindersQueryDto) {
    const { items, total } = await this.repo.findUserReminders(
      userId,
      query.page,
      query.limit,
    );
    return new Paginated(items, total, query.page, query.limit);
  }

  async removeMine(userId: string, reminderId: string): Promise<void> {
    if (!(await this.repo.deleteUserReminder(userId, reminderId)))
      throw new NotFoundException('Reminder not found');
  }

  // ---------- sending (called by the scheduler every minute) ----------

  /** Emails everyone who is due one. Safe to run on several instances at once. */
  async processDue(
    now = new Date(),
  ): Promise<{ sent: number; failed: number; skipped: number }> {
    const stats = { sent: 0, failed: 0, skipped: 0 };

    for (const due of await this.repo.findDue(now, BATCH_SIZE)) {
      const deliveryId = await this.repo.claim(due);
      if (deliveryId) await this.deliver(deliveryId, due, stats);
    }

    for (const retry of await this.repo.findRetryable(now, BATCH_SIZE)) {
      if (await this.repo.claimRetry(retry.deliveryId))
        await this.deliver(retry.deliveryId, retry, stats);
    }
    return stats;
  }

  private async deliver(
    deliveryId: string,
    due: DueReminder,
    stats: { sent: number; failed: number; skipped: number },
  ) {
    try {
      const result = await this.email.send({
        to: due.email,
        ...buildReminderEmail({
          name: due.name,
          title: due.title,
          startAt: due.startAt,
          venue: due.venue,
          slug: due.slug,
          offsetMinutes: due.offsetMinutes,
          appUrl: this.config.get<string>('APP_URL') ?? '',
        }),
      });
      if (result === 'SKIPPED') {
        await this.repo.markSkipped(deliveryId);
        stats.skipped++;
      } else {
        await this.repo.markSent(deliveryId);
        stats.sent++;
      }
    } catch (error) {
      const retryable =
        error instanceof EmailSendError ? error.retryable : true;
      this.logger.warn(
        `Reminder email to ${due.email} failed: ${(error as Error).message}`,
      );
      await this.repo.markFailed(
        deliveryId,
        (error as Error).message,
        retryable,
      );
      stats.failed++;
    }
    if (this.email.isLive) await sleep(SEND_GAP_MS);
  }

  private async getOwnedEvent(creatorId: string, eventId: string) {
    const event = await this.repo.findEvent(eventId);
    if (!event) throw new NotFoundException('Event not found');
    if (event.creatorId !== creatorId)
      throw new ForbiddenException('You do not own this event');
    return event;
  }
}
