// Offline only. The fitted function maps top probability to observed top-hit rate.
export function fitIsotonic(games) {
  const rows = games.flat().filter(r => r.covered).sort((a,b) => a.p[0]-b.p[0]);
  if (!rows.length) throw new Error('no covered development forecasts');
  const blocks = [];
  for (let i=0; i<rows.length;) {
    const x = rows[i].p[0];
    let n=0, hits=0;
    do {
      hits += Number(rows[i].truth === 0);
      n++;
    } while (++i < rows.length && rows[i].p[0] === x);
    while (blocks.length && blocks.at(-1).rate > hits/n) {
      const left = blocks.pop();
      hits += left.hits;
      n += left.n;
    }
    blocks.push({upper:x, hits, n, rate:hits/n});
  }
  return blocks;
}

// Right-closed steps, clamped at the endpoints. A legal top probability
// lies between 1/N and 1/K for K equally likely leaders. Mix toward uniform
// to soften or equal mass on the K leaders to sharpen. Retain positive tails.
export function calibrate(p, blocks, weight) {
  if (!Number.isFinite(weight) || weight < 0 || weight > 1) throw new Error('invalid weight');
  const top = p[0], k = p.findIndex(x=>x < top);
  if (k < 0 || !weight) return p;
  const target = (blocks.find(b=>top <= b.upper) ?? blocks.at(-1)).rate;
  if (target === top) return p;
  const soften = target < top;
  const limit = soften ? 1/p.length : 1/k;
  const fraction = weight * Math.min(1-1e-8, Math.max(0,(target-top)/(limit-top)));
  const q = p.map((x,i)=>(1-fraction)*x + fraction*(soften || i<k ? limit : 0));
  if (Math.abs(q.reduce((a,b)=>a+b,0)-1)>1e-9 ||
      q.some((x,i)=>!(x>0 && x<=1) || (i && x>q[i-1]))) throw new Error('invalid projection');
  return q;
}

export function selectWeight(blocks, calibration) {
  const rows = calibration.flat().filter(r=>r.covered);
  if (!rows.length) throw new Error('no covered calibration forecasts');
  const grid = [0,0.25,0.5,0.75,1].map(weight=>({
    weight, loss:rows.reduce((v,r)=>v-Math.log(calibrate(r.p,blocks,weight)[r.truth]),0)/rows.length
  }));
  return {weight:grid.reduce((a,b)=>b.loss<a.loss ? b : a).weight, grid};
}

const names = ['calibrated','baseline','uniform'];
// One additive vector per game. Recompute absolute bin errors AFTER pooling.
function contributions(game, blocks, weight) {
  const v = new Float64Array(37);
  for (const r of game) {
    v[36]++;
    const p = r.p, u = 1/p.length;
    const q = r.covered ? calibrate(p,blocks,weight) : p;
    for (let i=0;i<3;++i) {
      const dist = i===0 ? q : p;
      const hit = i===2 ? r.uniformHit : Number(r.truth===0);
      const conf = i===2 ? u : dist[0];
      const offset = i*12;
      v[offset] -= Math.log(i===2 ? u : dist[r.truth]);
      v[offset+1] += hit;
      v[offset+2+Math.min(9,Math.floor(10*conf))] += hit-conf;
    }
  }
  return v;
}

function pool(vectors, random) {
  const total = new Float64Array(37);
  for (let i=0;i<vectors.length;i++) {
    const row = vectors[random ? Math.floor(random()*vectors.length) : i];
    for (let j=0;j<total.length;j++) total[j]+=row[j];
  }
  const n = total[36];
  const metrics = {decisions:n};
  for (const [i,name] of names.entries()) {
    const j=i*12;
    const gap=total.subarray(j+2,j+12).reduce((a,b)=>a+Math.abs(b),0);
    metrics[name]={loss:total[j]/n, top1:total[j+1]/n, ece:gap/n};
  }
  return metrics;
}

export function report(games, blocks, weight, coveredOnly) {
  const vectors = games.map(g=>contributions(coveredOnly ? g.filter(r=>r.covered) : g,blocks,weight))
    .filter(v=>v[36]);
  if (vectors.length < 2) throw new Error('insufficient final games');
  const point=pool(vectors);
  let state=1927;
  const random=()=> (state=(Math.imul(1664525,state)+1013904223)>>>0)/2**32;
  const draws=Array.from({length:2000},()=>pool(vectors,random));
  const differences={};
  for (const control of ['baseline','uniform']) {
    differences[control]={};
    for (const metric of ['loss','ece']) {
      const delta=x=>x.calibrated[metric]-x[control][metric];
      const d=draws.map(delta).sort((a,b)=>a-b);
      differences[control][metric]={delta:delta(point),ci95:[d[49],d[1949]]};
    }
  }
  return {games:vectors.length,...point,differences};
}
