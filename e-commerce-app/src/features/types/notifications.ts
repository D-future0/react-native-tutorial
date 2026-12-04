export type NotificationPayloadVersion = 1;

export interface NotificationEventDataMap {
  ORDER_CONFIRMED: {
    orderId: string;
    orderReference: string;
  };
  ORDER_PROCESSING: {
    orderId: string;
    orderReference: string;
  };
  ORDER_SHIPPED: {
    orderId: string;
    orderReference: string;
  };
  ORDER_DELIVERED: {
    orderId: string;
    orderReference: string;
  };
  ORDER_CANCELLED: {
    orderId: string;
    orderReference: string;
  };
  PROMOTION_AVAILABLE: {
    promotionId: string;
    promoCode?: string;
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
    data: NotificationEventDataMap[K];
  };
}[NotificationEventType];
