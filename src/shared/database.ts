import { PrismaClient } from '@prisma/client';
import fs from 'fs';
import path from 'path';
import { config } from './config';

declare global {
  // Prevent duplicate PrismaClient instantiation during hot reloads in development
  var __telebill_prisma: PrismaClient | undefined;
}

export const prisma: PrismaClient =
  global.__telebill_prisma ||
  new PrismaClient({
    log: config.NODE_ENV === 'development' ? ['query', 'info', 'warn', 'error'] : ['error'],
  });

if (config.NODE_ENV !== 'production') {
  global.__telebill_prisma = prisma;
}

function getSqliteTargetPath(): string | null {
  if (!config.DATABASE_URL.startsWith('file:')) {
    return null;
  }
  const filePath = config.DATABASE_URL.replace(/^file:/, '').split('?')[0];
  return path.isAbsolute(filePath) ? filePath : path.resolve(process.cwd(), 'prisma', filePath);
}

/**
 * On serverless platforms (e.g. Vercel), the deployment directory is read-only.
 * Copy the bundled clean prisma/seed.db into /tmp if it does not exist yet.
 */
export function ensureSqliteSeededFile(forceReset = false): void {
  const targetPath = getSqliteTargetPath();
  if (!targetPath || !process.env.VERCEL) {
    return;
  }

  const seedPath = path.resolve(process.cwd(), 'prisma', 'seed.db');
  if (!fs.existsSync(seedPath)) {
    throw new Error(`Bundled seed database not found at ${seedPath}`);
  }

  if (forceReset || !fs.existsSync(targetPath)) {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    for (const suffix of ['', '-wal', '-shm']) {
      const candidate = `${targetPath}${suffix}`;
      if (fs.existsSync(candidate)) {
        fs.unlinkSync(candidate);
      }
    }
    fs.copyFileSync(seedPath, targetPath);
    fs.chmodSync(targetPath, 0o666);
    console.log(`✅ Copied seed.db to ${targetPath} (forceReset=${forceReset}).`);
  }
}

/**
 * Reset the writable /tmp SQLite database cleanly from the bundled seed snapshot.
 */
export async function resetSqliteFromSeed(): Promise<void> {
  await prisma.$disconnect();
  ensureSqliteSeededFile(true);
  await connectDatabase();
}

/**
 * Connect to database and configure SQLite WAL mode, busy timeout, and foreign keys.
 */
export async function connectDatabase(): Promise<void> {
  try {
    ensureSqliteSeededFile(false);
    await prisma.$connect();

    // Check if provider is SQLite before applying SQLite PRAGMAs
    if (config.DATABASE_URL.startsWith('file:') || config.DATABASE_URL.includes('.db')) {
      await prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL;');
      await prisma.$queryRawUnsafe('PRAGMA busy_timeout = 5000;');
      await prisma.$queryRawUnsafe('PRAGMA synchronous = NORMAL;');
      await prisma.$queryRawUnsafe('PRAGMA foreign_keys = ON;');
      console.log('✅ SQLite WAL mode enabled: PRAGMA journal_mode = WAL, busy_timeout = 5000, foreign_keys = ON.');
    } else {
      console.log('✅ Relational database connection established.');
    }
  } catch (error) {
    console.error('❌ Failed to connect to database or configure WAL mode:', error);
    throw error;
  }
}

/**
 * Gracefully disconnect Prisma client.
 */
export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
  console.log('🔌 Database connection closed.');
}
