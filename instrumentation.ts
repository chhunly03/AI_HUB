import { notifyDeveloperError } from '@/lib/developer-error-alert';

export function onRequestError(
  error: Error,
  request: { path: string; method: string; headers: Headers },
  context: { routerKind: string; routePath: string; routeType: string }
) {
  const safeRequest = new Request(
    `http://localhost${request.path.startsWith('/') ? request.path : '/' + request.path}`,
    { method: request.method, headers: request.headers }
  );
  void notifyDeveloperError({
    error,
    source: `Unhandled Next.js ${context.routerKind} request error`,
    request: safeRequest,
    context: {
      route: context.routePath,
      routeType: context.routeType,
      method: request.method,
    },
  });
}
