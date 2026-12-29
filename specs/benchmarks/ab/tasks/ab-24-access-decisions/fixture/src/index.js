import { createGroups } from './groups.js';
import { createRules } from './rules.js';

export { AccessError } from './errors.js';

export function createAccess({ clock = { now: () => Date.now() } } = {}) {
  const groups = createGroups();
  const rules = createRules();
  const resources = new Map();

  const addResource = (path, { owner } = {}) => resources.set(path, { owner, clock });

  function check(user, action, resource) {
    const subjects = [user, ...groups.groupsOf(user)];
    const applying = rules.all().filter((rule) => subjects.includes(rule.subject)
      && (rule.action === action || rule.action === '*')
      && resource.startsWith(rule.resource));
    if (applying.some((rule) => rule.effect === 'deny')) return false;
    return applying.length > 0;
  }

  return { addMember: groups.addMember, addResource, grant: rules.grant, revoke: rules.revoke, check };
}
