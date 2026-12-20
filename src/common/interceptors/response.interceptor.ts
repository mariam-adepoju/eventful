import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { map, type Observable } from 'rxjs';
import {
  RESPONSE_MESSAGE_KEY,
  SKIP_RESPONSE_WRAP_KEY,
} from '../decorators/response.decorators.js';
import { Paginated, type PaginationMeta } from '../dto/paginated.js';

export interface ApiSuccessResponse<T = unknown> {
  success: true;
  statusCode: number;
  message: string;
  data: T;
  meta?: PaginationMeta;
  path: string;
  timestamp: string;
}

@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();

    const targets = [context.getHandler(), context.getClass()];
    if (
      this.reflector.getAllAndOverride<boolean>(SKIP_RESPONSE_WRAP_KEY, targets)
    ) {
      return next.handle();
    }

    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const message =
      this.reflector.getAllAndOverride<string>(RESPONSE_MESSAGE_KEY, targets) ??
      'Success';

    return next.handle().pipe(
      map((result: unknown): ApiSuccessResponse => {
        const base = {
          success: true as const,
          statusCode: res.statusCode,
          message,
          path: req.originalUrl,
          timestamp: new Date().toISOString(),
        };
        if (result instanceof Paginated) {
          return { ...base, data: result.items, meta: result.meta };
        }
        return { ...base, data: result ?? null };
      }),
    );
  }
}
