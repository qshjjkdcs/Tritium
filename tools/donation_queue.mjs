// One writer per queue. Parse the entire snapshot before exposing any records.
export function parseQueue(text) {
  const rows = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim());
  return rows.map(line => {
    const record = JSON.parse(line);
    if (typeof record?.pgn !== 'string' || !record.pgn.trim())
      throw new Error('Invalid donation record');
    return record.pgn;
  });
}
