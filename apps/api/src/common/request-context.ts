import type { ExecutionContext } from '@nestjs/common';
import { GqlExecutionContext, type GqlContextType } from '@nestjs/graphql';
import type { Request, Response } from 'express';

/** Express request/response for both REST handlers and GraphQL resolvers. */
export function getHttpPair(context: ExecutionContext): { req: Request; res: Response } {
  if (context.getType<GqlContextType>() === 'graphql') {
    const { req, res } = GqlExecutionContext.create(context).getContext<{ req: Request; res: Response }>();
    return { req, res };
  }
  const http = context.switchToHttp();
  return { req: http.getRequest<Request>(), res: http.getResponse<Response>() };
}

/**
 * Organization id of a tenant-scoped call: the :orgId route parameter for REST,
 * or the orgId argument for GraphQL. It is only a lookup key; the membership
 * guard decides whether the caller may use it.
 */
export function getOrgIdArg(context: ExecutionContext): unknown {
  if (context.getType<GqlContextType>() === 'graphql') {
    return GqlExecutionContext.create(context).getArgs<{ orgId?: unknown }>().orgId;
  }
  return context.switchToHttp().getRequest<Request>().params?.orgId;
}
