import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
const engine = spawn('./Tritium.exe', [], { stdio: ['pipe','pipe','inherit'] });
const rl = createInterface({ input: engine.stdout })[Symbol.asyncIterator]();
const send = s => engine.stdin.write(s+'\n');
async function until(re, ms=8000){ const start=Date.now(); for(;;){ const r=await Promise.race([rl.next(), new Promise(res=>setTimeout(()=>res({timeout:true}),Math.max(1,ms-(Date.now()-start))))]); if(r.timeout) throw new Error('timeout waiting '+re); if(r.done) throw new Error('EOF'); if(re.test(r.value)) return r.value; if(Date.now()-start>ms) throw new Error('timeout '+re); } }
try {
  send('uci'); await until(/^uciok/); send('isready'); await until(/^readyok/);
  send('setoption name Threads value 4'); send('isready'); await until(/^readyok/);
  send('position startpos'); send('go wtime 1000 btime 1000'); await until(/^bestmove /,6000); console.log('PASS threads4 clock move');
  send('go infinite'); await until(/^info .*depth [1-9]/,6000); send('stop'); await until(/^bestmove /,3000); console.log('PASS infinite/stop');
  send('isready'); await until(/^readyok/,3000); console.log('PASS isready after stop');
  send('setoption name Threads value 1'); send('ucinewgame'); send('isready'); await until(/^readyok/);
  send('position startpos moves e2e4 e7e5'); send('go depth 6'); await until(/^bestmove /,12000); console.log('PASS ucinewgame + threads1 move');
  send('go ponder wtime 500 btime 500'); await new Promise(r=>setTimeout(r,200)); send('ponderhit'); await until(/^bestmove /,5000); console.log('PASS ponderhit');
  send('go infinite'); await until(/^info .*depth [1-9]/,5000); send('stop'); await until(/^bestmove /,3000); console.log('PASS second infinite');
  send('quit'); engine.stdin.end(); await new Promise(r=>engine.on('close',r)); console.log('UCI LIFECYCLE STRESS: PASS');
} catch(e){ console.error('UCI LIFECYCLE STRESS: FAIL', e.message); engine.kill(); process.exit(1); }
