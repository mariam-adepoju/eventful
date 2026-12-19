import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsInt, Max, Min } from 'class-validator';

export const REMINDER_UNITS = ['MINUTES', 'HOURS', 'DAYS', 'WEEKS'] as const;
export type ReminderUnit = (typeof REMINDER_UNITS)[number];

/** "How long before the event": e.g. { amount: 1, unit: 'WEEKS' }. */
export class ReminderOffsetDto {
  @ApiProperty({ example: 1, minimum: 1, maximum: 43200 })
  @IsInt()
  @Min(1)
  @Max(43200)
  amount!: number;

  @ApiProperty({ enum: REMINDER_UNITS, example: 'DAYS' })
  @IsIn(REMINDER_UNITS)
  unit!: ReminderUnit;
}
