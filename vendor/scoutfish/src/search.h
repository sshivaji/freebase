/*
  Stockfish, a UCI chess playing engine derived from Glaurung 2.1
  Copyright (C) 2004-2008 Tord Romstad (Glaurung author)
  Copyright (C) 2008-2015 Marco Costalba, Joona Kiiski, Tord Romstad
  Copyright (C) 2015-2016 Marco Costalba, Joona Kiiski, Gary Linscott, Tord Romstad

  Stockfish is free software: you can redistribute it and/or modify
  it under the terms of the GNU General Public License as published by
  the Free Software Foundation, either version 3 of the License, or
  (at your option) any later version.

  Stockfish is distributed in the hope that it will be useful,
  but WITHOUT ANY WARRANTY; without even the implied warranty of
  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
  GNU General Public License for more details.

  You should have received a copy of the GNU General Public License
  along with this program.  If not, see <http://www.gnu.org/licenses/>.
*/

#ifndef SEARCH_H_INCLUDED
#define SEARCH_H_INCLUDED

#include <atomic>
#include <sstream>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <vector>

#include "misc.h"
#include "movepick.h"
#include "types.h"

class Position;

namespace Scout {

enum GameResult : uint8_t {
  WhiteWin = 1, BlackWin, Draw, Unknown, Invalid
};

enum ResultType {
  ResultNone, ResultMate, ResultStalemate
};

enum RuleType {
  RuleNone, RulePass, RuleResult, RuleResultType, RuleSubFen, RuleMaterial,
  RuleImbalance, RuleMove, RuleQuietMove, RuleCapturedPiece, RuleMovedPiece,
  RuleWhite, RuleBlack, RuleMatchedCondition, RuleMatchedQuery,
  // ChessFighter add-on: CQL-style piece designators with existential
  // semantics — "there is at least one piece of (color,type) on `mask`".
  // Multiple designators in a single condition are AND'd. Use multiple
  // top-level conditions for OR.
  RulePattern, RuleEmpty, RuleAttack
};

// CQL-style piece designator: "P[f-h]" → color=WHITE, piece=PAWN,
// mask = files f|g|h. piece==ALL_PIECES means "any piece type".
struct PieceDesignator {
  Color     color;
  PieceType piece;
  Bitboard  mask;
};

struct SubFen {
  Bitboard white, black;
  std::vector<std::pair<PieceType, Bitboard>> pieces;
};

struct ScoutMove {
  Piece pc;
  Square to;
  int disambiguation;
  PieceType promotion;
  bool castle;
  bool capture;
  Square origin;
};

struct Imbalance {
  Value nonPawnMaterial;
  int pawnCount;
};

struct Condition {
  Bitboard moveSquares;
  int streakId;
  ResultType resultType;
  uint64_t movedFlags, capturedFlags;
  std::vector<RuleType> rules;
  std::vector<SubFen> subfens;
  std::vector<GameResult> results;
  std::vector<ScoutMove> moves;
  std::vector<Key> matKeys;
  std::vector<Imbalance> imbalances;
  std::vector<PieceDesignator> designators;  // CQL pattern (AND'd within)
  Bitboard emptySquares = 0;
  std::vector<std::pair<PieceDesignator, PieceDesignator>> attacks;
};

struct MatchingGame {
  uint64_t gameOfs;
  std::vector<size_t> plies;
};

// ChessFighter add-on: per-next-move tally for opening-explorer style output.
// Keyed by the raw 16-bit Move bits, valid only in the target position.
struct AggregateStat {
  uint64_t games = 0;
  uint64_t whiteWins = 0;
  uint64_t draws = 0;
  uint64_t blackWins = 0;
};

enum EloRule : uint8_t {
  EloRuleNone = 0, EloRuleAvg, EloRuleBoth, EloRuleEither
};

struct Data {
  size_t maxPlies = 0;
  std::unordered_map<uint64_t, std::string> startingFens;
  Move* baseAddress;
  size_t dbMapping, dbSize;
  size_t skip, limit, movesCnt;
  std::vector<Condition> conditions;
  std::vector<MatchingGame> matches;

  // ChessFighter add-on: Elo filter (applied at game start, before walking
  // moves). minElo == 0 disables the filter entirely.
  int minElo = 0;
  EloRule eloRule = EloRuleAvg;

