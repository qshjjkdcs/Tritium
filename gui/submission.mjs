// Browser-only handoff. Do not forward PGN headers, free text or profile data.
export const policy = 'deuterium-email-v1';
export const directPolicy = 'deuterium-https-v1';
export const validInbox = s => /^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(s);
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export function completed(game) {
  if (!game.isGameOver()) throw Error('Finish the current game or choose a completed PGN.');
  const result = game.isCheckmate() ? (game.turn() === 'w' ? '0-1' : '1-0') : '1/2-1/2';
  return game.pgn().replace(/\[Result "[^"]*"\]/, '[Result "' + result + '"]').replace(/\*\s*$/, result);
}

export function prepare(Chess, text, side) {
  if (!['w','b'].includes(side)) throw Error('Choose the side you played.');
  if (text.length > 100000 || !text.trim()) throw Error('Select one PGN up to 100 KB.');
  const result = text.trim().split(/\s+/).at(-1);
  const tags = [...text.matchAll(/^[ \t]*\[Result\s+"([^"]+)"\]/gm)];
  if (!['1-0','0-1','1/2-1/2'].includes(result) || tags.length > 1 || (tags.length && tags[0][1] !== result))
    throw Error('Use one completed game with a matching final result.');
  const input = new Chess();
  try { input.loadPgn(text.trim(), { strict:true }); }
  catch { throw Error('Could not replay the PGN. Check the moves and result.'); }
  const h = input.getHeaders();
  if (h.FEN || h.SetUp === '1' || (h.Variant && h.Variant !== 'Standard') || h.Result !== result)
    throw Error('Use a standard game from the starting position.');
  const moves = input.history({verbose:true});
  if (!moves.length || moves.length > 600) throw Error('Expected one game of 1 to 600 half-moves.');
  const game = new Chess(), san = [];
  const record = { model:'Deuterium rules 1', side, decisions:0, plies:moves.length,
    checks:[], captures:[], promotions:[], missedMateInOne:[], allowedMateInOne:[] };
  for (const [i,m] of moves.entries()) {
    if (game.isGameOver()) throw Error('Moves continue past a terminal position.');
    const ours = game.turn() === side;
    const mate = ours && game.moves().some(s => s.endsWith('#'));
    const step = game.move({from:m.from,to:m.to,promotion:m.promotion});
    if (i % 2 === 0) san.push(String(1 + i/2) + '.');
    san.push(step.san);
    if (!ours) continue;
    record.decisions++;
    if (step.captured) record.captures.push(i+1);
    if (step.promotion) record.promotions.push(i+1);
    if (/[+#]$/.test(step.san)) record.checks.push(i+1);
    if (mate && !game.isCheckmate()) record.missedMateInOne.push(i+1);
    if (!game.isGameOver() && game.moves().some(s => s.endsWith('#'))) record.allowedMateInOne.push(i+1);
  }
  if (game.isGameOver() && result !== (game.isCheckmate() ? (game.turn()==='w'?'0-1':'1-0') : '1/2-1/2'))
    throw Error('Result contradicts the final position.');
  if (!record.decisions) throw Error('The selected side did not move.');
  record.ending = game.isCheckmate() ? 'checkmate' : game.isStalemate() ? 'stalemate' :
    game.isDraw() ? 'draw by rules' : 'declared result';
  return {pgn:'[Result "' + result + '"]\n\n' + san.join(' ') + ' ' + result,record};
}

export function bundle(Chess, pgn, side, {consent,testerId,submissionId}) {
  if (consent !== true || typeof testerId !== 'string' || typeof submissionId !== 'string' || !uuid.test(testerId) || !uuid.test(submissionId)) throw Error('Consent and valid random IDs required.');
  return {schema:1,consent:policy,testerId,submissionId,...prepare(Chess,pgn,side)};
}

// Only reconstituted fields may pass into the receiver's private pipeline.
export function verify(Chess, data, expected=policy) {
  if (data?.schema !== 1 || data.consent !== expected) throw Error('Unrecognized format or missing consent.');
  const clean = bundle(Chess,data.pgn,data.record?.side,{consent:true,testerId:data.testerId,submissionId:data.submissionId});
  clean.consent=expected;
  if (JSON.stringify(data) !== JSON.stringify(clean)) throw Error('Unexpected fields or analysis mismatch.');
  return clean;
}

export function draft(to, data) {
  if (!validInbox(to) || !uuid.test(data.submissionId)) throw Error('Invalid address or submission ID.');
  const id = data.submissionId, subject = 'Deuterium game ' + id;
  const filename = 'deuterium-' + id + '.json';
  const body = 'I consent to private Deuterium testing and training using the attached game. Submission ' + id + '.';
  const attachment = JSON.stringify(data,null,2);
  const boundary = 'deuterium-' + id;
  const message = ['X-Unsent: 1','To: '+to,'Subject: '+subject,'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="'+boundary+'"','','--'+boundary,
    'Content-Type: text/plain; charset=us-ascii','',body,'','--'+boundary,
    'Content-Type: application/json; name="'+filename+'"',
    'Content-Disposition: attachment; filename="'+filename+'"','Content-Transfer-Encoding: base64','',
    ...btoa(attachment).match(/.{1,76}/g),'--'+boundary+'--',''].join('\r\n');
  return {message,filename,attachment,subject,mailto:'mailto:'+to+'?subject='+encodeURIComponent(subject)+'&body='+
    encodeURIComponent(body+'\nAttach '+filename+' before sending.')};
}
