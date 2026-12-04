import type { OrderStatus } from '@prisma/client';
import { z } from 'zod';

const identifierSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/);
const orderDataSchema = z
  .object({
    orderId: identifierSchema,
    orderReference: z.string().trim().min(1).max(64),
  })
  .strict();
const promotionDataSchema = z
  .object({
    promotionId: identifierSchema,
    promoCode: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[a-zA-Z0-9_-]+$/)
      .optional(),
  })
  .strict();
const baseFields = {
  version: z.literal(1),
  title: z.string().trim().min(1).max(120),
  message: z.string().trim().min(1).max(1000),
  timestamp: z.string().datetime(),
};

export const notificationPayloadSchema = z.discriminatedUnion('type', [
  z
    .object({
      ...baseFields,
      type: z.literal('ORDER_CONFIRMED'),
      data: orderDataSchema,
    })
    .strict(),
  z
    .object({
      ...baseFields,
      type: z.literal('ORDER_PROCESSING'),
      data: orderDataSchema,
    })
    .strict(),
  z
    .object({
      ...baseFields,
      type: z.literal('ORDER_SHIPPED'),
      data: orderDataSchema,
    })
    .strict(),
  z
    .object({
      ...baseFields,
      type: z.literal('ORDER_DELIVERED'),
      data: orderDataSchema,
    })
    .strict(),
  z
    .object({
      ...baseFields,
      type: z.literal('ORDER_CANCELLED'),
      data: orderDataSchema,
    })
    .strict(),
  z
    .object({
      ...baseFields,
      type: z.literal('PROMOTION_AVAILABLE'),
      data: promotionDataSchema,
    })
    .strict(),
]);

export type NotificationPayload = z.infer<typeof notificationPayloadSchema>;
type OrderNotificationPayload = Extract<
  NotificationPayload,
  { type: `ORDER_${string}` }
>;

export interface OrderNotificationOutboxInput {
  eventKey: string;
  userId: string;
  payload: OrderNotificationPayload;
}

export function createOrderNotificationOutboxInput(
  orderId: string,
  userId: string,
  status: OrderStatus,
  timestamp = new Date(),
): OrderNotificationOutboxInput {
  const orderReference = orderId;
  const messageReference = orderReference;
  const common = {
    version: 1 as const,
    timestamp: timestamp.toISOString(),
    data: { orderId, orderReference },
  };
  let payload: OrderNotificationPayload;

  switch (status) {
    case 'confirmed':
      payload = {
        ...common,
        type: 'ORDER_CONFIRMED',
        title: 'Order confirmed',
        message: `Order ${messageReference} has been confirmed.`,
      };
      break;
    case 'processing':
      payload = {
        ...common,
        type: 'ORDER_PROCESSING',
        title: 'Order processing',
        message: `Order ${messageReference} is being prepared.`,
      };
      break;
    case 'shipped':
      payload = {
        ...common,
        type: 'ORDER_SHIPPED',
        title: 'Order shipped',
        message: `Order ${messageReference} is on its way.`,
      };
      break;
    case 'delivered':
      payload = {
        ...common,
        type: 'ORDER_DELIVERED',
        title: 'Order delivered',
        message: `Order ${messageReference} has been delivered.`,
      };
      break;
    case 'cancelled':
      payload = {
        ...common,
        type: 'ORDER_CANCELLED',
        title: 'Order cancelled',
        message: `Order ${messageReference} was cancelled.`,
      };
      break;
  }

  return {
    eventKey: `order:${orderId}:${status}`,
    userId,
    payload,
  };
}
