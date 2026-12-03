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

#include <algorithm>
#include <cctype>    // tolower(), isdigit()
#include <cstdint>
#include <cstdio>
#include <exception>
#include <fstream>
#include <iostream>
#include <map>
#include <sstream>
#include <string>

#include "index_format.h"
#include "json.hpp"
#include "misc.h"
#include "movegen.h"
#include "position.h"
#include "search.h"
#include "thread.h"
#include "uci.h"

using json = nlohmann::json;

namespace Scout {

const std::string PieceToChar(" PNBRQK  pnbrqk");


/// Helper function to verify if the move's 'from' square satisfies
/// the disambiguation rule, if any.
bool from_sq_ok(int d, Square from) {

  if (!d)
      return true;

  return d == (d > 8 ? 9 + int(rank_of(from)) : 1 + int(file_of(from)));
}


/// Freebase: bounded single-worker traversal of Scout's decoded conditions.
/// Keep independent sequence prefixes, so a failed streak does not lose an
/// earlier successful condition and overlapping streaks can start at any ply.
void search(Thread* th) {
  Data& d = th->scout;
  std::vector<StateInfo> states(d.maxPlies + 2);
  Move* data = d.baseAddress;
  const Move* end = data + d.dbSize;
  while (data < end) {
    uint64_t offset;
    read_be(offset, reinterpret_cast<uint8_t*>(data));
    GameResult result = GameResult(data[4]);
    data += 19;
    Move* first = data;
    while (*data != MOVE_NONE) ++data;
    const size_t plies = size_t(data - first);
    ++data;
    if (d.useOffsetFilter && !d.allowedOffsets.count(offset)) continue;
    d.movesCnt += plies;
    StateInfo* st = states.data();
    Position pos = th->rootPos;
    auto start = d.startingFens.find(offset);
    if (start != d.startingFens.end()) pos.set(start->second, false, st++, th);
    std::vector<std::vector<size_t>> prefixes(d.conditions.size());
    Move move = MOVE_NONE;
    Piece moved = NO_PIECE;
    bool matched = false;
    auto pieces = [&](const PieceDesignator& mask) {
      return (mask.piece == ALL_PIECES ? pos.pieces(mask.color) : pos.pieces(mask.color, mask.piece)) & mask.mask;
    };
    for (size_t ply = 0; ply <= plies && !matched; ply++) {
      auto matches = [&](const Condition& cond) {
        for (RuleType rule : cond.rules) {
          switch (rule) {
          case RulePass: case RuleMatchedQuery: case RuleMatchedCondition: break;
          case RuleResult:
            if (std::find(cond.results.begin(), cond.results.end(), result) == cond.results.end()) return false;
            break;
          case RuleResultType:
            if (ply != plies || MoveList<LEGAL>(pos).size() || !!pos.checkers() != (cond.resultType == ResultMate)) return false;
            break;
          case RuleSubFen: {
            bool found = false;
            for (const SubFen& f : cond.subfens) {
              if ((pos.pieces(WHITE) & f.white) != f.white || (pos.pieces(BLACK) & f.black) != f.black) continue;
              bool ok = true;
              for (const auto& p : f.pieces) if ((pos.pieces(p.first) & p.second) != p.second) { ok = false; break; }
              if (ok) { found = true; break; }
            }
            if (!found) return false;
            break;
          }
          case RuleMaterial:
            if (std::find(cond.matKeys.begin(), cond.matKeys.end(), pos.material_key()) == cond.matKeys.end()) return false;
            break;
          case RuleImbalance: {
            bool found = false;
            for (const auto& imb : cond.imbalances)
              if (imb.nonPawnMaterial == pos.non_pawn_material(WHITE) - pos.non_pawn_material(BLACK)
                  && imb.pawnCount == pos.count<PAWN>(WHITE) - pos.count<PAWN>(BLACK)) { found = true; break; }
            if (!found) return false;
            break;
          }
          case RulePattern:
            for (const auto& mask : cond.designators) if (!pieces(mask)) return false;
            break;
          case RuleEmpty:
            if (pos.pieces() & cond.emptySquares) return false;
            break;
          case RuleAttack:
            for (const auto& pair : cond.attacks) {
              Bitboard from = pieces(pair.first), targets = pieces(pair.second);
              bool hit = false;
              while (from && !hit) {
                Square square = pop_lsb(&from);
                hit = (pos.attacks_from(pos.piece_on(square), square) & targets) != 0;
              }
              if (!hit) return false;
            }
            break;
          case RuleMove: {
            if (move == MOVE_NONE || move == MOVE_NULL || !(cond.moveSquares & to_sq(move))) return false;
            bool found = false;
            for (const auto& m : cond.moves) {
              if (moved != m.pc || to_sq(move) != m.to || m.castle != (type_of(move) == CASTLING)
                  || !from_sq_ok(m.disambiguation, from_sq(move))
                  || (m.origin != SQ_NONE && m.origin != from_sq(move))
                  || ((type_of(move) == PROMOTION ? promotion_type(move) : NO_PIECE_TYPE) != m.promotion)
                  || (!m.castle && m.capture != (pos.captured_piece() != NO_PIECE))) continue;
              found = true; break;
            }
            if (!found) return false;
            break;
          }
          case RuleQuietMove:
            if (move == MOVE_NONE || move == MOVE_NULL || pos.captured_piece() != NO_PIECE) return false;
            break;
          case RuleCapturedPiece:
            if (move == MOVE_NONE || move == MOVE_NULL || pos.captured_piece() == NO_PIECE || !(cond.capturedFlags & (1 << int(type_of(pos.captured_piece()))))) return false;
            break;
          case RuleMovedPiece:
            if (move == MOVE_NONE || move == MOVE_NULL || !(cond.movedFlags & (1 << int(type_of(moved))))) return false;
            break;
          case RuleWhite: if (pos.side_to_move() != WHITE) return false; break;
          case RuleBlack: if (pos.side_to_move() != BLACK) return false; break;
          default: return false;
          }
        }
        return true;
      };
      // Descending order: one position cannot satisfy two successive steps.
      for (size_t n = d.conditions.size(); n > 0; n--) {
        size_t i = n - 1;
        const auto& c = d.conditions[i];
        if (i && (prefixes[i].empty() || (c.streakId && c.streakId == d.conditions[i - 1].streakId && prefixes[i].back() + 1 != ply))) continue;
        if (!matches(c)) continue;
        auto path = prefixes[i]; path.push_back(ply);
        if (i + 1 == d.conditions.size()) { d.matches.push_back({offset, path}); matched = true; break; }
        prefixes[i + 1] = std::move(path);
      }
      if (ply == plies || matched) break;
      move = first[ply];
      if (move == MOVE_NULL) { moved = NO_PIECE; pos.do_null_move(*st++); }
      else { moved = pos.moved_piece(move); pos.do_move(move, *st++, pos.gives_check(move)); }
    }
  }
}

ScoutMove parse_move(const std::string& san, Color c) {

  ScoutMove m = ScoutMove();
  m.origin = SQ_NONE;
  m.capture = san.find('x') != std::string::npos;
  if (m.capture && san[0] >= 'a' && san[0] <= 'h') m.disambiguation = 1 + san[0] - 'a';

  if (san.empty())
      return m;

  std::string clean = san;
  while (!clean.empty() && (clean.back() == '+' || clean.back() == '#')) clean.pop_back();
  if (san[0] == 'O')
  {
      m.pc = make_piece(c, KING);
      m.to = relative_square(c, clean == "O-O" ? SQ_H1 : SQ_A1); // King captures rook
      m.castle = true;
      return m;
  }

  if (san.find("=") != std::string::npos)
  {
      size_t idx = san.find("=");
      Piece promotion = Piece(PieceToChar.find(san[idx + 1]));
      m.pc = make_piece(c, PAWN);
      m.to = make_square(File(san[idx - 2] - 'a'), Rank(san[idx - 1] - '1'));
      m.promotion = type_of(promotion);
      return m;
  }

  if (san[0] >= 'a' && san[0] <= 'h')
      m.pc = make_piece(c, PAWN);

  else if (PieceToChar.find(san[0]) != std::string::npos)
  {
      Piece pp = Piece(PieceToChar.find(san[0]));
      m.pc = make_piece(c, type_of(pp));
  }
  else
      return m;

  size_t toIdx = san.size() - 2;
  if (san.back() == '+' || san.back() == '#')
      toIdx--;

  m.to = make_square(File(san[toIdx] - 'a'), Rank(san[toIdx + 1] - '1'));

  if (type_of(m.pc) != PAWN && toIdx > 1) // Disambiguation
  {
      std::string origin = san.substr(1, toIdx - 1);
      origin.erase(std::remove(origin.begin(), origin.end(), 'x'), origin.end());
      if (origin.size() == 2)
          m.origin = make_square(File(origin[0] - 'a'), Rank(origin[1] - '1'));
      else if (origin.size() == 1) {
          char d = origin[0];
          m.disambiguation = ::isdigit(d) ? 9 + (d - '1') : 1 + (d - 'a');
      }
  }

  return m;
}


// ChessFighter add-on — CQL-style piece designator parser.
//
// Accepted forms (piece char uppercase=white, lowercase=black; A/a = "any
// piece of that color"):
//
//   Pf3            white pawn on f3
//   pf6            black pawn on f6
//   P?5            white pawn on rank 5, any file
//   Pf?            white pawn on file f, any rank
//   P[f-h]         white pawn on files f/g/h (any rank)
//   P[f-h1-3]      white pawn on the 3×3 block from f1 to h3
//   P[a1,c4]       white pawn on a1 or c4 (disjoint set)
//   A??            any white piece anywhere
//
// Returns false on malformed input; caller skips the designator.
static bool parse_designator(const std::string& s, PieceDesignator& out) {

  if (s.empty()) return false;
  char pc = s[0];
  if (pc >= 'A' && pc <= 'Z')      out.color = WHITE;
  else if (pc >= 'a' && pc <= 'z') out.color = BLACK;
  else                             return false;

  switch (::toupper(pc)) {
    case 'K': out.piece = KING;       break;
    case 'Q': out.piece = QUEEN;      break;
    case 'R': out.piece = ROOK;       break;
    case 'B': out.piece = BISHOP;     break;
    case 'N': out.piece = KNIGHT;     break;
    case 'P': out.piece = PAWN;       break;
    case 'A': out.piece = ALL_PIECES; break;  // "any piece of this colour"
    default:  return false;
  }

  auto file_bb = [](char c) -> Bitboard {
    if (c == '?')              return ~Bitboard(0);
    if (c >= 'a' && c <= 'h')  return FileBB[c - 'a'];
    return 0;
  };
  auto rank_bb = [](char c) -> Bitboard {
    if (c == '?')              return ~Bitboard(0);
    if (c >= '1' && c <= '8')  return RankBB[c - '1'];
    return 0;
  };
  auto file_range_bb = [](char c1, char c2) -> Bitboard {
    if (c1 < 'a' || c1 > 'h' || c2 < 'a' || c2 > 'h' || c2 < c1) return 0;
    Bitboard m = 0;
    for (char c = c1; c <= c2; ++c) m |= FileBB[c - 'a'];
    return m;
  };
  auto rank_range_bb = [](char c1, char c2) -> Bitboard {
    if (c1 < '1' || c1 > '8' || c2 < '1' || c2 > '8' || c2 < c1) return 0;
    Bitboard m = 0;
    for (char c = c1; c <= c2; ++c) m |= RankBB[c - '1'];
    return m;
  };

  out.mask = 0;
  if (s.size() == 1) return false;

  if (s[1] != '[')
  {
      // Simple form: piece char + file char + rank char (exactly 3 chars total)
      if (s.size() != 3) return false;
      Bitboard f = file_bb(s[1]);
      Bitboard r = rank_bb(s[2]);
      if (!f || !r) return false;
      out.mask = f & r;
      return out.mask != 0;
  }

  // Bracketed compound: P[ <segment> ( ',' <segment> )* ]
  if (s.back() != ']') return false;
  std::string inner = s.substr(2, s.size() - 3);
  if (inner.empty())   return false;

  size_t start = 0;
  while (start < inner.size())
  {
      size_t end = inner.find(',', start);
      if (end == std::string::npos) end = inner.size();
      std::string seg = inner.substr(start, end - start);
      start = end + 1;
      if (seg.empty()) return false;

      // file_part: 1 char (file or '?') or 3 chars 'X-Y'
      size_t i = 0;
      Bitboard fm;
      if (i + 2 < seg.size() && seg[i + 1] == '-')
      {
          fm = file_range_bb(seg[i], seg[i + 2]);
          i += 3;
      }
      else
      {
          fm = file_bb(seg[i]);
          i += 1;
      }
      if (!fm) return false;

      // rank_part: optional. If absent, implicit "all ranks".
      Bitboard rm;
      if (i >= seg.size())
      {
          rm = ~Bitboard(0);
      }
      else if (i + 2 < seg.size() && seg[i + 1] == '-')
      {
          rm = rank_range_bb(seg[i], seg[i + 2]);
          i += 3;
      }
      else
      {
          rm = rank_bb(seg[i]);
          i += 1;
      }
      if (!rm) return false;
      if (i != seg.size()) return false;   // junk after segment

      out.mask |= (fm & rm);
  }

  return out.mask != 0;
}


void parse_condition(Scout::Data& data, const json& item, int streakId = 0) {

  Condition cond = Condition();
  cond.streakId = streakId;

  if (item.count("empty")) {
      for (const std::string& square : item["empty"]) {
          PieceDesignator d;
          if (!parse_designator("A" + square, d)) throw std::runtime_error("Invalid empty-square mask");
          cond.emptySquares |= d.mask;
      }
      cond.rules.push_back(RuleEmpty);
  }
  if (item.count("attack")) {
      for (const auto& pair : item["attack"]) {
          PieceDesignator a, b;
          if (!parse_designator(pair[0], a) || !parse_designator(pair[1], b)) throw std::runtime_error("Invalid attack pattern");
          cond.attacks.push_back({a, b});
      }
      cond.rules.push_back(RuleAttack);
  }

  if (item.count("result"))
  {
      for (const auto& res : item["result"])
      {
          GameResult result =  res == "1-0" ? WhiteWin
                             : res == "0-1" ? BlackWin
                             : res == "1/2-1/2" ? Draw
                             : res == "*" ? Unknown : Invalid;

          if (result != Invalid)
              cond.results.push_back(result);
      }
      if (cond.results.size())
          cond.rules.push_back(RuleResult);
  }

  if (item.count("result-type"))
  {
      ResultType result =  item["result-type"] == "mate"      ? ResultMate
                         : item["result-type"] == "stalemate" ? ResultStalemate
                                                              : ResultNone;
      if (result != ResultNone)
      {
          cond.resultType = result;
          cond.rules.push_back(RuleResultType);
      }
  }

  if (item.count("sub-fen"))
  {
      for (const auto& fen : item["sub-fen"])
      {
          StateInfo st;
          Position pos;
          pos.set(fen, false, &st, nullptr, true);

          // Setup the pattern to be searched
          SubFen f;
          f.white = pos.pieces(WHITE);
          f.black = pos.pieces(BLACK);
          for (PieceType pt = PAWN; pt <= KING; ++pt)
              if (pos.pieces(pt))
                  f.pieces.push_back(std::make_pair(pt, pos.pieces(pt)));
          cond.subfens.push_back(f);
      }
      if (cond.subfens.size())
          cond.rules.push_back(RuleSubFen);
  }

  if (item.count("material"))
  {
      StateInfo st;
      for (const auto& mat : item["material"])
          cond.matKeys.push_back(Position().set(mat, WHITE, &st).material_key());
      if (cond.matKeys.size())
          cond.rules.push_back(RuleMaterial);
  }

  if (item.count("imbalance"))
  {
      for (std::string code : item["imbalance"])
      {
          StateInfo st;
          Imbalance imb;
          auto v = code.find('v');
          if (v == std::string::npos)
              continue;
          code.replace(v, 1, "K").insert(0, "K");
          const Position& pos = Position().set(code, WHITE, &st);
          imb.nonPawnMaterial = pos.non_pawn_material(WHITE) - pos.non_pawn_material(BLACK);
          imb.pawnCount = pos.count<PAWN>(WHITE) - pos.count<PAWN>(BLACK);
          cond.imbalances.push_back(imb);
      }
      if (cond.imbalances.size())
          cond.rules.push_back(RuleImbalance);
  }

  // ChessFighter add-on: CQL-style piece designator pattern. List of strings,
  // each AND'd. For OR, use multiple top-level conditions or sequence/streak.
  // Example: {"pattern": ["Pf?", "Pg?", "Ph?", "pf6", "pf7"]}
  if (item.count("pattern"))
  {
      for (const std::string& s : item["pattern"])
      {
          PieceDesignator d;
          if (!parse_designator(s, d)) throw std::runtime_error("Invalid piece pattern: " + s);
          cond.designators.push_back(d);
      }
      if (cond.designators.size())
          cond.rules.push_back(RulePattern);
  }

  if (item.count("white-move"))
      for (const auto& move : item["white-move"])
      {
          const ScoutMove& m = parse_move(move, WHITE);
          if (m.pc != NO_PIECE)
          {
              cond.moves.push_back(m);
              cond.moveSquares |= m.to;
          }
      }

  if (item.count("black-move"))
      for (const auto& move : item["black-move"])
      {
          const ScoutMove& m = parse_move(move, BLACK);
          if (m.pc != NO_PIECE)
          {
              cond.moves.push_back(m);
              cond.moveSquares |= m.to;
          }
      }

  if (cond.moves.size())
      cond.rules.push_back(RuleMove);

  if (item.count("captured"))
  {
      const std::string str = item["captured"];
      for (char ch : str)
          if (PieceToChar.find(ch) != std::string::npos)
          {
              Piece pc = Piece(PieceToChar.find(ch));
              cond.capturedFlags |= 1 << int(type_of(pc));
          }
      cond.rules.push_back(cond.capturedFlags ? RuleCapturedPiece : RuleQuietMove);
  }

  if (item.count("moved"))
  {
      const std::string str = item["moved"];
      for (char ch : str)
          if (PieceToChar.find(ch) != std::string::npos)
          {
              Piece pc = Piece(PieceToChar.find(ch));
              cond.movedFlags |= 1 << int(type_of(pc));
          }
      if (cond.movedFlags)
          cond.rules.push_back(RuleMovedPiece);
  }

  if (item.count("stm"))
  {
      std::string stm = item["stm"];
      std::transform(stm.begin(), stm.end(), stm.begin(), ::tolower);

      if (stm == "white" || stm == "black")
          cond.rules.push_back(stm == "white" ? RuleWhite : RuleBlack);
  }

  if (item.count("pass"))
      cond.rules.push_back(RulePass);

  if (cond.rules.size())
  {
      cond.rules.push_back(RuleMatchedCondition);
      data.conditions.push_back(cond);
  }
}


void parse_streak(Scout::Data& data, const json& streak) {

  static int streakId;

  ++streakId;
  for (const json& item : streak)
      parse_condition(data, item, streakId);
}


void parse_sequence(Scout::Data& data, const json& sequence) {

  for (const json& item : sequence)
      if (item.count("streak"))
          parse_streak(data, item["streak"]);
      else
          parse_condition(data, item);
}


/// parse_query() read a JSON input, extract the requested rules and fill the
/// Scout::Data struct to be used during the search.

void parse_query(Scout::Data& data, std::istringstream& is) {

  /* Some JSON queries:

      { "sub-fen": "8/8/p7/8/8/1B3N2/8/8" }
      { "sub-fen": "8/8/8/8/1k6/8/8/8", "material": "KBNKP" }
      { "material": "KBNKP", "stm": "WHITE" }
      { "material": "KNNK", "result": "1-0" }
      { "sub-fen": ["8/8/8/q7/8/8/8/8", "8/8/8/r7/8/8/8/8"] }
      { "sequence": [ { "sub-fen": "8/3q4/8/8/8/8/8/8" , "result": "0-1" },
                      { "sub-fen": "2q5/8/8/8/8/8/8/R6R" }] }

     See test.py for more examples.

     Simplified grammar for our queries

     <query>     ::= <sequence> | <streak> | <condition>
     <sequence>  ::= "{ "sequence": [" <condition> | streak { "," <condition> | streak } "] }"
     <streak>    ::= "{   "streak": [" <condition> { "," <condition> } "] }"
     <condition> ::= "{" <rule> { "," <rule> } "}"
     <rule>      ::= string ":" <value>  // Maps into a JSON pair
     <value> = string | number | array

  */

  json j = json::parse(is);

  if (j.count("skip"))
      data.skip = j["skip"];

  if (j.count("limit"))
      data.limit = j["limit"];

  // ChessFighter add-on: Elo filter, applied per-game before the rule loop.
  if (j.count("min-elo"))
      data.minElo = j["min-elo"];

  if (j.count("elo-rule"))
  {
      std::string r = j["elo-rule"];
      data.eloRule =  r == "both"   ? EloRuleBoth
                    : r == "either" ? EloRuleEither
                    :                 EloRuleAvg;
  }

  // ChessFighter add-on: emit raw PGN games (sibling .pgn) instead of the
  // JSON match list. Honors skip / limit. Incompatible with next-move-stats.
  if (j.count("emit-pgn"))
      data.emitPgn = j["emit-pgn"];

  // ChessFighter add-on: player-name filters. Hash strings the same way
  // the index was built (case-insensitive FNV-1a, packed 4 slots) so the
  // search loop can do a slot-by-slot equality check.
  auto load_name = [&](const std::string& key, Move out[4], bool& flag) {
      if (!j.count(key)) return;
      std::string s = j[key].get<std::string>();
      uint64_t h = IndexFormat::name_hash(s);
      IndexFormat::pack_name_hash(h, out);
      flag = true;
  };
  load_name("white-player", data.whitePlayerHash,  data.requireWhitePlayer);
  load_name("black-player", data.blackPlayerHash,  data.requireBlackPlayer);
  load_name("player",       data.eitherPlayerHash, data.requireEitherPlayer);

  // ChessFighter add-on: date range, inclusive. Accept either "YYYY",
  // "YYYY.MM", or "YYYY.MM.DD". Missing parts pin to 01-01 (from) / 12-31
  // (to) so a bare "2020" means the whole year.
  auto load_date = [&](const std::string& key, bool isUpper, int& out) {
      if (!j.count(key)) return;
      std::string s = j[key].get<std::string>();
      int y = 0, m = 0, d = 0;
      IndexFormat::parse_date(s, y, m, d);
      if (!m) m = isUpper ? 12 : 1;
      if (!d) d = isUpper ? 31 : 1;
      out = IndexFormat::date_int(y, m, d);
  };
  load_date("date-from", false, data.dateFrom);
  load_date("date-to",   true,  data.dateTo);

  // ChessFighter add-on: ECO membership filter. String or array of strings,
  // each "A00".."E99". We store the packed slot values for fast equality
  // checks in the hot path.
  if (j.count("eco"))
  {
      auto add_eco = [&](const std::string& s) {
          if (s.size() < 3) return;
          Move m = IndexFormat::pack_eco(s);
          data.ecoAllowed.push_back(uint16_t(m));
      };
      if (j["eco"].is_string())
          add_eco(j["eco"].get<std::string>());
      else if (j["eco"].is_array())
          for (const auto& v : j["eco"])
              if (v.is_string()) add_eco(v.get<std::string>());
  }

  // ChessFighter add-on: TimeControl category filter. String or array of
  // strings; recognized names: bullet, blitz, rapid, classical,
  // correspondence, ultra-bullet (see index_format.h).
  if (j.count("time-control"))
  {
      auto add_tc = [&](const std::string& s) {
          IndexFormat::TC c = IndexFormat::tc_from_name(s);
          if (c != IndexFormat::TCUnknown)
              data.tcAllowed.push_back(uint8_t(c));
      };
      if (j["time-control"].is_string())
          add_tc(j["time-control"].get<std::string>());
      else if (j["time-control"].is_array())
          for (const auto& v : j["time-control"])
              if (v.is_string()) add_tc(v.get<std::string>());
  }

  // ChessFighter add-on: offset whitelist. Either inline as a JSON array
  // of integers ("offsets") or referenced as a binary file of little-endian
  // uint64 ("offsets-from-file"). The latter scales to 100M+ entries — the
  // intended producer is the pgn_names tool. Empty set means "match
  // nothing"; absent key means "no filter".
  if (j.count("offsets"))
  {
      data.useOffsetFilter = true;
      if (j["offsets"].is_array())
          for (const auto& v : j["offsets"])
              if (v.is_number_unsigned())
                  data.allowedOffsets.insert(v.get<uint64_t>());
  }
  if (j.count("offsets-from-file"))
  {
      data.useOffsetFilter = true;
      std::string path = j["offsets-from-file"].get<std::string>();
      std::ifstream f(path.c_str(), std::ios::binary);
      if (!f.is_open())
          std::cerr << "offsets-from-file: cannot open " << path << std::endl;
      else
      {
          // Buffered read of 8-byte offsets.
          constexpr size_t BATCH = 65536;
          std::vector<uint64_t> buf(BATCH);
          while (f)
          {
              f.read(reinterpret_cast<char*>(buf.data()), BATCH * 8);
              std::streamsize got = f.gcount() / 8;
              for (std::streamsize i = 0; i < got; ++i)
                  data.allowedOffsets.insert(buf[(size_t)i]);
              if ((size_t)got < BATCH) break;
          }
      }
  }

  // ChessFighter add-on: next-move-stats aggregation. Input is a full FEN;
  // we synthesize a sub-fen (placement) condition for the coarse filter, and
  // the Zobrist key of the input FEN as the exact-match check used inside
  // RuleMatchedQuery. Incompatible with sequence/streak — when set, those are
  // ignored.
  if (j.count("next-move-stats"))
  {
      data.aggregate = true;
      data.targetFen = j["next-move-stats"].get<std::string>();

      StateInfo stKey;
      Position kpos;
      kpos.set(data.targetFen, false, &stKey, nullptr);
      data.targetKey = uint64_t(kpos.key());

      // Coarse filter: a sub-fen condition built from the placement field.
      std::string placement = data.targetFen;
      size_t spc = placement.find(' ');
      if (spc != std::string::npos)
          placement = placement.substr(0, spc);

      StateInfo stSub;
      Position spos;
      spos.set(placement, false, &stSub, nullptr, /*pattern=*/true);

      Condition cond;
      SubFen f;
      f.white = spos.pieces(WHITE);
      f.black = spos.pieces(BLACK);
      for (PieceType pt = PAWN; pt <= KING; ++pt)
          if (spos.pieces(pt))
              f.pieces.push_back(std::make_pair(pt, spos.pieces(pt)));
      cond.subfens.push_back(f);
      cond.rules.push_back(RuleSubFen);
      cond.rules.push_back(RuleMatchedCondition); // swapped to MatchedQuery below
      data.conditions.push_back(cond);
  }
  else if (j.count("sequence"))
      parse_sequence(data, j["sequence"]);

  else if (j.count("streak"))
      parse_streak(data, j["streak"]);

  else
      parse_condition(data, j);

  // Change the end rule of the last condition
  if (data.conditions.size())
      data.conditions.back().rules.back() = RuleMatchedQuery;
  else
  {
      // ChessFighter add-on: a query with only per-game filters (player /
      // date / ECO / TimeControl / Elo) and no positional rule should still
      // match every game that passes the filters. Default to RulePass +
      // RuleMatchedQuery so the search loop emits one match per game.
      Condition cond;
      cond.rules.push_back(RulePass);
      cond.rules.push_back(RuleMatchedQuery);
      data.conditions.push_back(cond);
  }

}

} // namespace Scout
