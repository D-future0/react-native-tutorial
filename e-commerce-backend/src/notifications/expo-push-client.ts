import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { NotificationPayload } from './notification-payload.js';

const EXPO_PUSH_API = 'https://exp.host/--/api/v2/push';
const EXPO_REQUEST_TIMEOUT_MS = 10_000;

const ticketSchema = z.discriminatedUnion('status', [
  z
    .object({
      status: z.literal('ok'),
      id: z.string().min(1),
    })
    .passthrough(),
  z
    .object({
      status: z.literal('error'),
      message: z.string().optional(),
      details: z
        .object({ error: z.string().optional() })
        .passthrough()
        .optional(),
    })
    .passthrough(),
]);

const receiptSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ok') }).passthrough(),
  z
    .object({
      status: z.literal('error'),
      message: z.string().optional(),
      details: z
        .object({ error: z.string().optional() })
        .passthrough()
        .optional(),
    })
    .passthrough(),
]);

const sendResponseSchema = z
  .object({ data: z.array(ticketSchema) })
  .passthrough();
const receiptsResponseSchema = z
  .object({ data: z.record(z.string(), receiptSchema) })
  .passthrough();

export type ExpoPushTicket = z.infer<typeof ticketSchema>;
export type ExpoPushReceipt = z.infer<typeof receiptSchema>;

export interface ExpoPushMessage {
  to: string;
  title: string;
  body: string;
  sound: 'default';
  channelId: 'default';
  data: NotificationPayload & { recipientUserId: string };
}

export class ExpoPushHttpError extends Error {
  constructor(readonly status: number) {
    super(`Expo Push API returned HTTP ${status}.`);
    this.name = 'ExpoPushHttpError';
  }
}

@Injectable()
export class ExpoPushClient {
  async send(messages: ExpoPushMessage[]): Promise<ExpoPushTicket[]> {
    if (messages.length === 0) return [];
    const body = await this.post('/send', messages);
    const result = sendResponseSchema.safeParse(body);
    if (!result.success || result.data.data.length !== messages.length) {
      throw new Error('Expo Push API returned an invalid ticket response.');
    }
    return result.data.data;
  }

  async getReceipts(
    ticketIds: string[],
  ): Promise<Record<string, ExpoPushReceipt>> {
    if (ticketIds.length === 0) return {};
    const body = await this.post('/getReceipts', { ids: ticketIds });
    const result = receiptsResponseSchema.safeParse(body);
    if (!result.success) {
      throw new Error('Expo Push API returned an invalid receipt response.');
    }
    return result.data.data;
  }

  private async post(path: string, payload: unknown): Promise<unknown> {
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      EXPO_REQUEST_TIMEOUT_MS,
    );
    const accessToken = process.env.EXPO_ACCESS_TOKEN;

    try {
      const response = await fetch(`${EXPO_PUSH_API}${path}`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new ExpoPushHttpError(response.status);
      }

      try {
        return await response.json();
      } catch {
        throw new Error('Expo Push API returned invalid JSON.');
      }
    } finally {
      clearTimeout(timeout);
    }
  }
}
