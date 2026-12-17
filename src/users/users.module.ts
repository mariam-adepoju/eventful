import { Module } from '@nestjs/common';
import { PasswordService } from '../auth/password.service.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { UsersController } from './users.controller.js';
import { UsersRepository } from './users.repository.js';
import { UsersService } from './users.service.js';

@Module({
  controllers: [UsersController],
  providers: [UsersService, UsersRepository, JwtAuthGuard, PasswordService],
  exports: [UsersService, PasswordService],
})
export class UsersModule {}
