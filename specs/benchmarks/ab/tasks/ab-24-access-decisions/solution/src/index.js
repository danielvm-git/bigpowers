import { decide } from './decide.js';
import { AccessError } from './errors.js';
import { createGroups } from './groups.js';
import { ACTIONS, createRules } from './rules.js';

export { AccessError } from './errors.js';

export function createAccess({ clock = { now: () => Date.now() } } = {}) {
  const groups = createGroups();
  const rules = createRules();
  const owners = new Map();
  const sealed = [];

  const addResource = (path, { owner } = {}) => {
    if (owner !== undefined) owners.set(path, owner);
  };

  function ownerOf(path) {
    for (let p = path; p; p = p.slice(0, p.lastIndexOf('/'))) {
      if (owners.has(p)) return owners.get(p);
    }
    return owners.get('/');
  }

  function explain(user, action, resource) {
    if (!ACTIONS.includes(action)) throw new AccessError('invalid');
    return decide({
      user, action, resource, rules: rules.all(), distances: groups.distances(user),
      owner: ownerOf(resource), sealed, now: clock.now(),
    });
  }

  return {
    addMember: groups.addMember,
    addResource,
    grant: rules.grant,
    revoke: rules.revoke,
    seal: (path) => { sealed.push(path); },
    explain,
    check: (user, action, resource) => explain(user, action, resource).allowed,
  };
}
