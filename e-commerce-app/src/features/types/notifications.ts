export type NotificationPayloadVersion = 1;

export interface NotificationEventDataMap {
  ORDER_CONFIRMED: {
    orderId: string;
  };
  ORDER_PROCESSING: {
    orderId: string;
  };
  ORDER_SHIPPED: {
    orderId: string;
  };
  ORDER_DELIVERED: {
    orderId: string;
  };
  ORDER_CANCELLED: {
    orderId: string;
  };
  PROMOTION_AVAILABLE: {
    promotionId: string;
  };
}

export type NotificationEventType = keyof NotificationEventDataMap;

export type ShoppiNotificationPayload = {
  [K in NotificationEventType]: {
    version: NotificationPayloadVersion;
    type: K;
    title: string;
    message: string;
    timestamp: string;
    recipientUserId: string;
    data: NotificationEventDataMap[K];
  };
}[NotificationEventType];

export type RoutableNotificationPayload = Exclude<
  ShoppiNotificationPayload,
  { type: 'PROMOTION_AVAILABLE' }
>;
