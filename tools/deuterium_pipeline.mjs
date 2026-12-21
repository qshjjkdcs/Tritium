// Deuterium prototype pipeline (first functional step; owner spec 2026-12-21 16:02).
// Generates a SIMULATED calibration dataset (explicitly marked simulated, not genuine human data),
// trains a lightweight multiclass logistic mistake model, validates on a holdout, writes a versioned
// model package (features, weights, calibration, compatibility, validation). Also exports a loader.
// Usage: node tools/deuterium_pipeline.mjs [--out models/deuterium-model-v1.json]
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const arg=(n,d)=>{const i=process.argv.indexOf('--'+n);return i>=0?process.argv[i+1]:d;};
const out=arg('out','models/deuterium-model-v1.json');
const CATEGORIES=['none','tactical','positional','opening'];

function rng(seed){let s=seed>>>0;return ()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};}
const r=rng(20261221);

// Feature definition (v1): order is part of the model package contract.
const FEATURES=['rating/2400','isBlitz','isRapid','phaseMiddlegame','phaseEndgame','evalBefore/400','timeLeftFraction'];

function example(){
  const rating=800+Math.floor(r()*1400-0)|0; // 800..2199
  const tc=r(); const isBlitz=tc<0.3?1:0, isRapid=tc>=0.3&&tc<0.6?1:0;
  const moveNo=5+Math.floor(r()*60);
  const phaseMid=moveNo>=15&&moveNo<45?1:0, phaseEnd=moveNo>=45?1:0;
  const evalBefore=Math.round((r()*2-1)*500);
  const timeLeft=r();
  const x=[rating/2400,isBlitz,isRapid,phaseMid,phaseEnd,evalBefore/400,timeLeft];

  // "true" simulated policy (not chess-derived): logits for the 4 categories.
  const l0=1.3 - rating/1800 - 0.5*isBlitz - 0.3*(1-timeLeft) + 0.15*phaseMid;
  const l1= 0.2 + 0.4*isBlitz*(1-timeLeft) + 0.25*Math.max(0,evalBefore/400<0?-evalBefore/400:0)*0.4 + 0.5*phaseEnd;
  const l2= -0.2 + 0.3*phaseMid + 0.2*(moveNo/64) + 0.2*(rating<1400?1:0);
  const l3= -0.9 + 0.6*(1-phaseMid- phaseEnd>0.5?1:0) + 0.4*(moveNo<15?1:0);
  const ls=[l0,l1,l2,l3]; const mx=Math.max(...ls); const p=ls.map(v=>Math.exp(v-mx)); const Z=p.reduce((a,b)=>a+b,0); let u=r()*Z, lab=0;
  for(let i=0;i<4;i++){u-=p[i]; if(u<=0){lab=i;break;}}
  return {x, label:lab, simulated:true};
}

const rows=[]; for(let i=0;i<4000;i++) rows.push(example());
const N=rows.length, NTrain=Math.floor(N*0.8);
const train=rows.slice(0,NTrain), val=rows.slice(NTrain);

const C=4, D=FEATURES.length;
const W=Array.from({length:C},()=>Array(D).fill(0)), b=Array(C).fill(0);

function logits(x){return W.map((w,c)=>{let s=b[c];for(let j=0;j<D;j++)s+=w[j]*x[j];return s;});}
function probs(x){const l=logits(x);const m=Math.max(...l);const e=l.map(v=>Math.exp(v-m));const z=e.reduce((a,v)=>a+v,0);return e.map(v=>v/z);}
function lossOn(set){
  let loss=0, correct=0;
  for(const {x,label} of set){const p=probs(x); loss-=Math.log(Math.max(1e-12,p[label])); let best=0; for(let c=1;c<C;c++) if(p[c]>p[best]) best=c; if(best===label) correct++;}
  return {loss:loss/set.length, acc:correct/set.length};
}
const lr=0.05, epochs=30;
for(let ep=0; ep<epochs; ep++){
  const gW=Array.from({length:C},()=>Array(D).fill(0)), gb=Array(C).fill(0);
  for(const {x,label} of train){const p=probs(x);for(let c=0;c<C;c++){const d=p[c]-(c===label?1:0);gb[c]+=d;for(let j=0;j<D;j++)gW[c][j]+=d*x[j];}}
  for(let c=0;c<C;c++){b[c]-=lr*gb[c]/train.length;for(let j=0;j<D;j++)W[c][j]-=lr*gW[c][j]/train.length;}
}
const valMetrics=lossOn(val), trainMetrics=lossOn(train);

const pkg={
  schema:'deuterium-model-package', version:'deuterium-model-1', createdAt:new Date().toISOString(),
  task:'mistake category probability (softmax logistic regression)',
  featureDefs:FEATURES, categories:CATEGORIES, weights:W, bias:b,
  calibration:{softmax:true, trainingLoss:trainMetrics.loss},
  compatibility:{engine:'Tritium Fusion', minVersion:'0.1.53', featureDefsVersion:'v1'},
  validation:{split:'80/20 holdout', validation:{loss:valMetrics.loss, accuracy:valMetrics.acc}, training:{loss:trainMetrics.loss, accuracy:trainMetrics.acc}, rows:rows.length, trainRows:train.length, valRows:val.length},
  provenance:{kind:'simulated', note:'SIMULATED calibration data only - not genuine human games. For initial testing per owner spec.', generator:'tools/deuterium_pipeline.mjs', seed:20261221}
};
mkdirSync(dirname(out),{recursive:true});
writeFileSync(out, JSON.stringify(pkg,null,2));
console.log(JSON.stringify({wrote:out,rows:rows.length,valAcc:valMetrics.acc,valLoss:valMetrics.loss,trainAcc:trainMetrics.acc}));

// Loader (exported for reuse / tests).
export function loadDeuteriumModel(path){
  const m=JSON.parse(readFileSync(path,'utf8'));
  if(m.schema!=='deuterium-model-package') throw new Error('not a deuterium model package');
  if(!Array.isArray(m.featureDefs)||m.weights.length!==m.categories.length||m.weights[0].length!==m.featureDefs.length) throw new Error('invalid model shape');
  return {
    name:m.version, features:m.featureDefs, categories:m.categories,
    predict(x){ if(x.length!==this.features.length) throw new Error('feature length mismatch'); const l=m.weights.map((w,c)=>m.bias[c]+w.reduce((s,v,j)=>s+v*x[j],0)); const mx=Math.max(...l); const e=l.map(v=>Math.exp(v-mx)); const z=e.reduce((a,v)=>a+v,0); return e.map(v=>v/z); },
    package:m
  };
}
