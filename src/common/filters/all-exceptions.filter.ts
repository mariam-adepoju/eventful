import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  getPgErrorCode,
  PG_CHECK_VIOLATION,
  PG_FOREIGN_KEY_VIOLATION,
  PG_INVALID_TEXT_REPRESENTATION,
  PG_NOT_NULL_VIOLATION,
  PG_UNIQUE_VIOLATION,
} from '../utils/db-errors.js';

export interface ApiErrorResponse {
  success: false;
  statusCode: number;
  error: string;
  message: string;
  errors?: string[]; // validation problems, one string per field
  path: string;
  timestamp: string;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();

    const { status, error, message, errors } = this.describe(exception);

    if (status >= 500) {
      this.logger.error(
        `${req.method} ${req.originalUrl}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    const body: ApiErrorResponse = {
      success: false,
      statusCode: status,
      error,
      message,
      ...(errors ? { errors } : {}),
      path: req.originalUrl,
      timestamp: new Date().toISOString(),
    };
    res.status(status).json(body);
  }

  private describe(exception: unknown): {
    status: number;
    error: string;
    message: string;
    errors?: string[];
  } {
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const raw =
        typeof body === 'string'
          ? body
          : (body as { message?: unknown }).message;
      const error = HttpStatus[status]?.replaceAll('_', ' ') ?? exception.name;

      // ValidationPipe sends an array of messages
      if (Array.isArray(raw)) {
        return {
          status,
          error,
          message: 'Validation failed',
          errors: raw.map(String),
        };
      }
      return {
        status,
        error,
        message: typeof raw === 'string' ? raw : exception.message,
      };
    }

    switch (getPgErrorCode(exception)) {
      case PG_CHECK_VIOLATION:
        return {
          status: 400,
          error: 'BAD REQUEST',
          message: 'The submitted data violates a data constraint',
        };
      case PG_UNIQUE_VIOLATION:
        return {
          status: 409,
          error: 'CONFLICT',
          message: 'This record already exists',
        };
      case PG_FOREIGN_KEY_VIOLATION:
        return {
          status: 409,
          error: 'CONFLICT',
          message: 'Related record is missing or still in use',
        };
      case PG_NOT_NULL_VIOLATION:
      case PG_INVALID_TEXT_REPRESENTATION:
        return {
          status: 400,
          error: 'BAD REQUEST',
          message: 'Invalid request data',
        };
    }

    return {
      status: 500,
      error: 'INTERNAL SERVER ERROR',
      message: 'Something went wrong',
    };
  }
}
