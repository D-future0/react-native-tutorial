import {
  Controller,
  Delete,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { AvatarService, type AvatarUploadFile } from './avatar.service.js';

interface AuthenticatedRequest extends Request {
  user: { sub: string };
}

@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(private readonly avatarService: AvatarService) {}

  @Post('me/avatar')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  uploadAvatar(
    @Req() request: AuthenticatedRequest,
    @UploadedFile() file: AvatarUploadFile | undefined,
  ) {
    return this.avatarService.uploadProfileImage(request.user.sub, file);
  }

  @Delete('me/avatar')
  deleteAvatar(@Req() request: AuthenticatedRequest) {
    return this.avatarService.deleteProfileImage(request.user.sub);
  }
}
