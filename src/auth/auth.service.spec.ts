import { ConfigService } from '@nestjs/config';
import { UnauthorizedException } from '@nestjs/common';
import type { User } from '../database/schema.js';
import type { UsersService } from '../users/users.service.js';
import { AuthService } from './auth.service.js';
import type { PasswordService } from './password.service.js';
import { hashToken } from '../common/utils/token.js';

describe('AuthService', () => {
  const user: User = {
    id: 'f14d9120-9306-4f79-ae48-75c45245ea31',
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    passwordHash: '$2b$12$stored-hash',
    hashedRefreshToken: null,
    hashedRefreshTokens: [],
    role: 'EVENTEE',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  const users = {
    createUser: vi.fn<UsersService['createUser']>(),
    findByEmailWithHash: vi.fn<UsersService['findByEmailWithHash']>(),
    findByIdWithRefreshToken: vi.fn<UsersService['findByIdWithRefreshToken']>(),
    saveRefreshTokenHash: vi.fn<UsersService['saveRefreshTokenHash']>(),
    replaceRefreshTokenHash: vi.fn<UsersService['replaceRefreshTokenHash']>(),
  };
  const jwt = {
    signAsync: vi.fn(),
    verifyAsync: vi.fn(),
  };
  const passwords = {
    verify: vi.fn<PasswordService['verify']>(),
  };
  const config = {
    getOrThrow: vi.fn((key: string) => {
      const values: Record<string, string> = {
        JWT_ACCESS_SECRET: 'access-secret-at-least-32-characters',
        JWT_ACCESS_EXPIRES_IN: '15m',
        JWT_REFRESH_SECRET: 'refresh-secret-at-least-32-characters',
        JWT_REFRESH_EXPIRES_IN: '7d',
      };
      return values[key];
    }),
  };
  let service: AuthService;

  beforeEach(() => {
    vi.clearAllMocks();
    jwt.signAsync
      .mockResolvedValueOnce('signed-access-token')
      .mockResolvedValueOnce('signed-refresh-token');
    users.saveRefreshTokenHash.mockResolvedValue();
    users.replaceRefreshTokenHash.mockResolvedValue(true);
    service = new AuthService(
      users as unknown as UsersService,
      jwt as never,
      config as unknown as ConfigService,
      passwords as unknown as PasswordService,
    );
  });

  afterEach(() => vi.restoreAllMocks());

  it('registers an account and saves the refresh-token hash', async () => {
    users.createUser.mockResolvedValue(user);

    const response = await service.register({
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      role: 'EVENTEE',
      password: 'StrongPass123',
    });

    expect(users.createUser).toHaveBeenCalledOnce();
    expect(users.saveRefreshTokenHash).toHaveBeenCalledWith(
      user.id,
      expect.any(String),
    );
    expect(response.accessToken).toBe('signed-access-token');
    expect(response.refreshToken).toBe('signed-refresh-token');
    expect(response.user).not.toHaveProperty('passwordHash');
  });

  it('uses a dummy password comparison for unknown users', async () => {
    users.findByEmailWithHash.mockResolvedValue(undefined);
    passwords.verify.mockResolvedValue(false);

    await expect(
      service.login({
        email: 'unknown@example.com',
        password: 'StrongPass123',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(passwords.verify).toHaveBeenCalledWith(
      'StrongPass123',
      undefined,
    );
  });

  it('rotates a valid refresh token atomically', async () => {
    const storedUser = {
      ...user,
      hashedRefreshToken: hashToken('signed-refresh-token'),
    };
    jwt.verifyAsync.mockResolvedValue({
      sub: user.id,
      role: 'EVENTEE',
      tokenUse: 'refresh',
    });
    users.findByIdWithRefreshToken.mockResolvedValue(storedUser);

    await service.refresh('signed-refresh-token');

    expect(users.replaceRefreshTokenHash).toHaveBeenCalledWith(
      user.id,
      hashToken('signed-refresh-token'),
      expect.any(String),
    );
  });

  it('only allows the current login session to refresh, then rejects it after logout', async () => {
    let currentHash: string | null = null;
    const hashes: string[] = [];
    users.findByEmailWithHash.mockResolvedValue(user);
    users.findByIdWithRefreshToken.mockImplementation(async () => ({
      ...user,
      hashedRefreshToken: currentHash,
      hashedRefreshTokens: hashes,
    }));
    users.saveRefreshTokenHash.mockImplementation(async (_id, hash) => {
      currentHash = hash;
      if (hash) hashes.push(hash);
    });
    users.replaceRefreshTokenHash.mockImplementation(
      async (_id, expectedHash, newHash) => {
        if (currentHash !== expectedHash) return false;
        currentHash = newHash;
        hashes.push(newHash);
        return true;
      },
    );
    passwords.verify.mockResolvedValue(true);
    jwt.signAsync
      .mockReset()
      .mockResolvedValueOnce('access-A')
      .mockResolvedValueOnce('refresh-A')
      .mockResolvedValueOnce('access-B')
      .mockResolvedValueOnce('refresh-B')
      .mockResolvedValueOnce('access-C')
      .mockResolvedValueOnce('refresh-C');
    jwt.verifyAsync.mockResolvedValue({
      sub: user.id,
      role: 'EVENTEE',
      tokenUse: 'refresh',
    });

    const credentials = { email: user.email, password: 'StrongPass123' };
    const sessionA = await service.login(credentials);
    const sessionB = await service.login(credentials);

    await expect(service.refresh(sessionA.refreshToken)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(service.refresh(sessionB.refreshToken)).resolves.toMatchObject({
      refreshToken: 'refresh-C',
    });

    await service.logout(user.id);
    await expect(service.refresh('refresh-C')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects refresh tokens with the wrong token use', async () => {
    jwt.verifyAsync.mockResolvedValue({
      sub: user.id,
      role: 'EVENTEE',
      tokenUse: 'access',
    });

    await expect(
      service.refresh('signed-access-token'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(users.findByIdWithRefreshToken).not.toHaveBeenCalled();
  });

  it('rejects a refresh token when atomic rotation loses a race', async () => {
    jwt.verifyAsync.mockResolvedValue({
      sub: user.id,
      role: 'EVENTEE',
      tokenUse: 'refresh',
    });
    users.findByIdWithRefreshToken.mockResolvedValue({
      ...user,
      hashedRefreshToken: 'wrong-format-but-length-does-not-match',
    });

    await expect(
      service.refresh('signed-refresh-token'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('clears the refresh-token hash on logout', async () => {
    await service.logout(user.id);
    expect(users.saveRefreshTokenHash).toHaveBeenCalledWith(user.id, null);
  });
});
