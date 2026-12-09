import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { getHttpPair } from './request-context';

/** ThrottlerGuard that also resolves the request for GraphQL resolvers. */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected getRequestResponse(context: ExecutionContext) {
    return getHttpPair(context);
  }
}
