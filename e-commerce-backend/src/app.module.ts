import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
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
import { PrismaModule } from './prisma/prisma.module.js';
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
import { MetricsModule } from './metrics/metrics.module.js';
import { validateMetricsConfiguration } from './metrics/metrics-auth.guard.js';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter.js';
import { LoggingModule } from './common/logging/logging.module.js';

@Module({
  imports: [
    LoggingModule,
    PrismaModule,
    HealthModule,
    MetricsModule,
    ConfigModule.forRoot({
      isGlobal: true,
      validate: (env: Record<string, unknown>) => {
        validateMetricsConfiguration(
          env.METRICS_ENABLED,
          env.METRICS_AUTH_TOKEN,
        );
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
    ProductsService,
    AvatarService,
    NotificationsService,
    ExpoPushClient,
    NotificationDeliveryService,
    {
      provide: APP_FILTER,
      useClass: GlobalExceptionFilter,
    },
  ],
})
export class AppModule {}
