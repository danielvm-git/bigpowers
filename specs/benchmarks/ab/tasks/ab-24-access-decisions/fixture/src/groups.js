export function createGroups() {
  const members = new Map();

  function addMember(group, member) {
    if (!members.has(group)) members.set(group, new Set());
    members.get(group).add(member);
  }

  const groupsOf = (subject) =>
    [...members].filter(([, set]) => set.has(subject)).map(([group]) => group);

  return { addMember, groupsOf };
}
