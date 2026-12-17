import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { ResponseMessage } from '../common/decorators/response.decorators.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import type { AuthUser } from '../common/types/auth-user.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import { UsersService } from './users.service.js';

@ApiTags('Users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('me')
  @ApiOperation({ summary: 'Get the logged-in user' })
  @ResponseMessage('Profile retrieved')
  getMe(@CurrentUser() current: AuthUser) {
    return this.users.getProfile(current.sub);
  }

  @Patch('me')
  @ApiOperation({ summary: 'Update the logged-in user' })
  @ResponseMessage('Profile updated')
  updateMe(@CurrentUser() current: AuthUser, @Body() dto: UpdateProfileDto) {
    return this.users.updateProfile(current.sub, dto);
  }
}
