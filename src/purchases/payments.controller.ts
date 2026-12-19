import {
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  type RawBodyRequest,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Auth } from '../common/decorators/auth.decorators.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import {
  ResponseMessage,
  SkipResponseWrap,
} from '../common/decorators/response.decorators.js';
import type { AuthUser } from '../common/types/auth-user.js';
import { PaystackService } from './paystack.service.js';
import { PurchasesService } from './purchases.service.js';

@ApiTags('Payments')
@Controller('payments')
export class PaymentsController {
  constructor(
    private readonly purchases: PurchasesService,
    private readonly paystack: PaystackService,
  ) {}

  /** Paystack calls this. We trust it ONLY if the HMAC signature on the raw body is valid. */
  @Post('paystack/webhook')
  @HttpCode(200)
  @SkipThrottle()
  @SkipResponseWrap()
  @ApiOperation({ summary: 'Paystack webhook (signature verified)' })
  async webhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-paystack-signature') signature?: string,
  ) {
    if (
      !req.rawBody ||
      !this.paystack.isValidSignature(req.rawBody, signature)
    ) {
      throw new UnauthorizedException('Invalid signature');
    }
    await this.purchases.handleWebhook(
      JSON.parse(req.rawBody.toString('utf8')),
    );
    return { received: true };
  }

  //Where Paystack sends the buyer's browser after paying: ?reference=...&trxref=...
  @Get('callback')
  @ApiOperation({
    summary:
      'Paystack redirect target: verifies the payment and shows the result',
  })
  @ResponseMessage('Payment status retrieved')
  async callback(
    @Query('reference') reference?: string,
    @Query('trxref') trxref?: string,
  ) {
    const purchase = await this.purchases.verifyAndSettle(
      reference ?? trxref ?? '',
    );
    return { reference: purchase.reference, status: purchase.status };
  }

  @Get('verify/:reference')
  @Auth()
  @ApiOperation({
    summary:
      'Check a payment with Paystack and settle it (use this if the webhook has not arrived)',
  })
  @ResponseMessage('Payment status retrieved')
  verify(@CurrentUser() user: AuthUser, @Param('reference') reference: string) {
    return this.purchases.verifyAndSettle(reference, user.sub);
  }
}
