import { createApi } from './server.js';

export function accessApi(access) {
  return createApi([
    ['POST', '/groups/:group/members', ({ params, body }) => {
      access.addMember(params.group, body.member);
    }],
    ['POST', '/rules', ({ body }) => ({ id: access.grant(body) })],
    ['DELETE', '/rules/:id', ({ params }) => { access.revoke(params.id); }],
    ['GET', '/check', ({ query }) =>
      ({ allowed: access.check(query.user, query.action, query.resource) })],
  ]);
}
