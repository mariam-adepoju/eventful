import type { Request } from 'express';
import type { Role } from '../../database/schema.js';

export interface AuthUser {
  sub: string; // the user's id
  role: Role;
  tokenUse: 'access' | 'refresh';
}

export interface AuthenticatedRequest extends Request {
  user: AuthUser;
}
