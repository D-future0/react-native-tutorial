import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Response } from 'express';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();

    if (response.headersSent) {
      return;
    }

    const statusCode =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;
    if (exception instanceof HttpException) {
      const body = exception.getResponse();
      response
        .status(statusCode)
        .json(typeof body === 'string' ? { statusCode, message: body } : body);
      return;
    }

    response.status(statusCode).json({
      statusCode,
      message: 'Internal server error',
    });
  }
}
