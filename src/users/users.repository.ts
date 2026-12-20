import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { type NewUser, type User, users } from '../database/schema.js';

@Injectable()
export class UsersRepository {
  constructor(private readonly database: DatabaseService) {}

  async findById(id: string): Promise<User | undefined> {
    const [user] = await this.database.db
      .select()
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    return user;
  }

  async findByEmail(email: string): Promise<User | undefined> {
    const [user] = await this.database.db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    return user;
  }

  async insert(data: NewUser): Promise<User> {
    const [user] = await this.database.db
      .insert(users)
      .values(data)
      .returning();
    return user;
  }

  async update(
    id: string,
    data: Pick<User, 'name'>,
  ): Promise<User | undefined> {
    const [user] = await this.database.db
      .update(users)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning();
    return user;
  }

  /**
   * Stores the hash of the user's CURRENT refresh token (one active session per user).
   * Passing null logs the user out everywhere.
   */
  async updateRefreshTokenHash(
    id: string,
    hashedRefreshToken: string | null,
  ): Promise<void> {
    await this.database.db
      .update(users)
      .set({ hashedRefreshToken, updatedAt: new Date() })
      .where(eq(users.id, id));
  }

  /**
   * Token rotation as a compare-and-swap: the new hash is written only if the stored hash is still
   * the one the caller presented. Two refreshes with the same token cannot both succeed.
   */
  async replaceRefreshTokenHash(
    id: string,
    expectedHash: string,
    hashedRefreshToken: string,
  ): Promise<boolean> {
    const [user] = await this.database.db
      .update(users)
      .set({ hashedRefreshToken, updatedAt: new Date() })
      .where(and(eq(users.id, id), eq(users.hashedRefreshToken, expectedHash)))
      .returning({ id: users.id });
    return Boolean(user);
  }
}
