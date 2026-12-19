import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  ValidateNested,
} from 'class-validator';
import { MAX_REMINDERS_PER_EVENT } from '../reminders.constants.js';
import { ReminderOffsetDto } from './reminder-offset.dto.js';

export class AddEventRemindersDto {
  @ApiProperty({
    type: [ReminderOffsetDto],
    example: [
      { amount: 1, unit: 'WEEKS' },
      { amount: 1, unit: 'DAYS' },
    ],
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_REMINDERS_PER_EVENT)
  @ValidateNested({ each: true })
  @Type(() => ReminderOffsetDto)
  reminders!: ReminderOffsetDto[];
}
