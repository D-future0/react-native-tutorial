import { ConflictException, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service.js';
import {
  orderCreateSchema,
  type OrderCreateInput,
} from '../common/zod-validation.pipe.js';
import { OrdersService } from './orders.service.js';

const product = {
  id: 'product-1',
  name: 'Test product',
  priceCents: 1234,
  stockQuantity: 20,
  imageUrl: 'https://example.com/product.jpg',
};
const idempotencyKey = '48d7b05e-9543-4f54-b31f-20be1e842a00';
type TestOrderStatus =
  'confirmed' | 'processing' | 'shipped' | 'delivered' | 'cancelled';

function createService(products = [product], stockUpdateCount = 1) {
  const orderFindMany = vi.fn().mockResolvedValue([]);
  const committedOutboxRecords: Array<Record<string, unknown>> = [];
  let savedIdempotency: {
    userId: string;
    key: string;
    requestHash: string;
    orderId: string | null;
    correlationId: string | null;
    originRequestId: string | null;
  } | null = null;
  let createdOrder: {
    id: string;
    items: string;
    totalCents: number;
    status: TestOrderStatus;
    deliveryAddress: string | null;
    userId: string;
    createdAt: Date;
  } | null = null;
  const orderUpdateMany = vi
    .fn()
    .mockImplementation(
      async ({
        where,
        data,
      }: {
        where: { id: string; status: string };
        data: { status: TestOrderStatus };
      }) => {
        if (
          !createdOrder ||
          createdOrder.id !== where.id ||
          createdOrder.status !== where.status
        ) {
          return { count: 0 };
        }
        createdOrder = { ...createdOrder, status: data.status };
        return { count: 1 };
      },
    );
  const orderFindFirst = vi
    .fn()
    .mockImplementation(
      async ({ where }: { where: { id: string; userId: string } }) =>
        createdOrder?.id === where.id && createdOrder.userId === where.userId
          ? createdOrder
          : null,
    );
  const orderFindUnique = vi.fn().mockImplementation(async () => createdOrder);
  const idempotencyFindUnique = vi
    .fn()
    .mockImplementation(async () => savedIdempotency);
  const notificationOutboxCreate = vi
    .fn()
    .mockImplementation(async ({ data }) => {
      committedOutboxRecords.push(data);
      return { id: 'outbox-1' };
    });
  const notificationCreate = vi.fn().mockResolvedValue({});
  const transaction = {
    product: {
      findMany: vi.fn().mockResolvedValue(products),
      updateMany: vi.fn().mockResolvedValue({ count: stockUpdateCount }),
    },
    order: {
      create: vi.fn().mockImplementation(async ({ data }) => {
        createdOrder = {
          id: 'order-1',
          status: 'confirmed',
          createdAt: new Date(),
          ...data,
        };
        return createdOrder;
      }),
      findUnique: orderFindUnique,
      updateMany: orderUpdateMany,
    },
    notificationOutbox: { create: notificationOutboxCreate },
    notification: { create: notificationCreate },
    orderIdempotency: {
      findUnique: idempotencyFindUnique,
      create: vi.fn().mockImplementation(async ({ data }) => {
        savedIdempotency = { ...data, orderId: null };
        return savedIdempotency;
      }),
      update: vi.fn().mockImplementation(async ({ data }) => {
        if (savedIdempotency) {
          savedIdempotency = { ...savedIdempotency, ...data };
        }
        return savedIdempotency;
      }),
    },
  };
  const transactionMock = vi.fn(
    async (callback: (tx: typeof transaction) => Promise<unknown>) => {
      const previousIdempotency = savedIdempotency;
      const previousOrder = createdOrder;
      const previousOutboxCount = committedOutboxRecords.length;
      try {
        return await callback(transaction);
      } catch (error) {
        savedIdempotency = previousIdempotency;
        createdOrder = previousOrder;
        committedOutboxRecords.length = previousOutboxCount;
        throw error;
      }
    },
  );
  const prisma = {
    order: {
      findMany: orderFindMany,
      findFirst: orderFindFirst,
      findUnique: orderFindUnique,
      updateMany: orderUpdateMany,
    },
    orderIdempotency: { findUnique: idempotencyFindUnique },
    $transaction: transactionMock,
  } as unknown as PrismaService;

  return {
    service: new OrdersService(prisma),
    prisma,
    orderFindMany,
    orderUpdateMany,
    orderFindUnique,
    orderFindFirst,
    transaction,
    transactionMock,
    idempotencyFindUnique,
    notificationOutboxCreate,
    notificationCreate,
    getCommittedOutboxRecords: () => committedOutboxRecords,
    getSavedIdempotency: () => savedIdempotency,
    setSavedIdempotency: (record: NonNullable<typeof savedIdempotency>) => {
      savedIdempotency = record;
    },
  };
}

describe('OrdersService', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('creates a user-owned order using integer prices and atomic stock updates', async () => {
    const {
      service,
      transaction,
      notificationOutboxCreate,
      notificationCreate,
    } = createService();
    const input: OrderCreateInput = {
      items: [{ productId: product.id, quantity: 2 }],
      expectedTotalCents: 2468,
      deliveryAddress: '1 Market Street, San Francisco',
    };

    const order = await service.create(
      input,
      'user-1',
      idempotencyKey,
      'request-001',
    );

    expect(transaction.product.updateMany).toHaveBeenCalledWith({
      where: {
        id: product.id,
        priceCents: product.priceCents,
        stockQuantity: { gte: 2 },
      },
      data: { stockQuantity: { decrement: 2 } },
    });
    expect(transaction.order.create).toHaveBeenCalledWith({
      data: {
        items: JSON.stringify([
          {
            productId: product.id,
            name: product.name,
            priceCents: product.priceCents,
            imageUrl: product.imageUrl,
            quantity: 2,
          },
        ]),
        totalCents: 2468,
        deliveryAddress: '1 Market Street, San Francisco',
        userId: 'user-1',
      },
    });
    expect(notificationOutboxCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventKey: 'order:order-1:confirmed',
        userId: 'user-1',
        correlationId: expect.stringMatching(
          /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i,
        ),
        originRequestId: 'request-001',
        payload: expect.objectContaining({
          version: 1,
          type: 'ORDER_CONFIRMED',
          data: { orderId: 'order-1' },
        }),
      }),
    });
    expect(notificationCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventKey: 'order:order-1:confirmed',
        userId: 'user-1',
        type: 'ORDER_CONFIRMED',
        data: { orderId: 'order-1' },
      }),
    });
    expect(order.totalCents).toBe(2468);
    expect(transaction.orderIdempotency.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        correlationId: expect.stringMatching(
          /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i,
        ),
        originRequestId: 'request-001',
      }),
    });
    expect(
      transaction.orderIdempotency.create.mock.calls[0]?.[0].data
        .correlationId,
    ).toBe(notificationOutboxCreate.mock.calls[0]?.[0].data.correlationId);
  });

  it('rejects a stale total before decrementing inventory', async () => {
    const {
      service,
      transaction,
      getSavedIdempotency,
      getCommittedOutboxRecords,
    } = createService();

    await expect(
      service.create(
        {
          items: [{ productId: product.id, quantity: 2 }],
          expectedTotalCents: 1,
          deliveryAddress: '1 Market Street, San Francisco',
        },
        'user-1',
        idempotencyKey,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(transaction.product.updateMany).not.toHaveBeenCalled();
    expect(transaction.order.create).not.toHaveBeenCalled();
    expect(getSavedIdempotency()).toBeNull();
    expect(getCommittedOutboxRecords()).toHaveLength(0);
  });

  it('rolls back correlation and outbox records when checkout fails after staging them', async () => {
    const {
      service,
      notificationCreate,
      getSavedIdempotency,
      getCommittedOutboxRecords,
    } = createService();
    notificationCreate.mockRejectedValueOnce(
      new Error('simulated notification persistence failure'),
    );

    await expect(
      service.create(
        {
          items: [{ productId: product.id, quantity: 1 }],
          expectedTotalCents: product.priceCents,
          deliveryAddress: '1 Market Street, San Francisco',
        },
        'user-1',
        idempotencyKey,
        'request-failed',
      ),
    ).rejects.toThrow('simulated notification persistence failure');

    expect(getSavedIdempotency()).toBeNull();
    expect(getCommittedOutboxRecords()).toHaveLength(0);
  });

  it('rejects when inventory changes before the conditional update', async () => {
    const { service, transaction } = createService([product], 0);

    await expect(
      service.create(
        {
          items: [{ productId: product.id, quantity: 1 }],
          expectedTotalCents: product.priceCents,
          deliveryAddress: '1 Market Street, San Francisco',
        },
        'user-1',
        idempotencyKey,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(transaction.order.create).not.toHaveBeenCalled();
  });

  it('rejects missing products without creating an order', async () => {
    const { service, transaction } = createService([]);

    await expect(
      service.create(
        {
          items: [{ productId: product.id, quantity: 1 }],
          expectedTotalCents: product.priceCents,
          deliveryAddress: '1 Market Street, San Francisco',
        },
        'user-1',
        idempotencyKey,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(transaction.product.updateMany).not.toHaveBeenCalled();
    expect(transaction.order.create).not.toHaveBeenCalled();
  });

  it('replays the original order when the same key and payload are submitted again', async () => {
    const { service, transaction, getSavedIdempotency } = createService();
    const log = vi.spyOn(Logger.prototype, 'log');
    const request: OrderCreateInput = {
      items: [{ productId: product.id, quantity: 1 }],
      expectedTotalCents: product.priceCents,
      deliveryAddress: '1 Market Street, San Francisco',
    };

    const original = await service.create(
      request,
      'user-1',
      idempotencyKey,
      'request-original',
    );
    const persistedMetadata = getSavedIdempotency();
    const replay = await service.create(
      request,
      'user-1',
      idempotencyKey,
      'request-replay',
    );

    expect(replay).toEqual(original);
    expect(getSavedIdempotency()).toEqual(persistedMetadata);
    expect(getSavedIdempotency()?.correlationId).toEqual(
      expect.any(String),
    );
    expect(getSavedIdempotency()?.originRequestId).toBe('request-original');
    expect(log).toHaveBeenLastCalledWith(
      expect.objectContaining({
        event: 'checkout.replayed',
        correlationId: persistedMetadata?.correlationId,
        requestId: 'request-replay',
        originRequestId: 'request-original',
      }),
    );
    expect(transaction.product.updateMany).toHaveBeenCalledOnce();
    expect(transaction.order.create).toHaveBeenCalledOnce();
  });

  it('replays legacy idempotency records without fabricating correlation metadata', async () => {
    const { service, transaction, getSavedIdempotency, setSavedIdempotency } =
      createService();
    const request: OrderCreateInput = {
      items: [{ productId: product.id, quantity: 1 }],
      expectedTotalCents: product.priceCents,
      deliveryAddress: '1 Market Street, San Francisco',
    };
    const original = await service.create(request, 'user-1', idempotencyKey);
    const saved = getSavedIdempotency();
    if (!saved) {
      throw new Error('Expected the idempotency record to be saved');
    }
    setSavedIdempotency({
      ...saved,
      correlationId: null,
      originRequestId: null,
    });

    await expect(
      service.create(request, 'user-1', idempotencyKey, 'new-request'),
    ).resolves.toEqual(original);

    expect(getSavedIdempotency()).toMatchObject({
      correlationId: null,
      originRequestId: null,
    });
    expect(transaction.orderIdempotency.create).toHaveBeenCalledOnce();
  });

  it('rejects reuse of an idempotency key with a different payload', async () => {
    const { service, transaction } = createService();
    const request: OrderCreateInput = {
      items: [{ productId: product.id, quantity: 1 }],
      expectedTotalCents: product.priceCents,
      deliveryAddress: '1 Market Street, San Francisco',
    };
    await service.create(request, 'user-1', idempotencyKey);

    await expect(
      service.create(
        { ...request, deliveryAddress: '2 Market Street, San Francisco' },
        'user-1',
        idempotencyKey,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(transaction.order.create).toHaveBeenCalledOnce();
  });

  it('replays a committed order after a concurrent idempotency-key collision', async () => {
    const {
      service,
      transactionMock,
      transaction,
      getSavedIdempotency,
      getCommittedOutboxRecords,
    } = createService();
    const log = vi.spyOn(Logger.prototype, 'log');
    const request: OrderCreateInput = {
      items: [{ productId: product.id, quantity: 1 }],
      expectedTotalCents: product.priceCents,
      deliveryAddress: '1 Market Street, San Francisco',
    };
    const original = await service.create(
      request,
      'user-1',
      idempotencyKey,
      'request-winner',
    );
    const winningCorrelationId = getSavedIdempotency()?.correlationId;
    transactionMock.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: '6.19.0',
      }),
    );

    const replay = await service.create(
      request,
      'user-1',
      idempotencyKey,
      'request-loser',
    );

    expect(replay).toEqual(original);
    expect(getSavedIdempotency()?.correlationId).toBe(winningCorrelationId);
    expect(getSavedIdempotency()?.originRequestId).toBe('request-winner');
    expect(getCommittedOutboxRecords()).toHaveLength(1);
    expect(log).toHaveBeenLastCalledWith(
      expect.objectContaining({
        event: 'checkout.replayed',
        correlationId: winningCorrelationId,
        requestId: 'request-loser',
        originRequestId: 'request-winner',
      }),
    );
    expect(transaction.product.updateMany).toHaveBeenCalledOnce();
    expect(transaction.order.create).toHaveBeenCalledOnce();
  });

  it('keeps the winning correlation across simultaneous checkout requests', async () => {
    const {
      service,
      transaction,
      transactionMock,
      getSavedIdempotency,
      setSavedIdempotency,
      getCommittedOutboxRecords,
    } = createService();
    const log = vi.spyOn(Logger.prototype, 'log');
    let releaseReads!: () => void;
    const bothReads = new Promise<void>((resolve) => {
      releaseReads = resolve;
    });
    let readCount = 0;
    transaction.orderIdempotency.findUnique.mockImplementation(async () => {
      readCount += 1;
      if (readCount <= 2) {
        if (readCount === 2) {
          releaseReads();
        }
        await bothReads;
        return null;
      }
      return getSavedIdempotency();
    });

    let releaseWinnerCommit!: () => void;
    const winnerCommitted = new Promise<void>((resolve) => {
      releaseWinnerCommit = resolve;
    });
    transaction.orderIdempotency.create.mockImplementation(
      async ({ data }) => {
        if (getSavedIdempotency()) {
          await winnerCommitted;
          throw new Prisma.PrismaClientKnownRequestError(
            'Unique constraint failed',
            { code: 'P2002', clientVersion: '6.19.0' },
          );
        }
        const record = { ...data, orderId: null };
        setSavedIdempotency(record);
        return record;
      },
    );
    transactionMock.mockImplementation(async (callback) => {
      const previousIdempotency = getSavedIdempotency();
      try {
        const result = await callback(transaction);
        releaseWinnerCommit();
        return result;
      } catch (error) {
        if (
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          error.code !== 'P2002'
        ) {
          if (previousIdempotency) {
            setSavedIdempotency(previousIdempotency);
          }
        }
        throw error;
      }
    });

    const request: OrderCreateInput = {
      items: [{ productId: product.id, quantity: 1 }],
      expectedTotalCents: product.priceCents,
      deliveryAddress: '1 Market Street, San Francisco',
    };
    const [first, second] = await Promise.all([
      service.create(request, 'user-1', idempotencyKey, 'request-first'),
      service.create(request, 'user-1', idempotencyKey, 'request-second'),
    ]);
    const winner = getSavedIdempotency();

    expect(first).toEqual(second);
    expect(winner?.correlationId).toMatch(
      /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i,
    );
    expect(winner?.originRequestId).toMatch(/^request-(first|second)$/);
    expect(getCommittedOutboxRecords()).toHaveLength(1);
    expect(getCommittedOutboxRecords()[0]?.correlationId).toBe(
      winner?.correlationId,
    );
    expect(
      log.mock.calls.some(
        ([record]) =>
          typeof record === 'object' &&
          record !== null &&
          'event' in record &&
          record.event === 'checkout.replayed' &&
          'correlationId' in record &&
          record.correlationId === winner?.correlationId,
      ),
    ).toBe(true);
  });

  it('scopes order reads to the authenticated user', async () => {
    const { service, orderFindMany, orderFindFirst } = createService();

    await service.findAll('user-1');
    expect(orderFindMany.mock.calls[0]?.[0]).toEqual({
      where: { userId: 'user-1' },
      orderBy: { createdAt: 'desc' },
    });

    await expect(service.findOne('order-1', 'user-2')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(orderFindFirst.mock.calls[0]?.[0]).toEqual({
      where: { id: 'order-1', userId: 'user-2' },
    });
  });

  it('updates order status through an allowed sequential transition', async () => {
    const {
      service,
      orderUpdateMany,
      orderFindUnique,
      notificationOutboxCreate,
      notificationCreate,
    } = createService();
    const order = await service.create(
      {
        items: [{ productId: product.id, quantity: 1 }],
        expectedTotalCents: product.priceCents,
        deliveryAddress: '1 Market Street, San Francisco',
      },
      'user-1',
      idempotencyKey,
    );
    await expect(
      service.updateStatus(order.id, 'processing', 'staff-request-001'),
    ).resolves.toMatchObject({ id: order.id, status: 'processing' });
    const checkoutCorrelationId =
      notificationOutboxCreate.mock.calls[0]?.[0].data.correlationId;
    expect(orderUpdateMany).toHaveBeenCalledWith({
      where: { id: order.id, status: 'confirmed' },
      data: { status: 'processing' },
    });
    expect(orderFindUnique).toHaveBeenLastCalledWith({
      where: { id: order.id },
    });
    expect(notificationOutboxCreate).toHaveBeenLastCalledWith({
      data: expect.objectContaining({
        eventKey: 'order:order-1:processing',
        userId: 'user-1',
        correlationId: expect.stringMatching(
          /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i,
        ),
        originRequestId: 'staff-request-001',
        payload: expect.objectContaining({ type: 'ORDER_PROCESSING' }),
      }),
    });
    expect(
      notificationOutboxCreate.mock.calls.at(-1)?.[0].data.correlationId,
    ).not.toBe(checkoutCorrelationId);
    expect(notificationCreate).toHaveBeenLastCalledWith({
      data: expect.objectContaining({
        eventKey: 'order:order-1:processing',
        type: 'ORDER_PROCESSING',
      }),
    });
  });

  it('rejects skipping or reversing an order status', async () => {
    const { service, orderUpdateMany } = createService();
    const order = await service.create(
      {
        items: [{ productId: product.id, quantity: 1 }],
        expectedTotalCents: product.priceCents,
        deliveryAddress: '1 Market Street, San Francisco',
      },
      'user-1',
      idempotencyKey,
    );

    await expect(
      service.updateStatus(order.id, 'shipped'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(orderUpdateMany).not.toHaveBeenCalled();
  });

  it('recovers an order by its user-scoped idempotency key', async () => {
    const { service, prisma, orderFindFirst } = createService();
    const order = await service.create(
      {
        items: [{ productId: product.id, quantity: 1 }],
        expectedTotalCents: product.priceCents,
        deliveryAddress: '1 Market Street, San Francisco',
      },
      'user-1',
      idempotencyKey,
    );

    const recovered = await service.findByIdempotencyKey(
      idempotencyKey,
      'user-1',
    );

    expect(recovered).toEqual(order);
    expect(prisma.orderIdempotency.findUnique).toHaveBeenLastCalledWith({
      where: { userId_key: { userId: 'user-1', key: idempotencyKey } },
    });
    expect(orderFindFirst).toHaveBeenLastCalledWith({
      where: { id: order.id, userId: 'user-1' },
    });
  });

  it('does not disclose an idempotency key belonging to another user', async () => {
    const { service } = createService();
    await service.create(
      {
        items: [{ productId: product.id, quantity: 1 }],
        expectedTotalCents: product.priceCents,
        deliveryAddress: '1 Market Street, San Francisco',
      },
      'user-1',
      idempotencyKey,
    );

    await expect(
      service.findByIdempotencyKey(idempotencyKey, 'user-2'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects client-supplied prices and invalid quantities', () => {
    expect(
      orderCreateSchema.safeParse({
        items: [{ productId: product.id, quantity: 1, priceCents: 1 }],
        expectedTotalCents: 1,
        deliveryAddress: '1 Market Street, San Francisco',
      }).success,
    ).toBe(false);
    expect(
      orderCreateSchema.safeParse({
        items: [{ productId: product.id, quantity: 0 }],
        expectedTotalCents: 0,
        deliveryAddress: '1 Market Street, San Francisco',
      }).success,
    ).toBe(false);
    expect(
      orderCreateSchema.safeParse({
        items: [{ productId: product.id, quantity: 1 }],
        expectedTotalCents: product.priceCents,
        deliveryAddress: '   ',
      }).success,
    ).toBe(false);
    expect(
      orderCreateSchema.safeParse({
        items: [{ productId: product.id, quantity: 1 }],
        expectedTotalCents: product.priceCents,
      }).success,
    ).toBe(false);
    expect(
      orderCreateSchema.safeParse({
        items: [{ productId: product.id, quantity: 1 }],
        expectedTotalCents: product.priceCents,
        deliveryAddress: 'x'.repeat(501),
      }).success,
    ).toBe(false);
  });
});
