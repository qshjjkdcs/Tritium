"""Independent UCI host check using python-chess (third-party implementation).

Usage: python tools/python_chess_check.py [path-to-Tritium.exe]
Requires: pip install chess
"""
import sys
import chess
import chess.engine

exe = sys.argv[1] if len(sys.argv) > 1 else r"C:\Users\ihfie\Documents\Tritium\Tritium.exe"
engine = chess.engine.SimpleEngine.popen_uci(exe)
try:
    print("id:", engine.id)
    print("options:", len(engine.options))
    engine.configure({"Threads": 1, "Hash": 32})
    board = chess.Board()
    info = engine.analyse(board, chess.engine.Limit(time=0.5))
    move = info["pv"][0]
    assert move in board.legal_moves, move
    print("analysis best:", move.uci(), "score:", info["score"].pov(chess.WHITE))
    # 6 plies of engine self-play through the third-party host
    for _ in range(6):
        info = engine.analyse(board, chess.engine.Limit(time=0.1))
        assert info["pv"][0] in board.legal_moves
        board.push(info["pv"][0])
    print("self-play legal; plies:", len(board.move_stack))
    # MultiPV through the analysis API
    infos = engine.analyse(board, chess.engine.Limit(depth=5), multipv=3)
    assert len(infos) == 3, len(infos)
    print("multipv:", len(infos))
    # Elo option is exposed to the host
    print("Elo:", engine.options["Elo"].min, engine.options["Elo"].default, engine.options["Elo"].max)
finally:
    engine.quit()
print("python-chess UCI check: OK")
