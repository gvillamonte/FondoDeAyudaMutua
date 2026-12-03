import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import * as cookieParser from 'cookie-parser';
import * as express from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService);

  // Configurar trust proxy explícitamente solo cuando haya un reverse proxy confiable (Nginx/Cloudflare)
  const trustProxyRaw = configService.get<string>('TRUST_PROXY', 'false');
  if (trustProxyRaw === 'true' || trustProxyRaw === '1') {
    app.getHttpAdapter().getInstance().set('trust proxy', 1);
  } else if (/^\d+$/.test(trustProxyRaw) && Number(trustProxyRaw) > 0) {
    app.getHttpAdapter().getInstance().set('trust proxy', Number(trustProxyRaw));
  }

  app.setGlobalPrefix('api');

  app.use(
    helmet({
      contentSecurityPolicy: {
        reportOnly: true,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          fontSrc: ["'self'"],
          connectSrc: ["'self'", 'http://localhost:3000', 'http://77.112.198.178:3000'],
          objectSrc: ["'none'"],
          frameSrc: ["'self'", 'blob:', 'data:'],
          upgradeInsecureRequests: null,
        },
      },
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  app.use(express.json({ limit: '15mb' }));
  app.use(express.urlencoded({ extended: true, limit: '15mb' }));

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  app.use(cookieParser());

  const corsOrigins = (configService.get<string>('CORS_ORIGIN', 'http://localhost:3000') || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.enableCors({
    origin: corsOrigins.length ? corsOrigins : 'http://localhost:3000',
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Cache-Control', 'Pragma'],
  });

  const config = new DocumentBuilder()
    .setTitle('Sistema de Beneficios Colegiales')
    .setDescription('API para gestión de beneficios y pagos a colegiados')
    .setVersion('1.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document);

  const port = configService.get<number>('PORT', 3001);
  await app.listen(port);
  console.log(`Servidor corriendo en http://localhost:${port}`);
  console.log(`Documentación API: http://localhost:${port}/api/docs`);
}

bootstrap();
