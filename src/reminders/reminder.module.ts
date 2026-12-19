import { Module } from '@nestjs/common';
import { EmailModule } from '../email/email.module.js';
import { RemindersController } from './reminders.controller.js';
import { RemindersRepository } from './reminders.repository.js';
import { RemindersScheduler } from './reminders.scheduler.js';
import { RemindersService } from './reminders.service.js';

@Module({
  imports: [EmailModule],
  controllers: [RemindersController],
  providers: [RemindersService, RemindersRepository, RemindersScheduler],
  exports: [RemindersService],
})
export class RemindersModule {}
