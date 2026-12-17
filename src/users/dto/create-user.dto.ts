import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';
import { MaxUtf8Bytes } from '../../common/decorators/max-utf8-bytes.decorator.js';

export class CreateUserDto {
  @ApiProperty({ example: 'Ada Lovelace', minLength: 2, maxLength: 100 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(100)
  name!: string;

  @ApiProperty({ example: 'ada@example.com' })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'CREATOR', enum: ['CREATOR', 'EVENTEE'] })
  @IsString()
  @IsNotEmpty()
  @IsIn(['CREATOR', 'EVENTEE'])
  role!: 'CREATOR' | 'EVENTEE';

  @ApiProperty({
    example: 'StrongPass123',
    minLength: 8,
    description: 'Must be at most 72 UTF-8 bytes',
  })
  @IsString()
  @MinLength(8)
  @MaxUtf8Bytes(72, { message: 'password must be at most 72 UTF-8 bytes' })
  password!: string;
}
