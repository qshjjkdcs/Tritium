// Windows pilot only. Generate fresh build trees without editing production sources.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const dest = process.argv[2];
mkdirSync(dest);
function patch(path, before, after) {
  const s = readFileSync(path,'utf8');
  if (s.split(before).length !== 2) throw new Error('expected one match in '+path);
  writeFileSync(path,s.replace(before,after));
}
for (const arm of ['old','new']) {
  const cwd=join(dest,arm);
  mkdirSync(cwd);
  for (const item of ['src','Makefile','net87perm.bin'])
    cpSync(item,join(cwd,item),{recursive:true,filter:p=>!/\.(o|d|exe)$/.test(p)});
  if (arm==='new') patch(join(cwd,'src/timeman.cpp'),'std::min(0.025,','std::min(0.032,');
  const search=join(cwd,'src/search.cpp');
  patch(search,'namespace Search {','unsigned long long pilotPeak();\nnamespace Search {');
  patch(search,'    std::cout << "bestmove "', '    std::cout << "info string pilot " << Threads::totalNodes() << " " << pilotPeak() << "\\n";\n    std::cout << "bestmove "');
  writeFileSync(join(cwd,'src/pilot_peak.cpp'),[
    '#include <windows.h>', '#include <psapi.h>',
    'unsigned long long pilotPeak() {',
    '  PROCESS_MEMORY_COUNTERS stats{};',
    '  return GetProcessMemoryInfo(GetCurrentProcess(), &stats, sizeof(stats)) ? stats.PeakWorkingSetSize : 0;',
    '}',''].join('\n'));
  execFileSync('mingw32-make',['-j4','nopgo','build=avx2','OPTIMIZE=-O2',
    'EXTRA_FLAGS=-Wl,--no-insert-timestamp'],{cwd,stdio:'inherit'});
}
