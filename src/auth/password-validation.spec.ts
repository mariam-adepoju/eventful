import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateUserDto } from '../users/dto/create-user.dto.js';
import { LoginDto } from './dto/login.dto.js';

describe('password byte validation', () => {
  it('accepts a password up to bcrypt’s 72-byte limit', async () => {
    const dto = plainToInstance(CreateUserDto, {
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      password: '😀'.repeat(18),
      role: 'EVENTEE',
    });

    expect(await validate(dto)).toHaveLength(0);
  });

  it('rejects a password exceeding bcrypt’s 72-byte limit', async () => {
    const dto = plainToInstance(LoginDto, {
      email: 'ada@example.com',
      password: '😀'.repeat(19),
    });

    expect((await validate(dto)).map((error) => error.property)).toContain(
      'password',
    );
  });
});
