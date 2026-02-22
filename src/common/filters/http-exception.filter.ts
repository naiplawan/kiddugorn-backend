import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Response } from 'express';
import { ErrorCodes, ErrorMessages } from '../constants/errors';

export interface ErrorResponse {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let errorCode: string = ErrorCodes.INTERNAL_ERROR;
    let details: unknown = undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exceptionResponse = exception.getResponse();

      if (typeof exceptionResponse === 'object' && exceptionResponse !== null) {
        const resp = exceptionResponse as Record<string, unknown>;
        if (resp['code']) {
          errorCode = resp['code'] as string;
        }
        if (resp['details']) {
          details = resp['details'];
        }
        if (resp['message'] && !resp['code']) {
          // Validation error from class-validator
          errorCode = ErrorCodes.VALIDATION_ERROR;
          details = resp['message'];
        }
      }
    }

    // Handle Prisma errors
    if (exception instanceof Error) {
      const errorMessage = exception.message;
      if (errorMessage?.includes('Prisma')) {
        status = HttpStatus.INTERNAL_SERVER_ERROR;
        errorCode = ErrorCodes.INTERNAL_ERROR;
      }
    }

    const message = ErrorMessages[errorCode] ?? 'เกิดข้อผิดพลาด';

    const errorResponse: ErrorResponse = {
      error: {
        code: errorCode,
        message,
        ...(details !== undefined && { details }),
      },
    };

    response.status(status).json(errorResponse);
  }
}
