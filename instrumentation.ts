import { notifyDeveloperError } from '@/lib/developer-error-alert';

type InstrumentationRequest = {
  path: string;
  method: string;
  headers: Record<string, string | string[] | undefined>;
};

export function onRequestError(
  error: Error,
  request: InstrumentationRequest,
  context: { routerKind: string; routePath: string; routeType: string }
) {
  const path = request.path.startsWith('/') ? request.path : '/' + request.path;
  const safeRequest = new Request(`http://localhost${path}`, { method: request.method });
  const requestId = request.headers['x-request-id'] ?? request.headers['x-vercel-id'];
  void notifyDeveloperError({
    error,
    source: `Unhandled Next.js ${context.routerKind} request error`,
    request: safeRequest,
    context: {
      route: context.routePath,
      routeType: context.routeType,
      method: request.method,
      requestId: Array.isArray(requestId) ? requestId[0] : requestId,
    },
  });
}
