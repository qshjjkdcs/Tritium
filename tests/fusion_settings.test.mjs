// Set FUSION_QC_ENGINE to a rebuilt Tritium.exe to exercise the packaged core.
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';

test('Fusion child search ignores desktop tuning and leaves the settings file intact',
  { skip: !process.env.FUSION_QC_ENGINE || process.platform !== 'win32' }, t => {
    const dir = mkdtempSync(join(tmpdir(), 'fusion-settings-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const exe = join(dir, 'Tritium.exe');
    copyFileSync(process.env.FUSION_QC_ENGINE, exe);
    const path = join(dir, 'tritium-settings.txt');
    const settings = 'threads=3\nhash=32\nmultipv=2\nhumanlike=true\nelo=1000\nxenonmode=Boost\n';
    writeFileSync(path, settings);
    writeFileSync(join(dir, 'tritium-plugin-xenon.txt'), 'attached');
    writeFileSync(join(dir, 'deuterium-state.txt'), 'attached');
    for (const fusion of [false, true, false]) {
      const out = execFileSync(exe, [], { cwd: dir, input: 'uci\nisready\nquit\n', encoding: 'utf8',
        timeout: 20000, env: { ...process.env, TRITIUM_PLUGIN_STATE_DIR: dir, TRITIUM_FUSION_WORKER: fusion ? '1' : '0' } });
      assert.match(out, /readyok/);
      for (const [option, desktop, worker] of [
        ['Elo', 1000, 2800], ['Threads', 3, 1], ['MultiPV', 2, 1], ['Hash', 32, 64],
        ['HumanLike', true, false], ['Xenon Mode', 'Boost', 'Normal']
      ]) {
        const line = out.split(/\r?\n/).find(s => s.startsWith('option name ' + option + ' type '));
        assert.equal(line?.split(' default ')[1]?.split(' ')[0], String(fusion ? worker : desktop), option);
      }
    }
    assert.equal(readFileSync(path, 'utf8'), settings);
  });
