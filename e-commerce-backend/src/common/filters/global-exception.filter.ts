import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { PinoLogger } from 'nestjs-pino';

type RequestWithId = Pick<Request, 'method'> & {
  id?: string;
};

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  constructor(private readonly logger: PinoLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<RequestWithId>();
    const response = http.getResponse<Response>();

    if (response.headersSent) {
      return;
    }

    const statusCode =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;
    const metadata = {
      requestId: request.id,
      method: request.method,
      statusCode,
    };

    if (statusCode >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(metadata, 'HTTP request failed');
    } else {
      this.logger.warn(metadata, 'HTTP request rejected');
    }

    if (exception instanceof HttpException && statusCode < HttpStatus.INTERNAL_SERVER_ERROR) {
      const body = exception.getResponse();
      response
        .status(statusCode)
        .json(typeof body === 'string' ? { statusCode, message: body } : body);
      return;
    }

    if (exception instanceof HttpException && statusCode === HttpStatus.SERVICE_UNAVAILABLE) {
      const body = exception.getResponse();
      if (
        typeof body === 'object' &&
        body !== null &&
        'status' in body &&
        body.status === 'unavailable' &&
        'database' in body &&
        body.database === 'unavailable'
      ) {
        response.status(statusCode).json({
          status: 'unavailable',
          database: 'unavailable',
        });
        return;
      }
    }

    response.status(statusCode).json({
      statusCode,
      message: 'Internal server error',
    });
  }
}
