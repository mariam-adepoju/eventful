import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import type { PurchaseStatus } from '../../database/schema.js';

const STATUSES = [
  'PENDING',
  'PAID',
  'FAILED',
  'EXPIRED',
  'REFUND_REQUIRED',
] as const;

export class PaymentsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description: 'Only payments for this event (must be yours)',
  })
  @IsOptional()
  @IsUUID()
  eventId?: string;

  @ApiPropertyOptional({ enum: STATUSES })
  @IsOptional()
  @IsIn(STATUSES)
  status?: PurchaseStatus;
}
