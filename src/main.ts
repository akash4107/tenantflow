import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';

async function bootstrap() {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET (>=32 chars) required');
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true }); // rawBody for Stripe signature
  app.set('trust proxy', 1); // behind ALB
  app.use(helmet(), cookieParser());
  app.enableShutdownHooks();
  app.getHttpAdapter().get('/health', (_q: any, r: any) => r.json({ ok: true }));
  await app.listen(process.env.PORT || 3000, '0.0.0.0');
}
bootstrap();
