import 'dotenv/config';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

function requireBearerToken(token: string) {
  const expected = digest(`Bearer ${token}`);
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const actual = digest(req.headers.authorization ?? '');
    if (timingSafeEqual(expected, actual)) return next();

    res.writeHead(401, { 'WWW-Authenticate': 'Bearer' });
    res.end();
  };
}

async function bootstrap() {
  const token = process.env.WALLET_API_TOKEN?.trim();
  const production = process.env.NODE_ENV === 'production';
  const localDemo = process.env.WALLET_LOCAL_DEMO === 'true';
  if (production && !localDemo && !token) {
    throw new Error('WALLET_API_TOKEN is required in production');
  }

  const app = await NestFactory.create(AppModule);
  if (token) app.use(requireBearerToken(token));
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000, process.env.HOST ?? '127.0.0.1');
  Logger.log(`Listening at ${await app.getUrl()}/graphql`, 'Bootstrap');
}

await bootstrap();
