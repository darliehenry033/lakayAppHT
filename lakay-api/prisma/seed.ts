import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import listings from './seed-data.json';

const db = new PrismaClient();

async function main() {
  const passwordHash = await bcrypt.hash(process.env.SEED_PASSWORD ?? 'ChangeMe123!', 10);
  await db.user.upsert({
    where: { email: 'admin@lakay.local' },
    update: {},
    create: { email: 'admin@lakay.local', passwordHash, firstName: 'LAKAY', lastName: 'Admin', role: 'ADMIN' },
  });
  const owner = await db.user.upsert({
    where: { email: 'owner@lakay.local' },
    update: {},
    create: { email: 'owner@lakay.local', passwordHash, firstName: 'Demo', lastName: 'Owner' },
  });
  if ((await db.property.count()) === 0) {
    for (const l of listings) {
      await db.property.create({ data: { ...(l as any), ownerId: owner.id, status: 'ACTIVE' } });
    }
  }
  console.log('Seeded: admin@lakay.local and owner@lakay.local (see SEED_PASSWORD), sample listings');
}

main().finally(() => db.$disconnect());
