import { completed, prepare, bundle, draft, validInbox } from './submission.mjs';

function save(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text],{type}));
  a.download = name;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href), 30000);
}

export function sharingPanel(host, Chess, getAccess, currentGame, inbox) {
  host.innerHTML = '<label>Completed PGN <input type="file" accept=".pgn,.txt"></label>' +
    '<button type="button" class="current">Use finished board</button>' +
    '<label>Or paste a completed game<textarea rows="4" placeholder="One PGN with final result"></textarea></label>' +
    '<label>Your side <select><option value="">Choose side</option><option value="w">White</option><option value="b">Black</option></select></label>' +
    '<label>Private recipient <input type="email" autocomplete="off" placeholder="Enter the team inbox"></label>' +
    '<button type="button" class="review">Review cleaned game</button><p role="status"></p>' +
    '<section hidden><pre></pre><label class="agree"><input type="checkbox"> I have permission to share this completed game. I consent to Evan and the Tritium team using the previewed moves, side, result, analysis and random IDs for private Deuterium testing and training.</label>' +
    '<p>Your email shows your sender address. Names, ratings, dates, comments, clocks and profiles are excluded from the attachment. Moves may still identify a game.</p>' +
    '<button type="button" class="draft">Save email draft with attachment</button>' +
    '<p>Open the .eml in a compatible mail app. Verify the recipient and attachment, then press Send. If the draft opens read-only, use the two steps below.</p>' +
    '<button type="button" class="download">1. Save JSON attachment</button> <button type="button" class="mail">2. Open email and attach JSON</button>' +
    '<p class="receipt"></p></section>';
  const $ = q => host.querySelector(q);
  const source = $('textarea'), side = $('select'), to = $('input[type=email]'), consent = $('.agree input');
  const status = $('[role=status]'), actions = [$('.draft'),$('.download'),$('.mail')];
  if (validInbox(inbox)) { to.value = inbox; to.readOnly = true; }
  if (!currentGame) $('.current').hidden=true;
  let prepared, revision=0;
  const sync = () => actions.forEach(b => b.disabled=!consent.checked || !prepared);
  function reset() {
    revision++; prepared=null; consent.checked=false; $('section').hidden=true;
    status.textContent=''; $('pre').textContent=''; $('.receipt').textContent=''; sync();
  }
  reset();
  consent.onchange=sync;
  source.oninput=side.onchange=to.oninput=reset;
  $('.current').onclick=()=>{
    reset();source.value='';
    try { source.value=completed(currentGame); } catch (error) { status.textContent=error.message; }
  };
  $('input[type=file]').onchange=async e=>{
    const file=e.target.files[0];e.target.value='';reset();source.value='';
    const version=revision;
    if (!file) return;
    if (file.size>100000) {status.textContent='Use one PGN under 100 KB.';return;}
    try { const text=await file.text(); if (revision===version) source.value=text; }
    catch { status.textContent='Unable to read the selected file.'; }
  };
  $('.review').onclick=()=>{
    reset();
    try {
      if (!validInbox(to.value)) throw Error('Enter the private inbox supplied by the team.');
      const game=prepare(Chess,source.value,side.value);
      prepared={game,side:side.value,recipient:to.value,id:crypto.randomUUID()};
      $('pre').textContent=game.pgn+'\n\n'+JSON.stringify(game.record,null,2);
      $('section').hidden=false;
    } catch (e) {status.textContent=e.message;}
  };
  async function deliver(kind) {
    const p=prepared;
    if (!consent.checked||!p) return;
    try {
      const testerId=await getAccess();
      if (p!==prepared||!host.isConnected||!consent.checked) return;
      const data=bundle(Chess,p.game.pgn,p.side,{consent:consent.checked,testerId,submissionId:p.id});
      const out=draft(p.recipient,data);
      if (kind==='draft') save('deuterium-'+p.id+'.eml',out.message,'message/rfc822');
      if (kind==='download') save(out.filename,out.attachment,'application/json');
      if (kind==='mail') location.href=out.mailto;
      $('.receipt').textContent='No automatic send. Check Sent mail for '+out.subject+
        '. To withdraw, email '+p.recipient+' from the sending account with subject "Delete '+out.subject+'".';
    } catch (error) {reset();status.textContent=error.message;}
  }
  for(const name of ['draft','download','mail']) $('.'+name).onclick=()=>deliver(name);
}
