import { sharingPanel } from './share-panel.mjs';
import { completed, prepare, directPolicy } from './submission.mjs';

let automatic;
export function gameTracker(access) {
  let run;
  function resetTracking(imported=false) {
    run=imported ? {blocked:true} : null;
  }

  // Pin the consent revision on the first ply. Never backfill or infer a
  // player's side from the last move of a mixed/manual analysis session.
  function trackMove(game,move,human) {
    if (!run) run={access:access()};
    if (!run.access || run.access!==access() || run.blocked || !move) return;
    const side=human ? move.color : move.color==='w'?'b':'w';
    if (run.side && run.side!==side) {run.blocked=true;return;}
    run.side=side;
    if (game.isGameOver()) {
      run.blocked=true;
      run.access.send(completed(game),side);
    }
  }

  return {resetTracking,trackMove};
}
export const {resetTracking,trackMove}=gameTracker(()=>automatic);

async function configure(request) {
  const res=await fetch('/api/plugins/deuterium',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request)
  });
  const data=await res.json();
  if (!res.ok) throw Error(data.error);
  return data;
}

function cardFor(p,Chess,game) {
  const card=document.createElement('div');
  card.className='plugin';
  function add(tag,text,cls) {
    const e=document.createElement(tag);
    e.textContent=text;
    if (cls) e.className=cls;
    card.appendChild(e);
    return e;
  }
  add('strong',p.id==='deuterium'?'Deuterium':p.name,'plugin-name');
  if (p.version) add('span','v'+p.version,'plugin-version');
  const select=add('select','','plugin-setting');
  select.setAttribute('aria-label',p.id==='deuterium'?'Deuterium game data sharing':p.name+' display');
  const s=p.settings;
  for (const o of s.options) select.add(new Option(o.label,o.value));
  select.value=s.value;
  const desc=add('p',p.description,'plugin-desc');
  const hint=add('div',p.command||p.kind,'plugin-hint');
  if (p.id!=='deuterium') {
    select.onchange=()=>{desc.hidden=hint.hidden=select.value==='compact';};
    select.onchange();
    return card;
  }
  automatic=null;
  if (s.error) {add('p',s.error);select.disabled=true;return card;}
  const target=s.target;
  const direct=target.type==='https';
  const disclosure='Automatically send new completed games against the engine to '+target.address+
    ' for private Deuterium testing and training. Sends moves, result, side, tactical flags and random IDs. No names, clocks or profiles. Moves and network address may identify you. Only play your own games. Turning off stops future sends. Withdraw past games below.';
  add('p',direct?disclosure:
    'Prepare a private attachment. You must send the email yourself. Turning off stops new exports. To withdraw, contact the recipient with your submission ID.');
  const message=add('p','');
  message.setAttribute('role','status');
  function receipts(rows) {
    for (const r of rows) {
      const button=add('button','Withdraw '+r.status+' game '+r.id);
      button.onclick=async()=>{
        if (!confirm('Delete the submitted game from the Deuterium server?')) return;
        try {
          const reply=await configure({action:'delete',target,id:r.id,confirm:true});
          message.textContent='Server confirmed deletion '+reply.submissionId;
          button.remove();
        } catch(e) {message.textContent=e.message;}
      };
    }
  }
  receipts(s.receipts);
  const panel=add('div','','sharing-panel');
  select.onchange=async()=>{
    const value=select.value;
    if (value!=='off' && !confirm('Enable Deuterium game sharing '+(value==='session'?'for this session':'on this device across restarts')+
        '? '+(direct?disclosure:'You must review and email each game yourself.')+' The local training queue is separate.')) {
      select.value=s.value;return;
    }
    automatic=null;
    select.disabled=true;
    panel.replaceChildren();
    try {
      const next=await configure({action:'set',value,target,consent:value!=='off'});
      card.replaceWith(cardFor({...p,settings:next},Chess,game));
    } catch(e) {message.textContent=e.message+' Reload the page before continuing.';}
  };
  if (direct && s.value!=='off') {
    message.textContent='Automatic sharing on for new games against the engine.';
    automatic={async send(pgn,side) {
      const submissionId=crypto.randomUUID();
      message.textContent='Sending completed game...';
      try {
        const data={schema:1,consent:directPolicy,testerId:null,submissionId,...prepare(Chess,pgn,side)};
        const ack=await configure({action:'submit',target,revision:s.revision,consent:true,data});
        message.textContent='Server received game '+ack.submissionId;
        receipts([{id:ack.submissionId,status:'received'}]);
      } catch {
        message.textContent='Delivery unconfirmed. Check receipts after refreshing. No email sent.';
      }
    }};
  } else if (s.value!=='off') {
    sharingPanel(panel,Chess,async()=> (await configure({action:'email',target,consent:true})).testerId,
      game,target.address);
  }
  return card;
}

export async function loadPlugins(Chess,game) {
  const el=document.getElementById('plugins-list');
  try {
    const list=await fetch('/api/plugins').then(r=>r.json());
    el.replaceChildren(...list.map(p=>cardFor(p,Chess,game)));
  } catch {el.textContent='Plugin list unavailable.';}
}
