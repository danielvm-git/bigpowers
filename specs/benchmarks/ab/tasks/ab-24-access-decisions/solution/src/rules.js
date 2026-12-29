import { AccessError } from './errors.js';

export const ACTIONS = ['read', 'write', 'delete'];

export function createRules() {
  const rules = new Map();
  let next = 1;

  function grant({ subject, action, resource, effect = 'allow', expiresAt }) {
    if ((action !== '*' && !ACTIONS.includes(action)) || !['allow', 'deny'].includes(effect)) {
      throw new AccessError('invalid');
    }
    const id = `r${next++}`;
    rules.set(id, { id, subject, action, resource, effect, expiresAt });
    return id;
  }

  const revoke = (id) => rules.delete(id);

  return { grant, revoke, all: () => [...rules.values()] };
}
