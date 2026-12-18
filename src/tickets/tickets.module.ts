import { Module } from '@nestjs/common';
import { EventsModule } from '../events/events.module.js';
import { QrService } from './qr.service.js';
import { TicketsController } from './tickets.controller.js';
import { TicketsRepository } from './tickets.repository.js';
import { TicketsService } from './tickets.service.js';

@Module({
  imports: [EventsModule],
  controllers: [TicketsController],
  providers: [TicketsService, TicketsRepository, QrService],
  exports: [TicketsService],
})
export class TicketsModule {}
