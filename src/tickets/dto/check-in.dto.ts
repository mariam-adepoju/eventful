import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class CheckInDto {
  @ApiProperty({
    description: 'The text read from the ticket QR code',
    example: '3f2b…-….abc123',
  })
  @IsString()
  @MinLength(10)
  @MaxLength(200)
  code!: string;
}
