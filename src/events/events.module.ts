import { Module } from '@nestjs/common';
import { EventsController } from './event.controller.js';
import { EventsService } from './event.service.js';
import { EventsRepository } from './events.repository.js';
import { RemindersModule } from '../reminders/reminder.module.js';

@Module({
  imports: [RemindersModule],
  controllers: [EventsController],
  providers: [EventsService, EventsRepository],
  exports: [EventsService],
})
export class EventsModule {}
