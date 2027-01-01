import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { createLoggingConfig } from './logging.config.js';

@Module({
  imports: [LoggerModule.forRoot(createLoggingConfig())],
  exports: [LoggerModule],
})
export class LoggingModule {}
