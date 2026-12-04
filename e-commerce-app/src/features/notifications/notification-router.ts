import type { Href } from 'expo-router';
import { z } from 'zod';
import type { ShoppiNotificationPayload } from '../types/notifications';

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

export const shoppiNotificationSchema: z.ZodType<ShoppiNotificationPayload> =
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
    z
      .object({
        ...baseFields,
        type: z.literal('PROMOTION_AVAILABLE'),
        data: promotionDataSchema,
      })
      .strict(),
  ]);

export function parseNotificationPayload(
  raw: unknown,
): ShoppiNotificationPayload | null {
  const result = shoppiNotificationSchema.safeParse(raw);
  if (!result.success) {
    console.warn('Ignored an invalid notification payload.');
    return null;
  }
  return result.data;
}

export function resolveNotificationRoute(
  payload: ShoppiNotificationPayload,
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
    case 'PROMOTION_AVAILABLE':
      return {
        pathname: '/promotions/[id]',
        params: {
          id: payload.data.promotionId,
          title: payload.title,
          message: payload.message,
          timestamp: payload.timestamp,
          promoCode: payload.data.promoCode,
        },
      };
  }
}
