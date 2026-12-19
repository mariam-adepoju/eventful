import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { EVENT_CATEGORIES, type EventCategory } from '../events.constants.js';
import { ReminderOffsetDto } from '../../reminders/dto/reminder-offset.dto.js';
import { MAX_REMINDERS_PER_EVENT } from '../../reminders/reminders.constants.js';

export class CreateEventDto {
  @ApiProperty({ example: 'Lagos Jazz Night' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MinLength(3)
  @MaxLength(150)
  title!: string;

  @ApiProperty({
    example: 'An evening of live jazz with local and international artists.',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MinLength(10)
  @MaxLength(5000)
  description!: string;

  @ApiProperty({ enum: EVENT_CATEGORIES, example: 'CONCERT' })
  @IsIn(EVENT_CATEGORIES)
  category!: EventCategory;

  @ApiPropertyOptional({ example: 'Eko Convention Centre' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  venue?: string;

  @ApiPropertyOptional({ example: 'Victoria Island, Lagos' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  address?: string;

  @ApiPropertyOptional({ example: 'https://meet.example.com/jazz-night' })
  @IsOptional()
  @IsNotEmpty()
  @IsUrl({ require_protocol: true })
  onlineUrl?: string;

  @ApiPropertyOptional({ example: 'https://images.example.com/jazz.jpg' })
  @IsOptional()
  @IsNotEmpty()
  @IsUrl({ require_protocol: true })
  imageUrl?: string;

  @ApiProperty({
    example: '2027-03-20T18:00:00.000Z',
    description: 'ISO 8601, UTC',
  })
  @IsDateString()
  startAt!: string;

  @ApiProperty({ example: '2027-03-20T22:00:00.000Z' })
  @IsDateString()
  endAt!: string;

  @ApiProperty({
    example: 500000,
    description: 'Price in kobo (500000 = N5,000). 0 = free.',
  })
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  price!: number;

  @ApiProperty({ example: 200, description: 'Total tickets available' })
  @IsInt()
  @Min(1)
  @Max(100_000)
  capacity!: number;

  @ApiPropertyOptional({
    type: [ReminderOffsetDto],
    description:
      'Emails sent to ticket holders before the event, e.g. 1 week and 1 day before',
    example: [
      { amount: 1, unit: 'WEEKS' },
      { amount: 1, unit: 'DAYS' },
    ],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_REMINDERS_PER_EVENT)
  @ValidateNested({ each: true })
  @Type(() => ReminderOffsetDto)
  reminders?: ReminderOffsetDto[];
}
