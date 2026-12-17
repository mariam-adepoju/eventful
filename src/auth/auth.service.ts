import { randomUUID } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type JwtSignOptions, JwtService } from '@nestjs/jwt';
import type { AuthUser } from '../common/types/auth-user.js';
import type { User } from '../database/schema.js';
import type { CreateUserDto } from '../users/dto/create-user.dto.js';
import { UsersService } from '../users/users.service.js';
import { toPublicUser } from '../users/users.type.js';
import type { LoginDto } from './dto/login.dto.js';
import { PasswordService } from './password.service.js';
import { hashToken, tokenMatchesHash } from '../common/utils/token.js';

type TokenPayload = AuthUser & { tokenUse: 'access' | 'refresh' };

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly passwords: PasswordService,
  ) {}

  async register(dto: CreateUserDto) {
    const user = await this.users.createUser(dto);
    return this.issueTokens(user);
  }

  async login(dto: LoginDto) {
    const user = await this.users.findByEmailWithHash(dto.email);
    const valid = await this.passwords.verify(dto.password, user?.passwordHash);
    if (!user || !valid) {
      throw new UnauthorizedException('Invalid email or password');
    }
    return this.issueTokens(user);
  }

  async refresh(refreshToken: string) {
    let payload: TokenPayload;
    try {
      payload = await this.jwt.verifyAsync<TokenPayload>(refreshToken, {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
    if (payload.tokenUse !== 'refresh') {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const user = await this.users.findByIdWithRefreshToken(payload.sub);
    const storedHashes = user
      ? [
          ...(user.hashedRefreshToken ? [user.hashedRefreshToken] : []),
          ...(user.hashedRefreshTokens ?? []),
        ]
      : [];
    const storedHash = storedHashes.find((hash) =>
      tokenMatchesHash(refreshToken, hash),
    );
    if (!user || !storedHash) {
      // unknown user, logged out, or this token was already rotated
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
    return this.issueTokens(user, storedHash);
  }

  async logout(userId: string): Promise<void> {
    await this.users.saveRefreshTokenHash(userId, null);
  }

  private async issueTokens(
    user: User,
    expectedRefreshTokenHash?: string | null,
  ) {
    const base: Omit<AuthUser, 'tokenUse'> = { sub: user.id, role: user.role };

    const accessToken = await this.jwt.signAsync(
      { ...base, tokenUse: 'access' },
      {
        secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
        expiresIn: this.config.getOrThrow<string>(
          'JWT_ACCESS_EXPIRES_IN',
        ) as JwtSignOptions['expiresIn'],
        jwtid: randomUUID(),
      },
    );
    const refreshToken = await this.jwt.signAsync(
      { ...base, tokenUse: 'refresh' },
      {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
        expiresIn: this.config.getOrThrow<string>(
          'JWT_REFRESH_EXPIRES_IN',
        ) as JwtSignOptions['expiresIn'],
        jwtid: randomUUID(),
      },
    );

    const newRefreshTokenHash = hashToken(refreshToken);
    if (expectedRefreshTokenHash) {
      const replaced = await this.users.replaceRefreshTokenHash(
        user.id,
        expectedRefreshTokenHash,
        newRefreshTokenHash,
      );
      if (!replaced) {
        throw new UnauthorizedException('Invalid or expired refresh token');
      }
    } else {
      await this.users.saveRefreshTokenHash(user.id, newRefreshTokenHash);
    }
    return { accessToken, refreshToken, user: toPublicUser(user) };
  }
}
