import { Test } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service.js';
import { HealthController } from './health.controller.js';
import { HealthModule } from './health.module.js';

describe('HealthModule', () => {
  it('resolves health dependencies through PrismaModule', async () => {
    const prisma = { $queryRaw: vi.fn() };
    const module = await Test.createTestingModule({
      imports: [HealthModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();

    expect(module.get(HealthController)).toBeInstanceOf(HealthController);
    await module.close();
  });
});
