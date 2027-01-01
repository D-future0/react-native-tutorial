import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { OrderStatus as PrismaOrderStatus } from '@prisma/client';
import { createHash } from 'node:crypto';
import {
  CORRELATION_EVENT_NAMES,
  createCorrelationId,
  serializeCorrelationEvent,
} from '../common/correlation/correlation.js';
import type { OrderCreateInput } from '../common/zod-validation.pipe.js';
import { createOrderNotificationOutboxInput } from '../notifications/notification-payload.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface OrderItem {
  productId: string;
  name: string;
  priceCents: number;
  imageUrl: string;
  quantity: number;
}

export interface Order {
  id: string;
  items: OrderItem[];
  totalCents: number;
  status: PrismaOrderStatus;
  deliveryAddress: string | null;
}

export interface StaffOrder extends Order {
  createdAt: Date;
  customerEmail: string | null;
}

interface OrderRecord {
  id: string;
  items: string;
  totalCents: number;
  status: PrismaOrderStatus;
  deliveryAddress: string | null;
  userId?: string | null;
}

const allowedStatusTransitions: Record<
  PrismaOrderStatus,
  readonly PrismaOrderStatus[]
> = {
  confirmed: ['processing', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
};

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(private readonly prisma: PrismaService) {}

  async findAll(userId: string): Promise<Order[]> {
    const orders = await this.prisma.order.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return orders.map((order: OrderRecord) => this.deserialize(order));
  }

  async findAllForStaff(): Promise<StaffOrder[]> {
    const orders = await this.prisma.order.findMany({
      include: { user: { select: { email: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return orders.map((order) => ({
      ...this.deserialize(order),
      createdAt: order.createdAt,
      customerEmail: order.user?.email ?? null,
    }));
  }

  async updateStatus(
    id: string,
    status: PrismaOrderStatus,
    requestId?: string,
  ): Promise<Order> {
    return this.prisma.$transaction(async (transaction) => {
      const current = await transaction.order.findUnique({ where: { id } });
      if (!current) {
        throw new NotFoundException(`Order ${id} not found`);
      }

      if (!allowedStatusTransitions[current.status].includes(status)) {
        throw new ConflictException(
          `Cannot change order status from ${current.status} to ${status}.`,
        );
      }

      const update = await transaction.order.updateMany({
        where: { id, status: current.status },
        data: { status },
      });
      if (update.count !== 1) {
        throw new ConflictException(
          'The order status changed before this update. Refresh and try again.',
        );
      }

      const updated = await transaction.order.findUnique({ where: { id } });
      if (!updated) {
        throw new NotFoundException(`Order ${id} not found`);
      }
      if (updated.userId) {
        const correlationId = createCorrelationId();
        const event = createOrderNotificationOutboxInput(
          updated.id,
          updated.userId,
          updated.status,
        );
        await transaction.notificationOutbox.create({
          data: {
            eventKey: event.eventKey,
            userId: event.userId,
            payload: event.payload,
            correlationId,
            originRequestId: requestId ?? null,
          },
        });
        await transaction.notification.create({
          data: event.notification,
        });
      }
      return this.deserialize(updated);
    });
  }

  async findOne(id: string, userId: string): Promise<Order> {
    const order = await this.prisma.order.findFirst({ where: { id, userId } });

    if (!order) {
      throw new NotFoundException(`Order ${id} not found`);
    }

    return this.deserialize(order);
  }

  async findByIdempotencyKey(key: string, userId: string): Promise<Order> {
    const request = await this.prisma.orderIdempotency.findUnique({
      where: { userId_key: { userId, key } },
    });
    if (!request?.orderId) {
      throw new NotFoundException('Order not found');
    }

    const order = await this.prisma.order.findFirst({
      where: { id: request.orderId, userId },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }

    return this.deserialize(order);
  }

  async create(
    body: OrderCreateInput,
    userId: string,
    idempotencyKey: string,
    requestId?: string,
  ): Promise<Order> {
    const requestHash = createHash('sha256')
      .update(
        JSON.stringify({
          items: [...body.items].sort(
            (left, right) =>
              left.productId.localeCompare(right.productId) ||
              left.quantity - right.quantity,
          ),
          expectedTotalCents: body.expectedTotalCents,
          deliveryAddress: body.deliveryAddress,
        }),
      )
      .digest('hex');
    const idempotencyWhere = {
      userId_key: { userId, key: idempotencyKey },
    };

    try {
      const result = await this.prisma.$transaction(async (transaction) => {
        const existingRequest = await transaction.orderIdempotency.findUnique({
          where: idempotencyWhere,
        });
        if (existingRequest) {
          return {
            order: await this.loadIdempotentOrder(
              existingRequest,
              requestHash,
              (id) => transaction.order.findUnique({ where: { id } }),
            ),
            correlationId: existingRequest.correlationId,
            originRequestId: existingRequest.originRequestId,
            outboxEventId: null,
            replayed: true,
          };
        }

        const correlationId = createCorrelationId();
        const originRequestId = requestId ?? null;
        await transaction.orderIdempotency.create({
          data: {
            userId,
            key: idempotencyKey,
            requestHash,
            correlationId,
            originRequestId,
          },
        });

        const requestedQuantities = new Map<string, number>();
        for (const item of body.items) {
          const quantity =
            (requestedQuantities.get(item.productId) ?? 0) + item.quantity;
          if (!Number.isSafeInteger(quantity)) {
            throw new BadRequestException(
              'Combined item quantity is too large',
            );
          }
          requestedQuantities.set(item.productId, quantity);
        }

        const products = await transaction.product.findMany({
          where: { id: { in: [...requestedQuantities.keys()] } },
        });
        const productById = new Map(
          products.map((product) => [product.id, product]),
        );
        const missingProduct = [...requestedQuantities.keys()].find(
          (productId) => !productById.has(productId),
        );
        if (missingProduct) {
          throw new ConflictException(
            'A product in your bag is no longer available. Refresh your bag and try again.',
          );
        }

        let totalCents = 0;
        const items = [...requestedQuantities].map(([productId, quantity]) => {
          const product = productById.get(productId);
          if (!product) {
            throw new ConflictException(
              'A product in your bag is no longer available. Refresh your bag and try again.',
            );
          }
          if (
            !Number.isSafeInteger(product.priceCents) ||
            product.priceCents < 0
          ) {
            throw new InternalServerErrorException(
              `Product ${productId} has an invalid price`,
            );
          }
          if (product.stockQuantity < quantity) {
            throw new ConflictException(
              `Only ${product.stockQuantity} units of ${product.name} remain in stock.`,
            );
          }

          const lineTotalCents = product.priceCents * quantity;
          if (
            !Number.isSafeInteger(lineTotalCents) ||
            !Number.isSafeInteger(totalCents + lineTotalCents) ||
            totalCents + lineTotalCents > 2_147_483_647
          ) {
            throw new BadRequestException('Order total is too large');
          }
          totalCents += lineTotalCents;

          return {
            productId: product.id,
            name: product.name,
            priceCents: product.priceCents,
            imageUrl: product.imageUrl,
            quantity,
          };
        });

        if (body.expectedTotalCents !== totalCents) {
          throw new ConflictException(
            'Product prices changed. Review the updated total before placing your order.',
          );
        }

        for (const item of items) {
          const result = await transaction.product.updateMany({
            where: {
              id: item.productId,
              priceCents: item.priceCents,
              stockQuantity: { gte: item.quantity },
            },
            data: { stockQuantity: { decrement: item.quantity } },
          });
          if (result.count !== 1) {
            throw new ConflictException(
              'Stock or pricing changed. Refresh your bag and try again.',
            );
          }
        }

        const createdOrder = await transaction.order.create({
          data: {
            items: JSON.stringify(items),
            totalCents,
            deliveryAddress: body.deliveryAddress,
            userId,
          },
        });
        const event = createOrderNotificationOutboxInput(
          createdOrder.id,
          userId,
          createdOrder.status,
        );
        const outboxEvent = await transaction.notificationOutbox.create({
          data: {
            eventKey: event.eventKey,
            userId: event.userId,
            payload: event.payload,
            correlationId,
            originRequestId,
          },
        });
        await transaction.notification.create({
          data: event.notification,
        });
        await transaction.orderIdempotency.update({
          where: idempotencyWhere,
          data: { orderId: createdOrder.id },
        });
        return {
          order: createdOrder,
          correlationId,
          originRequestId,
          outboxEventId: outboxEvent.id,
          replayed: false,
        };
      });

      if (result.replayed) {
        this.logCheckoutReplay(
          result.order.id,
          result.correlationId,
          result.originRequestId,
          requestId,
        );
      } else if (result.outboxEventId) {
        this.logger.log(
          serializeCorrelationEvent({
            event: CORRELATION_EVENT_NAMES.checkoutCommitted,
            correlationId: result.correlationId,
            ...(requestId === undefined ? {} : { requestId }),
            ...(result.originRequestId === null
              ? {}
              : { originRequestId: result.originRequestId }),
            orderId: result.order.id,
            outboxEventId: result.outboxEventId,
          }),
        );
      }
      return this.deserialize(result.order);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const existingRequest = await this.prisma.orderIdempotency.findUnique({
          where: idempotencyWhere,
        });
        if (existingRequest) {
          const order = await this.loadIdempotentOrder(
            existingRequest,
            requestHash,
            (id) => this.prisma.order.findUnique({ where: { id } }),
          );
          this.logCheckoutReplay(
            order.id,
            existingRequest.correlationId,
            existingRequest.originRequestId,
            requestId,
          );
          return this.deserialize(order);
        }
      }
      throw error;
    }
  }

  private logCheckoutReplay(
    orderId: string,
    correlationId: string | null,
    originRequestId: string | null,
    requestId?: string,
  ): void {
    if (correlationId === null) {
      return;
    }

    this.logger.log(
      serializeCorrelationEvent({
        event: CORRELATION_EVENT_NAMES.checkoutReplayed,
        correlationId,
        ...(requestId === undefined ? {} : { requestId }),
        ...(originRequestId === null ? {} : { originRequestId }),
        orderId,
      }),
    );
  }

  private async loadIdempotentOrder(
    idempotency: {
      requestHash: string;
      orderId: string | null;
      correlationId: string | null;
      originRequestId: string | null;
    },
    requestHash: string,
    findOrder: (id: string) => Promise<OrderRecord | null>,
  ): Promise<OrderRecord> {
    if (idempotency.requestHash !== requestHash) {
      throw new ConflictException(
        'This idempotency key was already used for a different order request.',
      );
    }
    if (!idempotency.orderId) {
      throw new InternalServerErrorException(
        'The saved order request has no completed order.',
      );
    }
    const order = await findOrder(idempotency.orderId);
    if (!order) {
      throw new InternalServerErrorException(
        'The saved order request could not be recovered.',
      );
    }
    return order;
  }

  private deserialize(order: OrderRecord): Order {
    return {
      id: order.id,
      items: JSON.parse(order.items),
      totalCents: order.totalCents,
      status: order.status,
      deliveryAddress: order.deliveryAddress,
    };
  }
}
