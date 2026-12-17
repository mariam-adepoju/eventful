import type { User } from '../database/schema.js';

export type PublicUser = Omit<
  User,
  'passwordHash' | 'hashedRefreshToken' | 'hashedRefreshTokens'
>;

export function toPublicUser(user: User): PublicUser {
  const {
    passwordHash: _passwordHash,
    hashedRefreshToken: _hashedRefreshToken,
    hashedRefreshTokens: _hashedRefreshTokens,
    ...publicUser
  } = user;
  return publicUser;
}
