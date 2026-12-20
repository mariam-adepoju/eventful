import { ConflictException } from '@nestjs/common';
import { UsersService } from './users.service.js';
import { toPublicUser } from './users.type.js';

describe('UsersService', () => {
  const repository = {
    findByEmail: vi.fn(),
    insert: vi.fn(),
    findById: vi.fn(),
    update: vi.fn(),
  };
  const passwords = { hash: vi.fn() };
  let service: UsersService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new UsersService(repository as never, passwords as never);
  });

  it('creates a user with a password hash and returns no credential fields', async () => {
    repository.findByEmail.mockResolvedValue(undefined);
    passwords.hash.mockResolvedValue('password-hash');
    repository.insert.mockResolvedValue({
      id: 'user-id',
      name: 'Ada',
      email: 'ada@example.com',
      passwordHash: 'password-hash',
      hashedRefreshToken: 'current-refresh-hash',
      role: 'EVENTEE',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const created = await service.createUser({
      name: 'Ada',
      email: 'ada@example.com',
      password: 'StrongPassword123',
      role: 'EVENTEE',
    });

    expect(passwords.hash).toHaveBeenCalledWith('StrongPassword123');
    expect(repository.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Ada',
        email: 'ada@example.com',
        passwordHash: 'password-hash',
        role: 'EVENTEE',
      }),
    );
    const result = toPublicUser(created);
    expect(result).not.toHaveProperty('passwordHash');
    expect(result).not.toHaveProperty('hashedRefreshToken');
  });

  it('rejects an email that is already registered', async () => {
    repository.findByEmail.mockResolvedValue({ id: 'existing-user' });

    await expect(
      service.createUser({
        name: 'Ada',
        email: 'ada@example.com',
        password: 'StrongPassword123',
        role: 'EVENTEE',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(passwords.hash).not.toHaveBeenCalled();
    expect(repository.insert).not.toHaveBeenCalled();
  });
});
