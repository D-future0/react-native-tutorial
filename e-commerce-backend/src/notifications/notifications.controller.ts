import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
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

const notificationListQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(30),
    cursor: z.string().trim().min(1).max(128).optional(),
  })
  .strict();
const notificationIdSchema = z.string().trim().min(1).max(128);
type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;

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

@UseGuards(JwtAuthGuard)
@Controller('api/notifications')
export class NotificationInboxController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(notificationListQuerySchema))
    query: NotificationListQuery,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.notificationsService.list(request.user.sub, query);
  }

  @Patch('read-all')
  markAllRead(@Req() request: AuthenticatedRequest) {
    return this.notificationsService.markAllRead(request.user.sub);
  }

  @Patch(':id/read')
  markRead(
    @Param('id', new ZodValidationPipe(notificationIdSchema)) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.notificationsService.markRead(request.user.sub, id);
  }
}
