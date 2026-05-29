import "dotenv/config";
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  try {
    const app = await NestFactory.create(AppModule);
    app.enableCors();
    await app.listen(process.env.PORT ?? 3000, '0.0.0.0');
     } catch (error) {
    console.error('❌ Failed to start server', error);
    process.exit(1);
  }
}

bootstrap();