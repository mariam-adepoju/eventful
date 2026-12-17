import { Module } from '@nestjs/common';
import { EventsController } from './event.controller.js';
import { EventsService } from './event.service.js';
import { EventsRepository } from './events.repository.js';

@Module({
  controllers: [EventsController],
  providers: [EventsService, EventsRepository],
  exports: [EventsService],
})
export class EventsModule {}
