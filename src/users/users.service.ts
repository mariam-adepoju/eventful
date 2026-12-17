import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isUniqueViolation } from '../common/utils/db-errors.js';
import { PasswordService } from '../auth/password.service.js';
import type { User } from '../database/schema.js';
import type { CreateUserDto } from './dto/create-user.dto.js';
import type { UpdateProfileDto } from './dto/update-profile.dto.js';
import { UsersRepository } from './users.repository.js';
import { type PublicUser, toPublicUser } from './users.type.js';

@Injectable()
export class UsersService {
  constructor(
    private readonly repository: UsersRepository,
    private readonly passwords: PasswordService,
  ) {}

  /* Includes the password hash: for the auth module only, never return this to a client. */
  findByEmailWithHash(email: string): Promise<User | undefined> {
    return this.repository.findByEmail(email);
  }

  /* Rule: emails are unique. Creates the user or throws 409. */
  async createUser(dto: CreateUserDto): Promise<User> {
    if (await this.repository.findByEmail(dto.email)) {
      throw new ConflictException('An account with this email already exists');
    }
    try {
      const passwordHash = await this.passwords.hash(dto.password);
      return await this.repository.insert({
        name: dto.name,
        email: dto.email,
        passwordHash,
        role: dto.role,
      });
    } catch (error) {
      // Two sign-ups racing with the same email: the UNIQUE constraint catches the loser.
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          'An account with this email already exists',
        );
      }
      throw error;
    }
  }

  async getProfile(id: string): Promise<PublicUser> {
    const user = await this.repository.findById(id);
    if (!user) throw new NotFoundException('User not found');
    return toPublicUser(user);
  }

  async updateProfile(id: string, dto: UpdateProfileDto): Promise<PublicUser> {
    const user = await this.repository.update(id, { name: dto.name });
    if (!user) throw new NotFoundException('User not found');
    return toPublicUser(user);
  }

  async saveRefreshTokenHash(
    id: string,
    hashedRefreshToken: string | null,
  ): Promise<void> {
    await this.repository.updateRefreshTokenHash(id, hashedRefreshToken);
  }

  findByIdWithRefreshToken(id: string): Promise<User | undefined> {
    return this.repository.findById(id);
  }

  replaceRefreshTokenHash(
    id: string,
    expectedHash: string,
    newHash: string,
  ): Promise<boolean> {
    return this.repository.replaceRefreshTokenHash(
      id,
      expectedHash,
      newHash,
    );
  }
}
