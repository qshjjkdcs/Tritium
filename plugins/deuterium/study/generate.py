"""Build the locked synthetic tactical forms with python-chess 1.11.2."""
import chess
import random
import json
from pathlib import Path

rng = random.Random(79527)

def has_mate(board, move):
    board.push(move)
    result = board.is_checkmate()
    board.pop()
    return result

def mates(board):
    return [m for m in board.legal_moves if board.gives_check(m) and has_mate(board,m)]

def generate(topic, material, white):
    for _ in range(50000):
        b = chess.Board(None)
        for square, piece in zip(rng.sample(range(64),len(material)),material):
            b.set_piece_at(square,chess.Piece.from_symbol(piece))
        if not b.is_valid() or b.is_check():
            continue
        n = b.legal_moves.count()
        if topic == 'finish':
            if not 14 <= n <= 38 or len(mates(b)) != 1:
                continue
        else:
            if not 6 <= n <= 20:
                continue
            b.turn = False
            threat = mates(b)
            b.turn = True
            if not threat or mates(b):
                continue
            correct = 0
            for move in list(b.legal_moves):
                b.push(move)
                if b.is_game_over():
                    correct += 2
                elif not mates(b):
                    correct += 1
                b.pop()
                if correct > 1:
                    break
            if correct != 1:
                continue
        return (b if white else b.mirror()).fen()
    raise ValueError(material)

forms = []
for _ in range(3):
    form = []
    for j, (attack, defence) in enumerate([
        ('KQkr','KkrqP'), ('KRRkb','KNkqr'), ('KQBkr','KBkqr'), ('KQRkn','KkqrP'),
        ('KQkp','KNkqq'), ('KQNkq','KBkqq'), ('KRBkp','KPkqq'), ('KQRkb','KNkqr'),
        ('KQkrp','KbkqP'), ('KQkbn','KBkqr')]):
        form.append(dict(topic='finish',fen=generate('finish',attack,j%2==0)))
        form.append(dict(topic='defend',fen=generate('defend',defence,j%2==1)))
    rng.shuffle(form)
    forms.append(form)
Path(__file__).with_name('forms.json').write_text(json.dumps(forms,indent=2)+'\n')
