import { Module } from '@nestjs/common';
import { EventsModule } from '../events/events.module.js';
import { UsersModule } from '../users/users.module.js';
import { PaymentsController } from './payments.controller.js';
import { PaystackService } from './paystack.service.js';
import { PurchasesController } from './purchases.controller.js';
import { PurchasesRepository } from './purchases.repository.js';
import { PurchasesService } from './purchases.service.js';
import { PurchasesScheduler } from './purchases.scheduler.js';

@Module({
  imports: [EventsModule, UsersModule],
  controllers: [PurchasesController, PaymentsController],
  providers: [
    PurchasesService,
    PurchasesRepository,
    PurchasesScheduler,
    PaystackService,
  ],
  exports: [PurchasesService],
})
export class PurchasesModule {}
