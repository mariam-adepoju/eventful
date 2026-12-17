import type { User } from '../database/schema.js';

export type PublicUser = Omit<User, 'passwordHash' | 'hashedRefreshToken'>;

export function toPublicUser(user: User): PublicUser {
  const {
    passwordHash: _passwordHash,
    hashedRefreshToken: _hashedRefreshToken,
    ...publicUser
  } = user;
  return publicUser;
}
