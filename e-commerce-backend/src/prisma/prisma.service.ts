import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

const DATABASE_TIMEOUTS_SECONDS = {
  connect_timeout: 5,
  pool_timeout: 5,
  socket_timeout: 10,
};

export function withDatabaseTimeouts(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new Error('DATABASE_URL must use PostgreSQL');
  }

  for (const [parameter, maximum] of Object.entries(
    DATABASE_TIMEOUTS_SECONDS,
  )) {
    const configured = Number(url.searchParams.get(parameter));
    const timeout =
      Number.isSafeInteger(configured) && configured > 0
        ? Math.min(configured, maximum)
        : maximum;
    url.searchParams.set(parameter, String(timeout));
  }

  return url.toString();
}

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    const databaseUrl = process.env.DATABASE_URL;
    super(
      databaseUrl ? { datasourceUrl: withDatabaseTimeouts(databaseUrl) } : {},
    );
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
