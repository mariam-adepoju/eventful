import bcrypt from 'bcryptjs';
import type { MockInstance } from 'vitest';
import { PasswordService } from './password.service.js';

describe('PasswordService', () => {
  afterEach(() => vi.restoreAllMocks());

  it('uses the configured bcrypt cost for hashes and unknown-user verification', async () => {
    const hash = vi.spyOn(bcrypt, 'hash') as unknown as MockInstance<
      (...args: unknown[]) => Promise<string>
    >;
    hash.mockResolvedValue('dummy-hash');
    const compare = vi.spyOn(bcrypt, 'compare') as unknown as MockInstance<
      (...args: unknown[]) => Promise<boolean>
    >;
    compare.mockResolvedValue(false);
    const passwords = new PasswordService();

    await passwords.hash('user-password');
    await passwords.verify('login-password', undefined);

    expect(hash).toHaveBeenNthCalledWith(1, 'user-password', 12);
    expect(hash).toHaveBeenNthCalledWith(2, expect.any(String), 12);
    expect(compare).toHaveBeenCalledWith('login-password', 'dummy-hash');
  });

  it('compares a supplied password hash without creating a dummy hash', async () => {
    const hash = vi.spyOn(bcrypt, 'hash');
    const compare = vi.spyOn(bcrypt, 'compare') as unknown as MockInstance<
      (...args: unknown[]) => Promise<boolean>
    >;
    compare.mockResolvedValue(true);
    const passwords = new PasswordService();

    await expect(
      passwords.verify('login-password', '$2b$12$stored-hash'),
    ).resolves.toBe(true);

    expect(hash).not.toHaveBeenCalled();
    expect(compare).toHaveBeenCalledWith(
      'login-password',
      '$2b$12$stored-hash',
    );
  });

  it('reuses the dummy hash across unknown-user verification attempts', async () => {
    const hash = vi.spyOn(bcrypt, 'hash') as unknown as MockInstance<
      (...args: unknown[]) => Promise<string>
    >;
    hash.mockResolvedValue('dummy-hash');
    const compare = vi.spyOn(bcrypt, 'compare') as unknown as MockInstance<
      (...args: unknown[]) => Promise<boolean>
    >;
    compare.mockResolvedValue(false);
    const passwords = new PasswordService();

    await passwords.verify('first-password', undefined);
    await passwords.verify('second-password', undefined);

    expect(hash).toHaveBeenCalledTimes(1);
    expect(compare).toHaveBeenNthCalledWith(
      1,
      'first-password',
      'dummy-hash',
    );
    expect(compare).toHaveBeenNthCalledWith(
      2,
      'second-password',
      'dummy-hash',
    );
  });
});
