import { ACTIONS } from './rules.js';

const covers = (above, path) => path === above || path.startsWith(above === '/' ? '/' : `${above}/`);

function concerns(rule, action) {
  if (rule.action === '*') return true;
  const wanted = ACTIONS.indexOf(action);
  const ruled = ACTIONS.indexOf(rule.action);
  return rule.effect === 'allow' ? ruled >= wanted : ruled <= wanted;
}

/** Lower is stronger: user 0, owner 1, groups 1 + steps, everyone last. */
function rank(rule, user, distances, isOwner) {
  if (rule.subject === user) return 0;
  if (rule.subject === 'owner') return isOwner ? 1 : null;
  if (rule.subject === 'everyone') return Infinity;
  return distances.has(rule.subject) ? 1 + distances.get(rule.subject) : null;
}

export function decide({ user, action, resource, rules, distances, owner, sealed, now }) {
  const isOwner = owner !== undefined && (owner === user || distances.has(owner));
  const seal = sealed.filter((p) => covers(p, resource)).sort((a, b) => b.length - a.length)[0];
  const applying = rules
    .filter((r) => (r.expiresAt === undefined || now < r.expiresAt)
      && covers(r.resource, resource) && concerns(r, action)
      && !(seal && r.effect === 'allow' && !covers(seal, r.resource)))
    .map((r) => ({ ...r, rank: rank(r, user, distances, isOwner) }))
    .filter((r) => r.rank !== null);

  const absolute = applying.find((r) => r.subject === 'everyone' && r.effect === 'deny'
    && r.resource !== resource);
  if (absolute) return { allowed: false, rule: absolute.id };
  if (!applying.length) return { allowed: false, rule: null };

  const depth = Math.max(...applying.map((r) => r.resource.length));
  const closest = applying.filter((r) => r.resource.length === depth);
  const best = Math.min(...closest.map((r) => r.rank));
  const tied = closest.filter((r) => r.rank === best);
  const winner = tied.find((r) => r.effect === 'deny') ?? tied[0];
  return { allowed: winner.effect === 'allow', rule: winner.id };
}
