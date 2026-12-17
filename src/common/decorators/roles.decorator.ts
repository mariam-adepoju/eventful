import { SetMetadata } from '@nestjs/common';
import type { Role } from '../../database/schema.js';

export const ROLES_KEY = 'roles';

/** Usage: @Roles('CREATOR') on a route or controller. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
