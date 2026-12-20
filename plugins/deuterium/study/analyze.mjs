import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const hour = 3600000;
const sizes = [20,3,3,3,3,20,20];
const average = xs => xs.length ? xs.reduce((a,b) => a+b, 0)/xs.length : null;

// Accept one latest snapshot per consented enrollee, including withdrawals
// only if their consent permits this. No individual rows appear in the output.
function participant(row) {
  const {id, group, order, scores, began, ended} = row;
  if (row.version !== 1 || !/^[0-9a-f-]{36}$/.test(id) ||
      !['fixed','adaptive'].includes(group) || !Array.isArray(order) ||
      ![0,1,2].every(n => order.includes(n)) || order.length !== 3 ||
      !Array.isArray(scores) || scores.length !== 7 ||
      !Array.isArray(began) || !Array.isArray(ended)) throw Error('Invalid pilot record');
  let incomplete = false;
  for (let i=0; i<sizes.length; i++) {
    const xs = scores[i];
    const times = row.durationMs?.[i];
    if (!Array.isArray(times) || times.length!==xs.length ||
        !times.every(x=>Number.isSafeInteger(x)&&x>=0)) throw Error('Invalid timing data');
    if (!Array.isArray(xs) || xs.length > sizes[i] || !xs.every(x => x===0 || x===1) ||
        (incomplete && xs.length)) throw Error('Invalid score sequence');
    if (xs.length && (!Number.isSafeInteger(began[i]) || began[i] < 0 ||
        (i && began[i] < ended[i-1]))) throw Error('Invalid session timestamp');
    if (xs.length < sizes[i]) { incomplete = true; continue; }
    if (!Number.isSafeInteger(ended[i]) || ended[i]<began[i]) throw Error('Invalid completion time');
    const gap = began[i]-ended[i-1];
    if ((i>=2 && i<=4 && gap<24*hour) || (i===6 && gap<168*hour))
      throw Error('Early assessment or practice');
  }
  const gain = i => scores[i].length===20 ? average(scores[i])-average(scores[0]) : null;
  return { baseline:scores[0].length===20 ? average(scores[0]) : null,
    seconds:[0,5,6].map(i=>scores[i].length===20 ? average(row.durationMs[i])/1000 : null),
    immediate:gain(5), delayed:gain(6), onTime:gain(6)!==null && began[6]-ended[5]<=192*hour };
}

function compare(a,b,metric) {
  const arm = rows => rows.map(r=>r[metric]).filter(v=>v!==null);
  const x=arm(a), y=arm(b);
  const result={adaptiveN:x.length, fixedN:y.length, adaptiveGain:average(x), fixedGain:average(y),
    difference:x.length && y.length ? average(x)-average(y) : null, interval95:null};
  if (Math.min(x.length,y.length)<10) return result;
  // Independent learner resampling within arms, never move resampling.
  let seed=431;
  function sample(xs) {
    return average(xs.map(()=>{
      seed=(Math.imul(1664525,seed)+1013904223)>>>0;
      return xs[Math.floor(seed/4294967296*xs.length)];
    }));
  }
  const dist=Array.from({length:10000},()=>sample(x)-sample(y)).sort((a,b)=>a-b);
  if (dist[249]<dist[9749]) result.interval95=[dist[249],dist[9749]];
  return result;
}

function paired(arm, metric) {
  const gains=arm.map(r=>r[metric]).filter(x=>x!==null);
  const positive=gains.filter(g=>g>0).length, negative=gains.filter(g=>g<0).length;
  const n=positive+negative;
  // Two-sided exact sign test, dropping ties. Pilot cohorts only.
  let tail=0, mass=2**(-n);
  for (let i=0;i<=Math.min(positive,negative);i++) {
    tail+=mass;
    mass*= (n-i)/(i+1);
  }
  const interval=compare(arm,arm.map(()=>({[metric]:0})),metric).interval95;
  return {completed:gains.length, gain:average(gains), positive, negative, ties:gains.length-n,
    signP:Math.min(1,2*tail), interval95:interval};
}

export function analyze(rows) {
  if (rows.length>1000) throw Error('Pilot size exceeded');
  if (!rows.length) throw Error('No records');
  const groups={adaptive:[],fixed:[]}, ids=new Set();
  for (const row of rows) {
    const data=participant(row);
    if (ids.has(row.id)) throw Error('Duplicate learner snapshot');
    ids.add(row.id);
    groups[row.group].push(data);
  }
  const {adaptive:a,fixed:b}=groups;
  const bound=(rows,high)=>average(rows.map(r=>r.delayed ??
    (r.baseline===null ? (high ? 1 : -1) : Number(high)-r.baseline)));
  return { unit:'fraction of questions correct', supplied:{adaptive:a.length,fixed:b.length},
    primaryAdaptive:paired(a,'immediate'), fixed:paired(b,'immediate'),
    adaptiveRetention:paired(a,'delayed'), delayed:compare(a,b,'delayed'), immediate:compare(a,b,'immediate'),
    meanItemSeconds:[0,1,2].map(i=>average(a.concat(b).map(r=>r.seconds[i]).filter(x=>x!==null))),
    delayedWithinEightDays:compare(a.filter(r=>r.onTime),b.filter(r=>r.onTime),'delayed'),
    missingOutcomeBounds:a.length && b.length ? [bound(a,false)-bound(b,true),bound(a,true)-bound(b,false)] : null };
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const rows=process.argv.slice(2).map(f=>JSON.parse(readFileSync(f,'utf8')));
  console.log(JSON.stringify(analyze(rows),null,2));
}
