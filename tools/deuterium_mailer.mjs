// Generate the tester page outside version control.
import { readFileSync, writeFileSync } from 'node:fs';
import { validInbox } from '../gui/submission.mjs';
const [, , to, output] = process.argv;
if (!validInbox(to)||!output) throw Error('Provide recipient and a new HTML file path.');
const read = path => readFileSync(new URL(path,import.meta.url),'utf8');
const chess=read('node_modules/chess.js/dist/esm/chess.js').split('//# sourceMappingURL')[0];
const js=read('../gui/submission.mjs')+'\n'+read('../gui/share-panel.mjs').replace(/^import .*$/m,'');
const html = read('../gui/share.html').replaceAll('INBOX_ADDRESS',to)
  .replace('/*MODULE*/',()=> '/* '+read('node_modules/chess.js/LICENSE')+' */\n'+chess+'\n'+js);
writeFileSync(output,html,{flag:'wx',mode:0o600});
