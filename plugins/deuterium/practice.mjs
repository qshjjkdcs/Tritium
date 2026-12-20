import { Chess } from 'chess.js';
import { readFileSync } from 'node:fs';

export function practice(report) {
  const lessons = report.lessons.map(lesson => {
    const board = new Chess(lesson.fen);
    const moves = board.moves({ verbose:true }).map(m => {
      let feedback;
      if (lesson.kind === 'allows-mate') {
        const reply = new Chess(m.after).moves().find(s => s.endsWith('#'));
        feedback = reply ? 'Your opponent can play ' + reply : 'This avoids immediate mate. Longer-term safety is still open.';
      } else if (lesson.kind === 'missed-mate') {
        feedback = m.san.endsWith('#') ? 'Checkmate. Well spotted.' : 'Look for a check that ends the game.';
      } else {
        feedback = m.san === lesson.line[0] ? 'This matches the engine choice.' :
          'Compare your idea with the suggested line. Other choices may also work.';
      }
      return { from:m.from, to:m.to, san:m.san, feedback };
    });
    return { ...lesson, moves };
  });
  const data = JSON.stringify({ ...report, records: undefined, lessons }).replaceAll('<', '\\u003c');
  return readFileSync(new URL('./practice.html', import.meta.url), 'utf8').replace('/*DATA*/', () => data);
}
