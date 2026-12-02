import {
  Body,
  Controller,
  Delete,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import {
  devicePushDeactivationSchema,
  devicePushLogoutSchema,
  devicePushRegistrationSchema,
} from '../common/zod-validation.pipe.js';
import type {
  DevicePushDeactivationInput,
  DevicePushLogoutInput,
  DevicePushRegistrationInput,
} from '../common/zod-validation.pipe.js';
import { NotificationsService } from './notifications.service.js';

interface AuthenticatedRequest extends Request {
  user: { sub: string };
}

@Controller('api/notifications/devices')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  register(
    @Body(new ZodValidationPipe(devicePushRegistrationSchema))
    body: DevicePushRegistrationInput,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.notificationsService.registerDevice(request.user.sub, body);
  }

  @Delete()
  @UseGuards(JwtAuthGuard)
  logout(
    @Body(new ZodValidationPipe(devicePushLogoutSchema))
    body: DevicePushLogoutInput,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.notificationsService.logoutDevice(request.user.sub, body);
  }

  @Post('deactivate')
  deactivate(
    @Body(new ZodValidationPipe(devicePushDeactivationSchema))
    body: DevicePushDeactivationInput,
  ) {
    return this.notificationsService.deactivateWithSecret(body);
  }
}