  // ChessFighter add-on: next-move-stats aggregation. When `aggregate` is
  // true, scout aggregates the move played AFTER each exact-position match
  // (compared by Zobrist key against targetKey), bucketed by Move bits, and
  // emits opening-explorer-style W/D/B counts instead of the per-game list.
  bool aggregate = false;
  std::string targetFen;        // input FEN, kept for SAN generation in output
  uint64_t targetKey = 0;       // Zobrist key incl. stm / castling / ep
  std::unordered_map<uint16_t, AggregateStat> aggBuckets;

  // ChessFighter add-on: emit raw PGN games for the matches (instead of the
  // JSON match list). `dbPath` is set by the caller to the .scout filename;
  // the sibling .pgn file is opened and offsets are dumped from it.
  bool emitPgn = false;
  std::string dbPath;

  // ChessFighter add-on: per-game header filters applied at game start.
  // Names are stored as packed 4-slot FNV-1a hashes; the same encoding is
  // used in the .scout file (see index_format.h). dateFrom/dateTo are
  // inclusive YYYYMMDD integers; defaults span everything. ecoAllowed and
  // tcAllowed are membership filters — empty vector means "no filter".
  bool requireWhitePlayer  = false;
  Move whitePlayerHash[4];
  bool requireBlackPlayer  = false;
  Move blackPlayerHash[4];
  bool requireEitherPlayer = false;
  Move eitherPlayerHash[4];
  int dateFrom = 0;
  int dateTo   = 99999999;
  std::vector<uint16_t> ecoAllowed;   // packed ECO slot values
  std::vector<uint8_t>  tcAllowed;    // TC enum values

  // ChessFighter add-on: byte-offset whitelist. When non-empty, only games
  // whose gameOfs is in this set are scanned (everything else short-
  // circuits at game start). Built by parse_query from "offsets-from-file"
  // (binary uint64 list) or inline "offsets" (JSON array). Designed to be
  // fed from the pgn_names sidecar to support fuzzy name search without
  // re-indexing scout.
  bool useOffsetFilter = false;
  std::unordered_set<uint64_t> allowedOffsets;
};

}

namespace Search {

/// Stack struct keeps track of the information we need to remember from nodes
/// shallower and deeper in the tree during the search. Each search thread has
/// its own array of Stack objects, indexed by the current ply.

struct Stack {
  Move* pv;
  int ply;
  Move currentMove;
  Move excludedMove;
  Move killers[2];
  Value staticEval;
  Value history;
  bool skipEarlyPruning;
  int moveCount;
  CounterMoveStats* counterMoves;
};


/// RootMove struct is used for moves at the root of the tree. For each root move
/// we store a score and a PV (really a refutation in the case of moves which
/// fail low). Score is normally set at -VALUE_INFINITE for all non-pv moves.

struct RootMove {

  explicit RootMove(Move m) : pv(1, m) {}

  bool operator<(const RootMove& m) const { return m.score < score; } // Descending sort
  bool operator==(const Move& m) const { return pv[0] == m; }
  bool extract_ponder_from_tt(Position& pos);

  Value score = -VALUE_INFINITE;
  Value previousScore = -VALUE_INFINITE;
  std::vector<Move> pv;
};

typedef std::vector<RootMove> RootMoves;


/// LimitsType struct stores information sent by GUI about available time to
/// search the current move, maximum depth/time, if we are in analysis mode or
/// if we have to ponder while it's our opponent's turn to move.

struct LimitsType {

  LimitsType() { // Init explicitly due to broken value-initialization of non POD in MSVC
    nodes = time[WHITE] = time[BLACK] = inc[WHITE] = inc[BLACK] =
    npmsec = movestogo = depth = movetime = mate = infinite = ponder = 0;
    scout = Scout::Data();
  }

  bool use_time_management() const {
    return !(mate | movetime | depth | nodes | infinite);
  }

  std::vector<Move> searchmoves;
  int time[COLOR_NB], inc[COLOR_NB], npmsec, movestogo, depth, movetime, mate, infinite, ponder;
  int64_t nodes;
  TimePoint startTime;
  Scout::Data scout;
};


/// SignalsType struct stores atomic flags updated during the search, typically
/// in an async fashion e.g. to stop the search by the GUI.

struct SignalsType {
  std::atomic_bool stop, stopOnPonderhit;
};

extern SignalsType Signals;
extern LimitsType Limits;

void init();
void clear();
template<bool Root = true> uint64_t perft(Position& pos, Depth depth);

} // namespace Search


class Thread;

namespace Scout {

void parse_query(Scout::Data&, std::istringstream&);
void search(Thread*);
void print_results(const Search::LimitsType&);

} // namespace Scout

#endif // #ifndef SEARCH_H_INCLUDED
