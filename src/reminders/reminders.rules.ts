import { BadRequestException } from '@nestjs/common';
import { ReminderOffsetDto } from './dto/reminder-offset.dto.js';
import {
  MAX_OFFSET_MINUTES,
  MAX_REMINDERS_PER_EVENT,
  MIN_OFFSET_MINUTES,
} from './reminders.constants.js';

const MINUTES_PER = {
  MINUTES: 1,
  HOURS: 60,
  DAYS: 1440,
  WEEKS: 10080,
} as const;

/** { amount: 1, unit: 'WEEKS' } -> 10080 */
export const toMinutes = (o: ReminderOffsetDto): number =>
  o.amount * MINUTES_PER[o.unit];

/** 1440 -> "1 day", 90 -> "1 hour 30 minutes", 10080 -> "1 week" */
export function describeOffset(minutes: number): string {
  const parts: string[] = [];
  let left = minutes;
  for (const [name, size] of [
    ['week', 10080],
    ['day', 1440],
    ['hour', 60],
    ['minute', 1],
  ] as const) {
    const n = Math.floor(left / size);
    if (n > 0) parts.push(`${n} ${name}${n === 1 ? '' : 's'}`);
    left -= n * size;
  }
  return parts.join(' ') || '0 minutes';
}

/**
 * Validates a list of requested offsets for an event starting at `startAt`:
 * in range, no duplicates, not too many, and the reminder moment must still be in the future.
 * Returns the offsets in minutes.
 */
export function validateOffsets(
  offsets: ReminderOffsetDto[],
  startAt: Date,
  now = new Date(),
): number[] {
  const minutes = offsets.map(toMinutes);
  if (new Set(minutes).size !== minutes.length)
    throw new BadRequestException('Duplicate reminder times');
  if (minutes.length > MAX_REMINDERS_PER_EVENT) {
    throw new BadRequestException(
      `At most ${MAX_REMINDERS_PER_EVENT} reminders per event`,
    );
  }
  for (const m of minutes) assertOffsetUsable(m, startAt, now);
  return minutes;
}

export function assertOffsetUsable(
  minutes: number,
  startAt: Date,
  now = new Date(),
): void {
  if (minutes < MIN_OFFSET_MINUTES || minutes > MAX_OFFSET_MINUTES) {
    throw new BadRequestException(
      'A reminder must be between 5 minutes and 30 days before the event',
    );
  }
  if (startAt.getTime() - minutes * 60_000 <= now.getTime()) {
    throw new BadRequestException(
      `A reminder ${describeOffset(minutes)} before the event is already in the past`,
    );
  }
}

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );

export interface ReminderEmailInput {
  name: string;
  title: string;
  startAt: Date;
  venue: string | null;
  slug: string;
  offsetMinutes: number;
  appUrl: string;
}

/** Builds the email. Event text is escaped: creators control it, so never trust it in HTML. */
export function buildReminderEmail(i: ReminderEmailInput) {
  const when = new Intl.DateTimeFormat('en-NG', {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone: 'Africa/Lagos',
  }).format(i.startAt);
  const link = `${i.appUrl}/api/v1/events/slug/${encodeURIComponent(i.slug)}`;
  const subject = `Reminder: ${i.title} starts in ${describeOffset(i.offsetMinutes)}`;
  const where = i.venue ? ` at ${i.venue}` : '';
  const text = `Hi ${i.name},\n\n${i.title} starts in ${describeOffset(i.offsetMinutes)}: ${when} (Lagos time)${where}.\n\nEvent details: ${link}\n\n- Eventful`;
  const html =
    `<p>Hi ${escapeHtml(i.name)},</p>` +
    `<p><strong>${escapeHtml(i.title)}</strong> starts in ${describeOffset(i.offsetMinutes)}.</p>` +
    `<p>${escapeHtml(when)} (Lagos time)${i.venue ? `<br>${escapeHtml(i.venue)}` : ''}</p>` +
    `<p><a href="${escapeHtml(link)}">Event details</a></p><p>- Eventful</p>`;
  return { subject, text, html };
}
