import { webPositions } from './web-positions.mjs';
// Original training positions. Keep identifiers stable across updates.
export const corePositions = [
  ['corridor','finish','6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
    'The pawns on f7, g7 and h7 keep the king on its back rank.'],
  ['window','defend','6k1/5ppp/8/8/3r4/8/5PPP/6K1 w - - 0 1',
    'The rook threatens the first rank. Make an escape square for your king.'],
  ['support','finish','8/8/8/8/8/5k2/3q4/7K b - - 0 1',
    'Find a square next to the king where the queen has protection.'],
  ['corner','defend','1r5k/8/5K2/8/8/6Q1/8/8 b - - 0 1',
    'The white king controls g7. Check the flight squares before moving.'],
  ['diagonal','finish','rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2',
    'The f-pawn has left a diagonal to the king open.'],
  ['battery','defend','r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 4 3',
    'The white queen and bishop both attack f7.'],
  ['knight','finish','6rk/6pp/8/4N3/8/8/8/K7 w - - 0 1',
    'A knight can check a king surrounded by its own pieces.'],
  ['file','defend','1k6/ppp5/8/8/8/8/6R1/6K1 b - - 0 1',
    'The rook can reach the eighth rank in one move.'],
  ['promotion','finish','7k/1P3ppp/8/8/8/8/8/K7 w - - 0 1',
    'Consider every piece the pawn could become.'],
  ['trap','defend','6k1/8/8/8/8/8/4qPPP/6K1 w - - 0 1',
    'Find a flight square or interrupt the threat along the first rank.'],
  ['double','finish','r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 5 4',
    'Look for a check defended by the bishop.'],
  ['smother','defend','6rk/6pp/8/4N3/p7/8/8/K7 b - - 0 1',
    'Which piece could stop the knight or free a square next to the king?']
].map(([id,topic,fen,hint]) => ({id,topic,fen,hint}));
export const positions = [...corePositions, ...webPositions];
