import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AuthController } from './auth/auth.controller.js';
import { AuthService } from './auth/auth.service.js';
import { JwtAuthGuard } from './auth/jwt-auth.guard.js';
import { StaffGuard } from './auth/staff.guard.js';
import { ProductsController } from './products/products.controller.js';
import { OrdersController } from './orders/orders.controller.js';
import { OrdersService } from './orders/orders.service.js';
import { PrismaService } from './prisma/prisma.service.js';
import { ProductsService } from './products/products.service.js';
import { UsersController } from './users/users.controller.js';
import { AvatarService } from './users/avatar.service.js';
import {
  NotificationInboxController,
  NotificationsController,
} from './notifications/notifications.controller.js';
import { NotificationsService } from './notifications/notifications.service.js';
import { ExpoPushClient } from './notifications/expo-push-client.js';
import { NotificationDeliveryService } from './notifications/notification-delivery.service.js';
import { HealthModule } from './health/health.module.js';

@Module({
  imports: [
    HealthModule,
    ConfigModule.forRoot({
      isGlobal: true,
      validate: (env: Record<string, unknown>) => {
        const secret = env.JWT_SECRET;
        if (typeof secret !== 'string' || secret.length < 32) {
          throw new Error(
            'JWT_SECRET must be set and at least 32 characters long',
          );
        }
        return env;
      },
    }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: { expiresIn: '1h' },
      }),
    }),
  ],
  controllers: [
    AppController,
    AuthController,
    ProductsController,
    OrdersController,
    UsersController,
    NotificationsController,
    NotificationInboxController,
  ],
  providers: [
    AppService,
    AuthService,
    JwtAuthGuard,
    StaffGuard,
    OrdersService,
    PrismaService,
    ProductsService,
    AvatarService,
    NotificationsService,
    ExpoPushClient,
    NotificationDeliveryService,
  ],
  exports: [PrismaService],
})
export class AppModule {}
