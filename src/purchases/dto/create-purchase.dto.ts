import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { MAX_TICKETS_PER_USER } from '../purchases.constants.js';

export class CreatePurchaseDto {
  @ApiPropertyOptional({
    default: 1,
    minimum: 1,
    maximum: MAX_TICKETS_PER_USER,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_TICKETS_PER_USER)
  quantity?: number;
}
