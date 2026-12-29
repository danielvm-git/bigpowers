import { createServer } from 'node:http';
import { HttpError, readJson } from './body.js';

const STATUS = { not_found: 404, conflict: 409, shortage: 409, invalid_state: 409, cycle: 409 };

const compile = (pattern) =>
  new RegExp(`^${pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`);

function send(response, status, payload) {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(payload === undefined ? '' : JSON.stringify(payload));
}

function fail(response, error) {
  if (error instanceof HttpError) return send(response, error.status, { error: { code: error.code } });
  if (typeof error.code === 'string' && !error.code.startsWith('ERR_')) {
    return send(response, STATUS[error.code] ?? 400, { error: { code: error.code } });
  }
  return send(response, 500, { error: { code: 'internal' } });
}

/** routes: [method, pattern, handler({ params, query, body })] */
export function createApi(routes) {
  const table = routes.map(([method, pattern, handler]) => [method, compile(pattern), handler]);
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://localhost');
      for (const [method, pattern, handler] of table) {
        const match = request.method === method && pattern.exec(url.pathname);
        if (!match) continue;
        const params = Object.fromEntries(
          Object.entries(match.groups ?? {}).map(([k, v]) => [k, decodeURIComponent(v)]));
        const body = method === 'GET' ? {} : await readJson(request);
        const result = await handler({ params, body, query: Object.fromEntries(url.searchParams) });
        return send(response, result === undefined ? 204 : 200, result);
      }
      throw new HttpError(404, 'no_route');
    } catch (error) {
      return fail(response, error);
    }
  });
}
