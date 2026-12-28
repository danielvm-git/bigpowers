import { AccessError } from './errors.js';

export function createGroups() {
  const members = new Map();

  /** Shortest number of membership steps from `subject` to each group containing it. */
  function distances(subject) {
    const found = new Map();
    let frontier = [subject];
    for (let step = 1; frontier.length; step += 1) {
      const nextFrontier = [];
      for (const [group, set] of members) {
        if (!found.has(group) && frontier.some((member) => set.has(member))) {
          found.set(group, step);
          nextFrontier.push(group);
        }
      }
      frontier = nextFrontier;
    }
    return found;
  }

  function addMember(group, member) {
    if (group === member || distances(group).has(member)) throw new AccessError('cycle');
    if (!members.has(group)) members.set(group, new Set());
    members.get(group).add(member);
  }

  return { addMember, distances };
}
