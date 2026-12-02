import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  ZodValidationPipe,
  orderCreateSchema,
  orderIdSchema,
  idempotencyKeySchema,
} from '../common/zod-validation.pipe.js';
import type { OrderCreateInput } from '../common/zod-validation.pipe.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { Order, OrdersService } from './orders.service.js';

interface AuthenticatedRequest extends Request {
  user: { sub: string };
}

@UseGuards(JwtAuthGuard)
@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  findAll(@Req() request: AuthenticatedRequest): Promise<Order[]> {
    return this.ordersService.findAll(request.user.sub);
  }

  @Get('idempotency/:key')
  findByIdempotencyKey(
    @Param('key', new ZodValidationPipe(idempotencyKeySchema))
    idempotencyKey: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<Order> {
    return this.ordersService.findByIdempotencyKey(
      idempotencyKey,
      request.user.sub,
    );
  }

  @Post()
  create(
    @Body(new ZodValidationPipe(orderCreateSchema))
    body: OrderCreateInput,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() request: AuthenticatedRequest,
  ): Promise<Order> {
    const validatedKey = new ZodValidationPipe(idempotencyKeySchema).transform(
      idempotencyKey,
    );
    return this.ordersService.create(body, request.user.sub, validatedKey);
  }

  @Get(':id')
  findOne(
    @Param('id', new ZodValidationPipe(orderIdSchema)) id: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<Order> {
    return this.ordersService.findOne(id, request.user.sub);
  }
}
