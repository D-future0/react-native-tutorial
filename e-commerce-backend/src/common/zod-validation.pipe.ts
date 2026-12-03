import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import { ZodType, z } from 'zod';

@Injectable()
export class ZodValidationPipe<T = unknown> implements PipeTransform {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);

    if (!result.success) {
      throw new BadRequestException({
        statusCode: 400,
        message: 'Validation failed',
        errors: result.error.issues,
      });
    }

    return result.data;
  }
}
export const orderCreateSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            productId: z.string().trim().min(1),
            quantity: z
              .number()
              .int()
              .positive()
              .refine(Number.isSafeInteger, 'Quantity must be a safe integer'),
          })
          .strict(),
      )
      .min(1),
    expectedTotalCents: z
      .number()
      .int()
      .nonnegative()
      .refine(Number.isSafeInteger, 'Expected total must be a safe integer'),
    deliveryAddress: z.string().trim().min(1).max(500),
  })
  .strict();
export type OrderCreateInput = z.infer<typeof orderCreateSchema>;
export const orderIdSchema = z.string().trim().min(1);
export const idempotencyKeySchema = z.string().uuid();
export const orderStatusSchema = z.enum([
  'confirmed',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
]);
export const orderStatusUpdateSchema = z
  .object({ status: orderStatusSchema })
  .strict();
export type OrderStatusInput = z.infer<typeof orderStatusSchema>;
export type OrderStatusUpdateInput = z.infer<typeof orderStatusUpdateSchema>;

export const devicePushRegistrationSchema = z
  .object({
    expoPushToken: z.string().trim().min(1).max(512),
    platform: z.enum(['ios', 'android']),
  })
  .strict();
export type DevicePushRegistrationInput = z.infer<
  typeof devicePushRegistrationSchema
>;
export const devicePushDeactivationSchema = z
  .object({
    registrationId: z.string().trim().min(1).max(128),
    revocationSecret: z.string().min(32).max(128),
  })
  .strict();
export type DevicePushDeactivationInput = z.infer<
  typeof devicePushDeactivationSchema
>;
export const devicePushLogoutSchema = z
  .object({ expoPushToken: z.string().trim().min(1).max(512) })
  .strict();
export type DevicePushLogoutInput = z.infer<typeof devicePushLogoutSchema>;

export interface Product {
  id: string;
  [key: string]: unknown;
}

export const productIdSchema = z.string().trim().min(1);
