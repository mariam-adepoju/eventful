import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Event } from '../database/schema.js';
import type { UpdateEventDto } from './dto/update-event.dto.js';

export function assertSchedule(
  startAt: Date,
  endAt: Date,
  requireFutureStart = true,
): void {
  if (requireFutureStart && startAt.getTime() <= Date.now()) {
    throw new BadRequestException('Start time must be in the future');
  }
  if (endAt.getTime() <= startAt.getTime()) {
    throw new BadRequestException('End time must be after the start time');
  }
}

export function assertLocation(
  venue?: string | null,
  onlineUrl?: string | null,
): void {
  if (!venue?.trim() && !onlineUrl?.trim()) {
    throw new BadRequestException(
      'Provide a venue for an in-person event or an onlineUrl for an online one',
    );
  }
}

export function assertEditable(event: Event): void {
  if (event.status === 'CANCELLED') {
    throw new ConflictException('A cancelled event cannot be edited');
  }
}

/** Rejects `{}` and explicit nulls (@IsOptional lets null through). */
export function assertValidPatch(dto: UpdateEventDto): void {
  const values = Object.values(dto);
  if (values.length === 0)
    throw new BadRequestException('Provide at least one field to update');
  if (values.some((v) => v === null))
    throw new BadRequestException('Null values are not allowed');
}

export function assertSalesConstraints(
  event: Event,
  dto: UpdateEventDto,
): void {
  if (
    dto.price !== undefined &&
    dto.price !== event.price &&
    event.ticketsSold > 0
  ) {
    throw new ConflictException(
      'Price cannot change after tickets have been sold',
    );
  }
  if (dto.capacity !== undefined && dto.capacity < event.ticketsSold) {
    throw new BadRequestException(
      `Capacity cannot be lower than the ${event.ticketsSold} tickets already sold`,
    );
  }
}

/** Merges existing event + changes, validates the result, returns the final dates. */
export function resolveUpdatedSchedule(event: Event, dto: UpdateEventDto) {
  const startAt = dto.startAt ? new Date(dto.startAt) : event.startAt;
  const endAt = dto.endAt ? new Date(dto.endAt) : event.endAt;
  if (dto.startAt || dto.endAt) {
    assertSchedule(startAt, endAt, !!dto.startAt);
    if (endAt.getTime() <= Date.now()) {
      throw new BadRequestException('End time must be in the future');
    }
  }
  return { startAt, endAt };
}
