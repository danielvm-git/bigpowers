export const overlaps = (a, b) => a.start < b.end && b.start < a.end;

export const byStart = (a, b) => a.start - b.start || a.id.localeCompare(b.id);
