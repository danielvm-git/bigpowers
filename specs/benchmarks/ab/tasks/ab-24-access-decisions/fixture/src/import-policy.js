/**
 * Load rules from lines such as `allow group:eng read /acme`. `member group:eng user:ann`
 * adds a membership. Blank lines and lines starting with `#` are skipped.
 */
export function importPolicy(access, text) {
  const ids = [];
  text.split('\n').forEach((raw, index) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const words = line.split(/\s+/);
    if (words[0] === 'member' && words.length === 3) {
      access.addMember(words[1], words[2]);
    } else if (['allow', 'deny'].includes(words[0]) && words.length === 4) {
      const [effect, subject, action, resource] = words;
      ids.push(access.grant({ effect, subject, action, resource }));
    } else {
      throw new SyntaxError(`bad policy line ${index + 1}`);
    }
  });
  return ids;
}
