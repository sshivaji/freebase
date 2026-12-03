// Freebase bulk PGN importer. GPL-3.0-or-later; uses the vendored chess_db
// Stockfish position/move generator. The browser and native CLI run this file.
#include "movegen.h"
#include "position.h"
#include "uci.h"
#include <algorithm>
#include <cctype>
#include <charconv>
#include <chrono>
#include <cstdint>
#include <deque>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <map>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

namespace Bulk {
const std::string START =
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
std::string trim(std::string s) {
  auto a = s.find_first_not_of(" \r\n\t"), b = s.find_last_not_of(" \r\n\t");
  return a == s.npos ? "" : s.substr(a, b - a + 1);
}
std::string utf8(const std::string &s) {
  static const unsigned cp[32] = {
      0x20ac, 0x81,   0x201a, 0x192,  0x201e, 0x2026, 0x2020, 0x2021,
      0x2c6,  0x2030, 0x160,  0x2039, 0x152,  0x8d,   0x17d,  0x8f,
      0x90,   0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014,
      0x2dc,  0x2122, 0x161,  0x203a, 0x153,  0x9d,   0x17e,  0x178};
  std::string out;
  out.reserve(s.size());
  for (size_t i = 0; i < s.size();) {
    unsigned b = (unsigned char)s[i];
    if (b < 128) {
      const size_t start = i++;
      while (i < s.size() && (unsigned char)s[i] < 128)
        ++i;
      out.append(s, start, i - start);
      continue;
    }
    size_t n = b >= 0xc2 && b <= 0xdf   ? 2
               : b >= 0xe0 && b <= 0xef ? 3
               : b >= 0xf0 && b <= 0xf4 ? 4
                                        : 0;
    bool ok = n && i + n <= s.size();
    for (size_t j = 1; ok && j < n; j++)
      ok = (unsigned char)s[i + j] >= 0x80 && (unsigned char)s[i + j] <= 0xbf;
    if (ok) {
      unsigned next = (unsigned char)s[i + 1];
      ok = !(b == 0xe0 && next < 0xa0) && !(b == 0xed && next >= 0xa0) &&
           !(b == 0xf0 && next < 0x90) && !(b == 0xf4 && next >= 0x90);
    }
    if (ok) {
      out.append(s, i, n);
      i += n;
      continue;
    }
    unsigned c = b < 0xa0 ? cp[b - 0x80] : b;
    i++;
    if (c < 0x800) {
      out += char(0xc0 | (c >> 6));
      out += char(0x80 | (c & 63));
    } else {
      out += char(0xe0 | (c >> 12));
      out += char(0x80 | ((c >> 6) & 63));
      out += char(0x80 | (c & 63));
    }
  }
  return out;
}
std::string json(const std::string &raw) {
  std::string out = "\"", s = utf8(raw);
  out.reserve(s.size() + 2);
  size_t start = 0;
  for (size_t i = 0; i < s.size(); ++i) {
    const unsigned char c = s[i];
    if (c >= 32 && c != '"' && c != '\\')
      continue;
    out.append(s, start, i - start);
    if (c == '"' || c == '\\') {
      out += '\\';
      out += c;
    } else if (c < 32) {
      char b[7];
      snprintf(b, sizeof(b), "\\u%04x", c);
      out += b;
    }
    start = i + 1;
  }
  out.append(s, start, s.size() - start);
  out += '"';
  return out;
}
std::string decimal(uint64_t value) {
  char bytes[20];
  const auto end = std::to_chars(bytes, bytes + sizeof(bytes), value).ptr;
  return std::string(bytes, end);
}
struct Token {
  char kind;
  size_t start, end;
  std::string value;
};
bool space(unsigned char c) { return c == ' ' || (c >= '\t' && c <= '\r'); }
bool delimiter(char c) {
  return c == '{' || c == '}' || c == ';' || c == '(' || c == ')' || c == '[' ||
         c == ']' || c == '$';
}
bool next(const std::string &s, size_t &i, Token &t, bool values = true) {
  while (i < s.size()) {
    if (space(s[i])) {
      i++;
      continue;
    }
    // Concatenated PGN downloads can retain a BOM between complete games.
    // It is whitespace at a token boundary, not a move or an empty game.
    if (s.compare(i, 3, "\xef\xbb\xbf") == 0) {
      i += 3;
      continue;
    }
    if (s[i] == '%' && (i == 0 || s[i - 1] == '\n')) {
      while (i < s.size() && s[i] != '\n')
        i++;
      continue;
    }
    break;
  }
  if (i == s.size())
    return false;
  t = {s[i], i, i, ""};
  char c = s[i++];
  if (c == '{' || c == ';') {
    t.kind = 'c';
    int depth = c == '{' ? 1 : 0;
    while (i < s.size()) {
      char v = s[i++];
      if (!depth) {
        if (v == '\n')
          break;
        if (values)
          t.value += v;
        continue;
      }
      if (v == '{') {
        depth++;
        if (values)
          t.value += '[';
      } else if (v == '}') {
        if (--depth == 0)
          break;
        if (values)
          t.value += ']';
      } else if (values)
        t.value += v;
    }
    if (depth)
      t.kind = '!';
  } else if (c == '[') {
    bool escape = false, quote = false, close = false, ended = false;
    while (i < s.size()) {
      char v = s[i++];
      if (v == ']' && (!quote || close)) {
        ended = true;
        break;
      }
      if (values)
        t.value += v;
      if (!space(v))
        close = v == '"' && !escape;
      if (v == '"' && !escape)
        quote = !quote;
      escape = v == '\\' && !escape;
    }
    if (!ended)
      t.kind = '!';
  } else if (c != '(' && c != ')') {
    t.kind = 'w';
    while (i < s.size() && !space(s[i]) && !delimiter(s[i]))
      ++i;
    if (values)
      t.value = s.substr(t.start, i - t.start);
  }
  t.end = i;
  return true;
}
// Recovery needs a complete, line-oriented header block, not a stray [Event]
// mentioned in prose. Never use this to split a complete comment: annotated
// games may legitimately quote another PGN inside their comments.
bool recoveryHeader(const std::string &s, size_t at) {
  if (at && s[at - 1] != '\n')
    return false;
  unsigned fields = 0;
  for (unsigned count = 0; count < 32 && at < s.size(); ++count) {
    auto end = s.find('\n', at);
    if (end == s.npos || end - at > 65536)
      return false;
    const auto line = trim(s.substr(at, end - at));
    const auto quote = line.find('"'), last = line.find_last_of('"');
    if (line.empty() || line.front() != '[' || line.back() != ']' ||
        quote == line.npos || quote == last ||
        !trim(line.substr(last + 1, line.size() - last - 2)).empty())
      return false;
    const auto name = trim(line.substr(1, quote - 1));
    if (!count && name != "Event")
      return false;
    if (name == "Event")
      fields |= 1;
    if (name == "White")
      fields |= 2;
    if (name == "Black")
      fields |= 4;
    if (name == "Result")
      fields |= 8;
    if (fields == 15)
      return true;
    at = end + 1;
  }
  return false;
}
size_t recoveryBoundary(const std::string &s, size_t from, size_t end) {
  for (auto at = s.find("[Event", from); at != s.npos && at < end;
       at = s.find("[Event", at + 1))
    if (recoveryHeader(s, at))
      return at;
  return s.npos;
}
std::vector<std::pair<size_t, size_t>> ranges(const std::string &s, bool final,
                                           size_t &consumed) {
  std::vector<std::pair<size_t, size_t>> out;
  size_t i = 0, start = 0;
  bool moves = false, ended = false;
  int depth = 0;
  Token t;
  while (next(s, i, t, false)) {
    const size_t length = t.end - t.start;
    const bool result = t.kind == 'w' &&
        ((length == 1 && s[t.start] == '*') ||
         (length == 3 && (s.compare(t.start, 3, "1-0") == 0 ||
                          s.compare(t.start, 3, "0-1") == 0)) ||
         (length == 7 && s.compare(t.start, 7, "1/2-1/2") == 0));
    // A truncated comment/tag may simply continue in the next window. Only
    // resynchronize at EOF or after the full per-record window is available.
    if ((t.kind == '!' && (final || s.size() >= 8 * 1024 * 1024)) ||
        (t.kind == '[' && s.find('\n', t.start) < t.end)) {
      const auto boundary = recoveryBoundary(s, t.start + 1, t.end);
      if (boundary != s.npos) {
        out.push_back({start, boundary});
        i = start = boundary;
        moves = false;
        ended = false;
        depth = 0;
        continue;
      }
    }
    // An unmatched parenthesis must not hide subsequent games. A complete
    // header block outside comments safely starts a new game even in this case.
    if ((t.kind == '[' && moves &&
         (depth == 0 || recoveryHeader(s, t.start))) ||
        (ended && depth == 0 && t.kind == 'w' && !result &&
         s[t.start] != '$' && s[t.start] != '!' && s[t.start] != '?')) {
      out.push_back({start, t.start});
      start = t.start;
      moves = false;
      ended = false;
      depth = 0;
    }
    if (t.kind == '(')
      depth++;
    if (t.kind == ')')
      depth--;
    if (t.kind == 'w') {
      moves = true;
      if (depth == 0) ended = ended || result;
    }
  }
  if (final && !trim(s.substr(start)).empty()) {
    out.push_back({start, s.size()});
    consumed = s.size();
  } else
    consumed = start;
  return out;
}
void validateFen(const std::string &fen) {
  std::istringstream in(fen);
  std::string board, side, rights, ep, half, full, extra;
  if (!(in >> board >> side >> rights >> ep >> half >> full) || in >> extra)
    throw std::runtime_error("Invalid starting FEN fields");
  int rank = 7, file = 0, wk = 0, bk = 0, counts[256] = {}, totals[2] = {};
  char squares[64] = {};
  for (char c : board) {
    if (c == '/') {
      if (file != 8 || rank == 0)
        throw std::runtime_error("Invalid FEN ranks");
      rank--;
      file = 0;
      continue;
    }
    if (c >= '1' && c <= '8') {
      file += c - '0';
      if (file > 8)
        throw std::runtime_error("Invalid FEN squares");
      continue;
    }
    if (file >= 8 || std::string("pnbrqkPNBRQK").find(c) == std::string::npos)
      throw std::runtime_error("Invalid FEN piece");
    if ((rank == 0 || rank == 7) && (c == 'P' || c == 'p'))
      throw std::runtime_error("Pawn on promotion rank in FEN");
    if (++counts[(unsigned char)c] > 16 ||
        ++totals[std::isupper(c) ? 0 : 1] > 16 ||
        (std::tolower(c) == 'p' && counts[(unsigned char)c] > 8))
      throw std::runtime_error("Too many pieces in FEN");
    squares[rank * 8 + file++] = c;
    wk += c == 'K';
    bk += c == 'k';
  }
  if (rank || file != 8 || wk != 1 || bk != 1 || (side != "w" && side != "b"))
    throw std::runtime_error("Invalid starting FEN");
  if (ep != "-" && (ep.size() != 2 || ep[0] < 'a' || ep[0] > 'h' ||
                    ep[1] != (side == "w" ? '6' : '3')))
    throw std::runtime_error("Invalid en-passant square");
  if (ep != "-") {
    int target = (ep[1] - '1') * 8 + ep[0] - 'a';
    int pawn = target + (side == "w" ? -8 : 8);
    if (squares[target] || squares[pawn] != (side == "w" ? 'p' : 'P'))
      throw std::runtime_error("En-passant pawn missing in FEN");
  }
  if (rights != "-")
    for (char c : rights) {
      if (std::string("KQkq").find(c) == std::string::npos)
        throw std::runtime_error("Invalid castling rights");
      int king = std::isupper(c) ? 4 : 60, rook = (c == 'K'   ? 7
                                                   : c == 'Q' ? 0
                                                   : c == 'k' ? 63
                                                              : 56);
      if (squares[king] != (king == 4 ? 'K' : 'k') ||
          squares[rook] != (king == 4 ? 'R' : 'r'))
        throw std::runtime_error("Castling pieces missing in FEN");
    }
  if (half.empty() || full.empty() ||
      half.find_first_not_of("0123456789") != half.npos ||
      full.find_first_not_of("0123456789") != full.npos ||
      std::stoull(half) > 100000000 || std::stoull(full) == 0 ||
      std::stoull(full) > 100000000)
    throw std::runtime_error("Invalid FEN clocks");
}
void validatePosition(const Position &p) {
  if (p.attackers_to(p.square<KING>(~p.side_to_move())) &
      p.pieces(p.side_to_move()))
    throw std::runtime_error(
        "The side not to move is in check in starting FEN");
}
std::string nag(std::string s) {
  const std::vector<std::string> symbols = {"!", "?", "!!", "??", "!?", "?!"};
  for (size_t i = 0; i < symbols.size(); i++)
    if (s == symbols[i])
      return "$" + std::to_string(i + 1);
  return s;
}
struct Hash {
  uint64_t a = 1469598103934665603ULL, b = 0x9e3779b97f4a7c15ULL;
  void byte(unsigned char c) {
    a = (a ^ c) * 1099511628211ULL;
    b = (b ^ c) * 0x100000001b3ULL;
    b ^= b >> 29;
  }
  void add(const std::string &s) {
    for (unsigned char c : s)
      byte(c);
    byte(255);
  }
  std::string str() const {
    std::string out(32, '0');
    const char *digits = "0123456789abcdef";
    for (int i = 0; i < 16; ++i) {
      out[i] = digits[(a >> (60 - 4 * i)) & 15];
      out[i + 16] = digits[(b >> (60 - 4 * i)) & 15];
    }
    return out;
  }
};
struct KeyPair {
  uint64_t key, verify;
};
KeyPair keyOf(const Position &p) {
  Square ep = p.ep_square();
  if (ep != SQ_NONE) {
    bool legal = false;
    for (const auto &m : MoveList<LEGAL>(p))
      if (type_of(m.move) == ENPASSANT) {
        legal = true;
        break;
      }
    if (!legal)
      ep = SQ_NONE;
  }
  // Two independent encodings: Polyglot and a board/rights verifier. No FEN
  // strings or per-position browser records are created during import.
  uint64_t verify = 1469598103934665603ULL;
  auto byte = [&](uint64_t c) { verify = (verify ^ c) * 1099511628211ULL; };
  for (int c = 0; c < 2; c++)
    for (int pt = 1; pt <= 6; pt++) {
      uint64_t b = p.pieces(Color(c), PieceType(pt));
      for (int k = 0; k < 8; k++) {
        byte(b & 255);
        b >>= 8;
      }
    }
  byte(p.side_to_move());
  byte(p.can_castle(WHITE));
  byte(p.can_castle(BLACK));
  byte(ep);
  uint64_t key = p.key();
  if (p.ep_square() != SQ_NONE && ep == SQ_NONE) {
    std::istringstream in(p.fen());
    std::string b, s, c, e, h, f;
    in >> b >> s >> c >> e >> h >> f;
    StateInfo st;
    Position normalized;
    normalized.set(b + " " + s + " " + c + " - " + h + " " + f, false, &st);
    key = normalized.key();
  }
  return {key, verify};
}
struct Entry {
  uint64_t key, verify;
  uint32_t game;
  uint16_t move, flags;
};
template <class T> void write(std::ostream &o, T n) {
  for (int i = sizeof(T) - 1; i >= 0; i--)
    o.put(char(n >> (8 * i)));
}
template <class T> T read(std::istream &in) {
  T n = 0;
  for (size_t i = 0; i < sizeof(T); i++)
    n = (n << 8) | (unsigned char)in.get();
  return n;
}
void entry(std::ostream &o, const Entry &e) {
  write(o, e.key);
  write(o, e.verify);
  write(o, e.game);
  write(o, e.move);
  write(o, e.flags);
}
// Keep the on-disk format unchanged, but cross the WASM stream/FS boundary
// once per block rather than once per byte (millions of virtual put() calls).
void writeEntries(std::ostream &out, const std::vector<Entry> &entries) {
  char buffer[24 * 2048];
  size_t used = 0;
  auto append = [&](uint64_t value, unsigned bytes) {
    for (int i = int(bytes) - 1; i >= 0; --i)
      buffer[used++] = char(value >> (i * 8));
  };
  for (const auto &e : entries) {
    append(e.key, 8);
    append(e.verify, 8);
    append(e.game, 4);
    append(e.move, 2);
    append(e.flags, 2);
    if (used == sizeof(buffer)) {
      out.write(buffer, used);
      used = 0;
    }
  }
  if (used)
    out.write(buffer, used);
}
Entry entry(std::istream &in) {
  Entry e;
  e.key = read<uint64_t>(in);
  e.verify = read<uint64_t>(in);
  e.game = read<uint32_t>(in);
  e.move = read<uint16_t>(in);
  e.flags = read<uint16_t>(in);
  return e;
}
uint16_t poly(Move m) {
  return type_of(m) == PROMOTION
             ? uint16_t((m & 0xfff) | ((promotion_type(m) - 1) << 12))
             : uint16_t(m & 0x3fff);
}
Move legalMove(const Position &p, std::string san) {
  while (!san.empty() &&
         std::string("+#?!").find(san.back()) != std::string::npos)
    san.pop_back();
  if (san == "--")
    return p.checkers() ? MOVE_NONE : MOVE_NULL;
  if (san == "0-0")
    san = "O-O";
  if (san == "0-0-0")
    san = "O-O-O";
  // Common unambiguous SAN goes directly through chess_db's C++ decoder.
  // Padding also makes its short-SAN lookahead safe for a two-byte pawn move.
  // Check-evasion validation is enabled; repair/guessing is disabled.
  if ((san.size() == 2 ||
       (san.size() == 3 &&
        std::string("NBRQK").find(san[0]) != std::string::npos)) &&
      san[san.size() - 2] >= 'a' && san[san.size() - 2] <= 'h' &&
      san.back() >= '1' && san.back() <= '8') {
    char token[16] = {};
    std::copy(san.begin(), san.end(), token);
    size_t fixed = 0;
    const Move move = p.san_to_move(token, token + san.size(), fixed, true);
    if (move != MOVE_NONE)
      return move;
  }
  bool castle = san == "O-O" || san == "O-O-O";
  PieceType pt = PAWN, promo = NO_PIECE_TYPE;
  if (!castle && san.size() > 2 &&
      std::string("QRBN").find(san.back()) != std::string::npos) {
    promo = PieceType(std::string(" PNBRQK").find(san.back()));
    san.pop_back();
    if (!san.empty() && san.back() == '=')
      san.pop_back();
  }
  if (!castle && san.size() > 2 &&
      std::string("KQRBN").find(san[0]) != std::string::npos) {
    pt = PieceType(std::string(" PNBRQK").find(san[0]));
    san.erase(0, 1);
  }
  if (!castle &&
      (san.size() < 2 || san[san.size() - 2] < 'a' ||
       san[san.size() - 2] > 'h' || san.back() < '1' || san.back() > '8'))
    return MOVE_NONE;
  std::string prefix = castle ? "" : san.substr(0, san.size() - 2);
  bool capture = prefix.find('x') != prefix.npos;
  prefix.erase(std::remove(prefix.begin(), prefix.end(), 'x'), prefix.end());
  prefix.erase(std::remove(prefix.begin(), prefix.end(), '-'), prefix.end());
  if (prefix.size() > 2)
    return MOVE_NONE;
  Square to = castle ? SQ_NONE
                     : make_square(File(san[san.size() - 2] - 'a'),
                                   Rank(san.back() - '1'));
  bool coordinate = prefix.size() == 2 && prefix[0] >= 'a' &&
                    prefix[0] <= 'h' && prefix[1] >= '1' && prefix[1] <= '8';
  // Follow chess_db's target-directed SAN decoding: inspect pieces that can
  // reach this destination, instead of generating every legal board move.
  // Keep the full generator for the uncommon special moves. Each ordinary
  // candidate still passes both check-evasion and king-safety validation;
  // ambiguous notation is rejected rather than silently repaired.
  ExtMove candidates[MAX_MOVES];
  ExtMove *end = candidates;
  const Color us = p.side_to_move();
  const Square origin =
      coordinate ? make_square(File(prefix[0] - 'a'), Rank(prefix[1] - '1'))
                 : SQ_NONE;
  if (castle || promo != NO_PIECE_TYPE || to == p.ep_square() ||
      (coordinate && type_of(p.piece_on(origin)) == KING)) {
    for (const auto &m : MoveList<LEGAL>(p))
      *end++ = m;
  } else {
    Bitboard froms = 0;
    if (coordinate) {
      froms = p.pieces(us) & origin;
    } else if (pt == PAWN) {
      froms = p.attacks_from<PAWN>(to, ~us) & p.pieces(us, PAWN);
      const int one = int(to) - int(pawn_push(us));
      const int two = one - int(pawn_push(us));
      if (one >= 0 && one < 64)
        froms |= p.pieces(us, PAWN) & Square(one);
      if (two >= 0 && two < 64)
        froms |= p.pieces(us, PAWN) & Square(two);
    } else {
      froms = p.attacks_from(make_piece(us, pt), to) & p.pieces(us, pt);
    }
    while (froms) {
      const Move m = make_move(pop_lsb(&froms), to);
      if (p.pseudo_legal(m) && p.legal(m))
        *end++ = m;
    }
  }
  Move found = MOVE_NONE;
  for (const ExtMove *em = candidates; em != end; ++em) {
    Move m = em->move;
    Square from = from_sq(m);
    if (castle) {
      if (type_of(m) != CASTLING || (to_sq(m) > from) != (san == "O-O"))
        continue;
    } else {
      if (type_of(m) == CASTLING) {
        std::string u = UCI::move(m, false);
        if (!coordinate || prefix + san.substr(san.size() - 2) != u)
          continue;
      } else if (to_sq(m) != to)
        continue;
      if (!coordinate && type_of(p.piece_on(from)) != pt)
        continue;
      if ((type_of(m) == PROMOTION ? promotion_type(m) : NO_PIECE_TYPE) !=
          promo)
        continue;
      // Older reference PGNs sometimes write only the destination for an
      // en-passant capture ("b6" for "axb6"). Accept it only when one legal
      // pawn move fits; two possible captures remain an ambiguity/error.
      // Origin-qualified long notation is also accepted by the editor.
      // Its separator can be '-' or 'x'; the legal generator decides capture.
      if (!coordinate && prefix.empty() && p.capture(m) != capture &&
          !(type_of(m) == ENPASSANT && !capture))
        continue;
      bool match = true;
      for (char c : prefix) {
        if (c >= 'a' && c <= 'h')
          match &= file_of(from) == c - 'a';
        else if (c >= '1' && c <= '8')
          match &= rank_of(from) == c - '1';
        else
          match = false;
      }
      if (!match)
        continue;
    }
    if (found != MOVE_NONE)
      return MOVE_NONE;
    found = m;
  }
  return found;
}
struct Game {
  size_t offset, length;
  std::map<std::string, std::string> headers;
  std::string fingerprint, error;
  unsigned plies = 0;
  bool annotated = false, legacy = false;
  std::vector<uint16_t> scoutMoves;
};
const Position &startingPosition() {
  // Parsed lazily, after Position::init(). The shared root state is read-only;
  // do_move/do_null_move write into each game's own stable state deque.
  struct Initial {
    StateInfo state;
    Position position;
    Initial() { position.set(START, false, &state); }
  };
  static const Initial initial;
  return initial.position;
}
Game parse(const std::string &text, size_t offset, size_t length,
           uint32_t number, std::vector<Entry> &entries,
           unsigned bookPlies = 0, bool bookVariations = false, bool scout = false) {
  Game g{offset,
         length,
         {{"Event", "?"},
          {"Site", "?"},
          {"Date", "????.??.??"},
          {"Round", "?"},
          {"White", "?"},
          {"Black", "?"},
          {"Result", "*"}}};
  size_t before = entries.size();
  try {
    std::vector<Token> ts;
    size_t i = 0;
    Token t;
    while (next(text, i, t)) {
      if (t.kind == '!')
        throw std::runtime_error("Unclosed PGN tag or comment");
      if (t.kind == '[') {
        auto a = t.value.find('"'), b = t.value.find_last_of('"');
        if (a == t.value.npos || a == b)
          throw std::runtime_error("Invalid PGN header");
        auto name = trim(t.value.substr(0, a)),
             value = t.value.substr(a + 1, b - a - 1);
        std::string unescaped;
        for (size_t j = 0; j < value.size(); j++) {
          if (value[j] == '\\' && j + 1 < value.size() &&
              (value[j + 1] == '"' || value[j + 1] == '\\'))
            j++;
          unescaped += value[j];
        }
        auto decoded = utf8(unescaped);
        g.legacy |= decoded != unescaped;
        g.headers[name] = decoded;
      } else
        ts.push_back(t);
    }
    if (g.headers.count("Variant")) {
      auto v = g.headers["Variant"];
      for (char &c : v)
        c = std::tolower((unsigned char)c);
      if (v != "standard" && v != "chess" && v != "normal")
        throw std::runtime_error("Unsupported variant: " + v);
    }
    std::string fen = g.headers.count("FEN") ? g.headers["FEN"] : START;
    std::deque<StateInfo> states(1);
    Position p;
    if (fen == START)
      p = startingPosition();
    else {
      validateFen(fen);
      p.set(fen, false, &states.back());
      validatePosition(p);
    }
    struct Frame {
      Position resume;
      Move last;
      size_t base;
    };
    std::vector<Frame> stack;
    std::vector<Move> history;
    Hash hash;
    auto push = [&](Move m) {
      states.emplace_back();
      if (m == MOVE_NULL)
        p.do_null_move(states.back());
      else
        p.do_move(m, states.back(), p.gives_check(m));
      history.push_back(m);
    };
    auto add = [&](uint16_t m, bool main) {
      if (scout) return;
      if (bookPlies) {
        // Books use the standard Polyglot key (including pseudo-legal EP),
        // unlike our stricter position-search identity. Never include null-move
        // thought experiments or terminal membership markers as book moves.
        if (!m || (!main && !bookVariations) || history.size() >= bookPlies ||
            std::find(history.begin(), history.end(), MOVE_NULL) != history.end())
          return;
        entries.push_back({p.key(), 0, number, m, uint16_t(main ? 4 : 0)});
        return;
      }
      auto k = keyOf(p);
      entries.push_back({k.key, k.verify, number, m, uint16_t(main ? 4 : 0)});
    };
    for (const auto &tok : ts) {
      if (tok.kind == 'c') {
        g.annotated = true;
        auto s = utf8(trim(tok.value));
        g.legacy |= s != trim(tok.value);
        hash.add("c" + s);
        continue;
      }
      if (tok.kind == '(') {
        g.annotated = true;
        if (history.empty())
          throw std::runtime_error("Variation has no preceding move");
        auto last = history.back();
        stack.push_back({p, last, history.size() - 1});
        history.pop_back();
        if (last == MOVE_NULL)
          p.undo_null_move();
        else
          p.undo_move(last);
        hash.add("(");
        continue;
      }
      if (tok.kind == ')') {
        if (stack.empty())
          throw std::runtime_error("Unmatched variation closing bracket");
        add(0, false);
        auto f = stack.back();
        stack.pop_back();
        p = f.resume;
        history.resize(f.base);
        history.push_back(f.last);
        hash.add(")");
        continue;
      }
      std::string s = tok.value;
      if (!s.empty() && std::isdigit((unsigned char)s[0])) {
        size_t n = 0;
        while (n < s.size() && std::isdigit((unsigned char)s[n]))
          n++;
        if (n < s.size() && s[n] == '.') {
          while (n < s.size() && s[n] == '.')
            n++;
          s = s.substr(n);
        }
      }
      if (s.empty() || s == "..." || s == ".." || s == ".")
        continue;
      if (s == "1-0" || s == "0-1" || s == "1/2-1/2" || s == "*") {
        if (stack.empty())
          g.headers["Result"] = s;
        continue;
      }
      if (s[0] == '$' || s == "!" || s == "?" || s == "!!" || s == "??" ||
          s == "!?" || s == "?!") {
        g.annotated = true;
        hash.add(nag(s));
        continue;
      }
      if (history.size() > 16384)
        throw std::runtime_error("Game exceeds 16384 plies");
      Move m = legalMove(p, s);
      if (m == MOVE_NONE)
        throw std::runtime_error("Cannot replay " + s + " at " + p.fen());
      add(m == MOVE_NULL ? 0 : poly(m), stack.empty());
      hash.add(UCI::move(m, false));
      auto suffix = s.find_first_of("!?");
      if (suffix != s.npos) {
        g.annotated = true;
        hash.add(nag(s.substr(suffix)));
      }
      push(m);
      if (stack.empty()) {
        g.plies++;
        if (!bookPlies) g.scoutMoves.push_back(uint16_t(m));
      }
    }
    if (!stack.empty())
      throw std::runtime_error("Unclosed PGN variation");
    add(0, true);
    auto result = g.headers["Result"];
    unsigned score = result == "1-0"       ? 0
                     : result == "0-1"     ? 1
                     : result == "1/2-1/2" ? 2
                                           : 3;
    for (size_t k = before; k < entries.size(); k++)
      entries[k].flags |= score;
    for (const auto &h : g.headers) {
      hash.add(h.first);
      hash.add(h.second);
    }
    g.fingerprint = hash.str();
  } catch (const std::exception &e) {
    g.error = e.what();
    entries.resize(before);
  }
  return g;
}
void command(const std::string &op, std::istringstream &args) {
  try {
    if (op == "bulk-key" || op == "bulk-query") {
      std::string file, fen;
      if (op == "bulk-query")
        args >> file;
      getline(args, fen);
      fen = trim(fen);
      validateFen(fen);
      StateInfo st;
      Position p;
      p.set(fen, false, &st);
      validatePosition(p);
      auto key = keyOf(p);
      if (op == "bulk-key") {
        std::cout << "{\"key\":\"" << std::hex << std::setfill('0')
                  << std::setw(16) << key.key << std::setw(16) << key.verify
                  << "\"}" << std::dec << std::endl;
        return;
      }
      std::ifstream in(file, std::ios::binary);
      if (!in)
        throw std::runtime_error("Position index missing");
      in.seekg(0, std::ios::end);
      size_t count = size_t(in.tellg()) / 24, lo = 0, hi = count;
      while (lo < hi) {
        size_t mid = (lo + hi) / 2;
        in.seekg(mid * 24);
        auto e = entry(in);
        if (e.key < key.key || (e.key == key.key && e.verify < key.verify))
          lo = mid + 1;
        else
          hi = mid;
      }
      in.seekg(lo * 24);
      std::cout << "{\"hits\":[";
      bool comma = false;
      while (lo++ < count) {
        auto e = entry(in);
        if (e.key != key.key || e.verify != key.verify)
          break;
        if (comma)
          std::cout << ',';
        comma = true;
        std::cout << '[' << e.game << ',' << e.move << ',' << e.flags << ']';
      }
      std::cout << "]}" << std::endl;
      return;
    }
    if (op != "bulk-build" && op != "bulk-split" && op != "bulk-book" && op != "bulk-scout")
      throw std::runtime_error("Unknown bulk command");
    std::string file, prefix;
    int final = 1;
    args >> file;
    if (op == "bulk-build" || op == "bulk-book" || op == "bulk-scout")
      args >> prefix;
    args >> final;
    unsigned bookPlies = 0;
    int bookVariations = 0;
    if (op == "bulk-book") {
      args >> bookPlies >> bookVariations;
      if (bookPlies < 1 || bookPlies > 800)
        throw std::runtime_error("Book length must be between 1 and 800 plies");
    }
    using Clock = std::chrono::steady_clock;
    auto started = Clock::now();
    std::ifstream in(file, std::ios::binary);
    if (!in)
      throw std::runtime_error("PGN input missing");
    in.seekg(0, std::ios::end);
    const auto size = in.tellg();
    if (size < 0)
      throw std::runtime_error("Cannot read PGN size");
    std::string data(size_t(size), '\0');
    in.seekg(0);
    if (!in.read(data.data(), data.size()))
      throw std::runtime_error("Incomplete PGN read");
    size_t consumed = 0;
    auto spans = ranges(data, final != 0, consumed);
    if (op == "bulk-split") {
      std::cout << "{\"consumed\":" << consumed << "}" << std::endl;
      return;
    }
    auto scanned = Clock::now();
    std::vector<Game> games;
    std::vector<Entry> entries;
    std::deque<std::pair<size_t, size_t>> pending(spans.begin(), spans.end());
    while (!pending.empty()) {
      const auto span = pending.front();
      pending.pop_front();
      auto game = parse(data.substr(span.first, span.second - span.first),
                        span.first, span.second - span.first, games.size(),
                        entries, bookPlies, bookVariations != 0, op == "bulk-scout");
      if (!game.error.empty()) {
        // A missing brace may be accidentally balanced by another bad record
        // much later. If this merged record fails validation, salvage subsequent
        // header-delimited games. Valid comments quoting PGNs remain untouched.
        const auto boundary =
            recoveryBoundary(data, span.first + 1, span.second);
        if (boundary != data.npos) {
          game = parse(data.substr(span.first, boundary - span.first),
                       span.first, boundary - span.first, games.size(), entries,
                       bookPlies, bookVariations != 0, op == "bulk-scout");
          size_t used = 0;
          const auto following =
              ranges(data.substr(boundary, span.second - boundary), true, used);
          for (auto it = following.rbegin(); it != following.rend(); ++it)
            pending.push_front({boundary + it->first, boundary + it->second});
        }
      }
      games.push_back(std::move(game));
    }
    auto parsed = Clock::now();
    if (op == "bulk-scout" || op == "bulk-build") {
      // Versioned compact main lines, generated during the existing legal
      // replay. Buffer writes to avoid per-byte Emscripten filesystem calls.
      std::string bytes("FBSCOUT1");
      auto append = [&](uint64_t v, int n) { for (int i = n - 1; i >= 0; i--) bytes += char(v >> (8 * i)); };
      uint32_t accepted = 0;
      for (const auto &g : games) if (g.error.empty()) accepted++;
      append(accepted, 4);
      for (const auto &g : games) {
        if (!g.error.empty()) continue;
        const auto f = g.headers.find("FEN");
        const std::string fen = f == g.headers.end() ? "" : f->second;
        const auto result = g.headers.at("Result");
        append(g.offset, 8); append(fen.size(), 2);
        append(result == "1-0" ? 1 : result == "0-1" ? 2 : result == "1/2-1/2" ? 3 : 4, 2);
        append(g.scoutMoves.size(), 4);
        bytes += fen;
        for (auto move : g.scoutMoves) append(move, 2);
      }
      std::ofstream out(prefix + ".scout", std::ios::binary);
      out.write(bytes.data(), bytes.size()); out.close();
      if (!out) throw std::runtime_error("Cannot write Scout index");
      if (op == "bulk-scout") {
        std::cout << "{\"games\":" << accepted << ",\"rejected\":" << games.size() - accepted
                  << ",\"consumed\":" << consumed << "}" << std::endl;
        return;
      }
    }
    std::sort(entries.begin(), entries.end(),
              [](const Entry &a, const Entry &b) {
                if (a.key != b.key)
                  return a.key < b.key;
                if (a.verify != b.verify)
                  return a.verify < b.verify;
                if (a.game != b.game)
                  return a.game < b.game;
                if (a.move != b.move)
                  return a.move < b.move;
                return a.flags < b.flags;
              });
    entries.erase(std::unique(entries.begin(), entries.end(),
                              [](const Entry &a, const Entry &b) {
                                return a.key == b.key && a.verify == b.verify &&
                                       a.game == b.game && a.move == b.move &&
                                       a.flags == b.flags;
                              }),
                  entries.end());
    auto sorted = Clock::now();
    std::ofstream bin(prefix + ".bin", std::ios::binary);
    if (bookPlies) {
      // Intermediate book counts: key:u64, move:u16, reserved:u16, count:u32.
      // Count each game/position/move once, even when it recurs or is annotated.
      std::map<std::pair<uint64_t, uint16_t>, uint32_t> counts;
      Entry previous{};
      bool first = true;
      for (const auto &e : entries) {
        if (first || e.key != previous.key || e.game != previous.game ||
            e.move != previous.move)
          counts[{e.key, e.move}]++;
        previous = e;
        first = false;
      }
      for (const auto &e : counts) {
        write(bin, e.first.first);
        write(bin, e.first.second);
        write(bin, uint16_t(0));
        write(bin, e.second);
      }
    } else
      writeEntries(bin, entries);
    bin.close();
    auto written = Clock::now();
    std::string metadata =
        "{\"consumed\":" + decimal(consumed) + ",\"games\":[";
    metadata.reserve(games.size() * 384);
    for (size_t i = 0; i < games.size(); i++) {
      if (i)
        metadata += ',';
      const auto &g = games[i];
      metadata += "{\"offset\":" + decimal(g.offset) +
                  ",\"length\":" + decimal(g.length) +
                  ",\"plies\":" + decimal(g.plies) +
                  ",\"fingerprint\":" + json(g.fingerprint) +
                  ",\"annotated\":" + (g.annotated ? "true" : "false") +
                  ",\"legacy\":" + (g.legacy ? "true" : "false") +
                  ",\"error\":" + json(g.error) + ",\"headers\":{";
      bool comma = false;
      for (const auto &h : g.headers) {
        if (comma)
          metadata += ',';
        comma = true;
        metadata += json(h.first) + ':' + json(h.second);
      }
      metadata += "}}";
    }
    metadata += "]}";
    std::ofstream metaFile(prefix + ".json", std::ios::binary);
    metaFile.write(metadata.data(), metadata.size());
    metaFile.close();
    if (!bin || !metaFile)
      throw std::runtime_error("Cannot write bulk index");
    auto millis = [](Clock::time_point a, Clock::time_point b) {
      return std::chrono::duration<double, std::milli>(b - a).count();
    };
    std::cout << "{\"games\":" << games.size()
              << ",\"positions\":" << entries.size()
              << ",\"consumed\":" << consumed
              << ",\"timings\":{\"scan\":" << millis(started, scanned)
              << ",\"parse\":" << millis(scanned, parsed)
              << ",\"sort\":" << millis(parsed, sorted)
              << ",\"write\":" << millis(sorted, written)
              << ",\"metadata\":" << millis(written, Clock::now()) << "}}"
              << std::endl;
  } catch (const std::exception &e) {
    std::cout << "{\"error\":" << json(e.what()) << "}" << std::endl;
  }
}
} // namespace Bulk
