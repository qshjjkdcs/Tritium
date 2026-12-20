"""Independent reference check. Run with chess==1.11.2 and Node 22+."""
from pathlib import Path
import json
import subprocess
import chess

bank = json.loads(subprocess.check_output(
    ['node', 'build.mjs', '--bank'], cwd=Path(__file__).parent))
seen = set()
for label, items in [('practice', bank['practice'])] + [
        (f'form-{i}', f) for i, f in enumerate(bank['forms'])]:
    legal = accepted = replies = 0
    chance = 0
    if len(items) != (12 if label == 'practice' else 20):
        raise ValueError('Wrong form size')
    if sum(p['topic'] == 'finish' for p in items) != len(items)//2:
        raise ValueError('Unbalanced tasks')
    for p in items:
        board = chess.Board(p['fen'])
        if not board.is_valid() or board.is_game_over():
            raise ValueError(p)
        # Also exclude mirrored and colour-swapped copies across banks.
        variants = {b.board_fen() for b in (board, board.mirror(),
            board.transform(chess.flip_horizontal), board.mirror().transform(chess.flip_horizontal))}
        if variants & seen:
            raise ValueError('Duplicated position')
        seen.update(variants)
        moves = list(board.legal_moves)
        correct = []
        for move in moves:
            board.push(move)
            if p['topic'] == 'finish':
                ok = board.is_checkmate()
            else:
                ok = True
                for reply in list(board.legal_moves):
                    board.push(reply)
                    replies += 1
                    ok &= not board.is_checkmate()
                    board.pop()
            if ok:
                correct.append(move.uci())
            board.pop()
        if sorted(p['legal']) != sorted(m.uci() for m in moves) or sorted(p['correct']) != sorted(correct):
            raise ValueError('Disagreement at ' + p['fen'])
        chance += len(correct)/len(moves)
        legal += len(moves)
        accepted += len(correct)
    print(label, len(items), legal, accepted, replies, 'uniform move expectation', round(chance/len(items), 4))
