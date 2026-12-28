import { createApi } from './server.js';

export function sheetApi(sheet) {
  return createApi([
    ['PUT', '/cells/:ref', ({ params, body }) => { sheet.set(params.ref, body.input ?? ''); }],
    ['GET', '/cells/:ref', ({ params }) =>
      ({ value: sheet.get(params.ref), input: sheet.raw(params.ref) })],
  ]);
}
