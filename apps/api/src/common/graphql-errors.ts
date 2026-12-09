import type { GraphQLFormattedError } from 'graphql';

const CODE_BY_STATUS: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  429: 'TOO_MANY_REQUESTS',
};

/**
 * Gives Nest HTTP exceptions stable GraphQL error codes (Nest maps 404/409/429
 * to INTERNAL_SERVER_ERROR) and strips internals: the originalError payload and
 * the message of any unexpected server error.
 */
export function formatGraphqlError(formatted: GraphQLFormattedError): GraphQLFormattedError {
  const { originalError: _originalError, status, ...extensions } = formatted.extensions ?? {};
  const code = typeof status === 'number' ? CODE_BY_STATUS[status] : undefined;
  if (code) return { ...formatted, extensions: { ...extensions, code } };
  if (extensions.code === 'INTERNAL_SERVER_ERROR') {
    return { message: 'Internal server error', path: formatted.path, extensions: { code: 'INTERNAL_SERVER_ERROR' } };
  }
  return { ...formatted, extensions };
}
