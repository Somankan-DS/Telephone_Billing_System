import type { Request, Response } from 'express';

// Ensure Vercel uses a writable SQLite path in /tmp before config/prisma initialize
if (process.env.VERCEL && !process.env.DATABASE_URL) {
  process.env.DATABASE_URL = 'file:/tmp/telebill.db';
}

import { createApp } from '../src/app';
import { connectDatabase } from '../src/shared/database';

const app = createApp();
let initPromise: Promise<void> | null = null;

async function ensureInitialized(): Promise<void> {
  if (!initPromise) {
    initPromise = connectDatabase().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  await initPromise;
}

export default async function handler(req: Request, res: Response): Promise<void> {
  await ensureInitialized();
  app(req, res);
}
