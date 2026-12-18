import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Auth } from '../common/decorators/auth.decorators.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { ResponseMessage } from '../common/decorators/response.decorators.js';
import type { AuthUser } from '../common/types/auth-user.js';
import { CreatePurchaseDto } from './dto/create-purchase.dto.js';
import { MyPurchasesQueryDto } from './dto/my-purchases-query.dto.js';
import { PurchasesService } from './purchases.service.js';

@ApiTags('Purchases')
@Controller()
export class PurchasesController {
  constructor(private readonly purchases: PurchasesService) {}

  @Post('events/:eventId/purchases')
  @Auth('EVENTEE')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Buy tickets: holds seats for 15 min and returns a Paystack link (free events are issued instantly)',
  })
  @ResponseMessage('Purchase created')
  create(
    @CurrentUser() user: AuthUser,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: CreatePurchaseDto,
  ) {
    return this.purchases.create(user.sub, eventId, dto);
  }

  // Fixed route BEFORE ':purchaseId'
  @Get('purchases/me')
  @Auth()
  @ApiOperation({ summary: 'My purchases' })
  @ResponseMessage('Your purchases retrieved')
  listMine(@CurrentUser() user: AuthUser, @Query() query: MyPurchasesQueryDto) {
    return this.purchases.listMine(user.sub, query);
  }

  @Get('purchases/:purchaseId')
  @Auth()
  @ApiOperation({ summary: 'One of my purchases' })
  @ResponseMessage('Purchase retrieved')
  getOne(
    @CurrentUser() user: AuthUser,
    @Param('purchaseId', ParseUUIDPipe) purchaseId: string,
  ) {
    return this.purchases.getMine(user.sub, purchaseId);
  }

  @Post('purchases/:purchaseId/cancel')
  @Auth()
  @ApiOperation({ summary: 'Cancel an unpaid checkout and free the seats' })
  @ResponseMessage('Checkout cancelled')
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('purchaseId', ParseUUIDPipe) purchaseId: string,
  ) {
    return this.purchases.cancelPending(user.sub, purchaseId);
  }
}
