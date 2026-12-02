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

export interface Product {
  id: string;
  [key: string]: unknown;
}

export const productIdSchema = z.string().trim().min(1);
