import { Injectable, type OnModuleInit } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';

const BCRYPT_SALT_ROUNDS = 12;

@Injectable()
export class PasswordService implements OnModuleInit {
  private dummyHashPromise?: Promise<string>;

  async onModuleInit(): Promise<void> {
    await this.ensureDummyHash();
  }

  hash(password: string): Promise<string> {
    return bcrypt.hash(password, BCRYPT_SALT_ROUNDS);
  }

  async verify(
    password: string,
    passwordHash: string | undefined,
  ): Promise<boolean> {
    const hash = passwordHash ?? (await this.ensureDummyHash());
    return bcrypt.compare(password, hash);
  }

  private ensureDummyHash(): Promise<string> {
    this.dummyHashPromise ??= bcrypt.hash(
      randomBytes(32).toString('base64url'),
      BCRYPT_SALT_ROUNDS,
    );
    return this.dummyHashPromise;
  }
}
