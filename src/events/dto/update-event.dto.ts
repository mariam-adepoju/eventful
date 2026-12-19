import { PartialType, OmitType } from '@nestjs/swagger';
import { CreateEventDto } from './create-event.dto.js';

// Same rules as CreateEventDto, every field optional. Reminders are managed on /events/:id/reminders. */
export class UpdateEventDto extends PartialType(
  OmitType(CreateEventDto, ['reminders'] as const),
) {}
