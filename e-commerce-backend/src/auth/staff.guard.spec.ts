import { ForbiddenException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service.js';
import { StaffGuard } from './staff.guard.js';

function createGuard(role: string | null) {
  const findUnique = vi.fn().mockResolvedValue(
    role ? { role } : null,
  );
  const guard = new StaffGuard(
    { user: { findUnique } } as unknown as PrismaService,
  );
  const context = {
    switchToHttp: () => ({
      getRequest: () => ({ user: { sub: 'user-1' } }),
    }),
  } as ExecutionContext;

  return { guard, context, findUnique };
}

describe('StaffGuard', () => {
  it('allows only a user whose current database role is staff', async () => {
    const { guard, context, findUnique } = createGuard('staff');

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      select: { role: true },
    });
  });

  it('rejects customer accounts', async () => {
    const { guard, context } = createGuard('customer');

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('rejects users that no longer exist', async () => {
    const { guard, context } = createGuard(null);

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
