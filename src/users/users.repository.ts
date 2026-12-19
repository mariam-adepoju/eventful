import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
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

  async updateRefreshTokenHash(
    id: string,
    hashedRefreshToken: string | null,
  ): Promise<void> {
    if (hashedRefreshToken) {
      const currentHashes = sql`COALESCE(${users.hashedRefreshTokens}, ARRAY[]::text[])`;
      const nextHashes = sql`array_append(${currentHashes}, ${hashedRefreshToken})`;
      await this.database.db
        .update(users)
        .set({
          hashedRefreshToken,
          hashedRefreshTokens: sql`(${nextHashes})[GREATEST(COALESCE(array_length(${users.hashedRefreshTokens}, 1), 0) - 3, 1):COALESCE(array_length(${users.hashedRefreshTokens}, 1), 0) + 1]`,
          updatedAt: new Date(),
        })
        .where(eq(users.id, id));
      return;
    }
    await this.database.db
      .update(users)
      .set({
        hashedRefreshToken: null,
        hashedRefreshTokens: [],
        updatedAt: new Date(),
      })
      .where(eq(users.id, id));
  }

  async replaceRefreshTokenHash(
    id: string,
    expectedHash: string,
    hashedRefreshToken: string,
  ): Promise<boolean> {
    const [user] = await this.database.db
      .update(users)
      .set({
        hashedRefreshToken,
        hashedRefreshTokens: sql`array_replace(COALESCE(${users.hashedRefreshTokens}, ARRAY[]::text[]), ${expectedHash}, ${hashedRefreshToken})`,
        updatedAt: new Date(),
      })
      .where(and(eq(users.id, id), eq(users.hashedRefreshToken, expectedHash)))
      .returning({ id: users.id });
    return Boolean(user);
  }
}
