import type { OrderStatus } from '@prisma/client';
import { z } from 'zod';

const identifierSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/);
const orderDataSchema = z
  .object({ orderId: identifierSchema })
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
  notification: {
    eventKey: string;
    userId: string;
    type: OrderNotificationPayload['type'];
    title: string;
    message: string;
    data: { orderId: string };
  };
}

export function createOrderNotificationOutboxInput(
  orderId: string,
  userId: string,
  status: OrderStatus,
  timestamp = new Date(),
): OrderNotificationOutboxInput {
  const common = {
    version: 1 as const,
    timestamp: timestamp.toISOString(),
    data: { orderId },
  };
  let payload: OrderNotificationPayload;

  switch (status) {
    case 'confirmed':
      payload = {
        ...common,
        type: 'ORDER_CONFIRMED',
        title: 'Order confirmed',
        message: 'Your order has been confirmed.',
      };
      break;
    case 'processing':
      payload = {
        ...common,
        type: 'ORDER_PROCESSING',
        title: 'Order processing',
        message: 'Your order is being prepared.',
      };
      break;
    case 'shipped':
      payload = {
        ...common,
        type: 'ORDER_SHIPPED',
        title: 'Order shipped',
        message: 'Your order is on its way.',
      };
      break;
    case 'delivered':
      payload = {
        ...common,
        type: 'ORDER_DELIVERED',
        title: 'Order delivered',
        message: 'Your order has been delivered.',
      };
      break;
    case 'cancelled':
      payload = {
        ...common,
        type: 'ORDER_CANCELLED',
        title: 'Order cancelled',
        message: 'Your order has been cancelled.',
      };
      break;
  }

  const eventKey = `order:${orderId}:${status}`;
  return {
    eventKey,
    userId,
    payload,
    notification: {
      eventKey,
      userId,
      type: payload.type,
      title: payload.title,
      message: payload.message,
      data: payload.data,
    },
  };
}
