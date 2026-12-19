import { Module } from '@nestjs/common';
import { EventsModule } from '../events/events.module.js';
import { SharingController } from './sharing.controller.js';
import { SharingService } from './sharing.service.js';

@Module({
  imports: [EventsModule],
  controllers: [SharingController],
  providers: [SharingService],
})
export class SharingModule {}
