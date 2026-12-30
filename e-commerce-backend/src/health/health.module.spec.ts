import { PrismaModule } from '../prisma/prisma.module.js';
import { HealthModule } from './health.module.js';

describe('HealthModule', () => {
  it('imports the module that provides PrismaService', () => {
    expect(Reflect.getMetadata('imports', HealthModule)).toContain(PrismaModule);
  });
});
