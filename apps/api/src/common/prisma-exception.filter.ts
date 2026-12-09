import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { GqlContextType } from '@nestjs/graphql';
import type { Response } from 'express';
import { Prisma } from '../generated/prisma/client';

/**
 * Maps known Prisma errors to HTTP responses so constraint violations (which
 * also back up tenant isolation rules) never surface as 500s or leak details.
 */
@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(PrismaExceptionFilter.name);

  catch(error: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost): HttpException | void {
    const mapping: Record<string, [HttpStatus, string]> = {
      P2002: [HttpStatus.CONFLICT, 'Resource already exists'],
      P2003: [HttpStatus.CONFLICT, 'Operation violates a relational constraint'],
      P2025: [HttpStatus.NOT_FOUND, 'Resource not found'],
    };
    const mapped = mapping[error.code];
    if (!mapped) {
      this.logger.error(`Unhandled Prisma error ${error.code}`);
    }
    const [status, message] = mapped ?? [HttpStatus.INTERNAL_SERVER_ERROR, 'Internal server error'];

    // GraphQL has no Express response here: returning the exception lets the
    // GraphQL layer format it as a sanitized error instead of the Prisma message.
    if (host.getType<GqlContextType>() === 'graphql') return new HttpException(message, status);

    host.switchToHttp().getResponse<Response>().status(status).json({ statusCode: status, message });
  }
}
