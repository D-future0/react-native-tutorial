import type { Href } from 'expo-router';
import { z } from 'zod';
import type {
  RoutableNotificationPayload,
} from '../types/notifications';

const identifierSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/);
const recipientUserIdSchema = identifierSchema;
const orderDataSchema = z
  .object({ orderId: identifierSchema })
  .strict();
const baseFields = {
  version: z.literal(1),
  recipientUserId: recipientUserIdSchema,
  title: z.string().trim().min(1).max(120),
  message: z.string().trim().min(1).max(1000),
  timestamp: z.string().datetime(),
};

export const shoppiNotificationSchema: z.ZodType<RoutableNotificationPayload> =
  z.discriminatedUnion('type', [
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
        type: z.literal('ORDER_CANCELLED'),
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
  ]);

export function parseNotificationPayload(
  raw: unknown,
): RoutableNotificationPayload | null {
  if (
    typeof raw === 'object' &&
    raw !== null &&
    'type' in raw &&
    raw.type === 'PROMOTION_AVAILABLE'
  ) {
    console.warn(
      'Ignored a promotion notification because no authoritative promotion API is available.',
    );
    return null;
  }
  const result = shoppiNotificationSchema.safeParse(raw);
  if (!result.success) {
    console.warn('Ignored an invalid notification payload.');
    return null;
  }
  return result.data;
}

export function resolveNotificationRoute(
  payload: RoutableNotificationPayload,
): Href {
  switch (payload.type) {
    case 'ORDER_CONFIRMED':
    case 'ORDER_PROCESSING':
    case 'ORDER_SHIPPED':
    case 'ORDER_DELIVERED':
    case 'ORDER_CANCELLED':
      return {
        pathname: '/orders/[id]',
        params: { id: payload.data.orderId },
      };
  }
}
