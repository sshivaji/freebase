// ChessFighter add-on: encoding helpers for the per-game header stored in
// .scout files alongside the existing offset / result / elo slots. Keep this
// header as the single source of truth so parser.cpp (write) and scout.cpp
// (read + query parse) can't drift.
//
// Per-game header layout (all values are 16-bit Move slots, big-endian where
// it matters; the high bit is forced on slots that could otherwise hold the
// MOVE_NONE separator value):
//
//   [ ofs:4 ] [ result:1 ] [ whiteElo:1 ] [ blackElo:1 ]
//   [ whiteNameHash:4 ] [ blackNameHash:4 ]
//   [ date:2 ] [ eco:1 ] [ tc:1 ]
//   [ ...moves... ] [ MOVE_NONE separator:1 ]
//
// Total non-move slots per game: 4 + 1 + 2 + 4 + 4 + 2 + 1 + 1 = 19 (+1 sep).

#ifndef INDEX_FORMAT_H_INCLUDED
#define INDEX_FORMAT_H_INCLUDED

#include <cctype>
#include <cstddef>
#include <cstdint>
#include <string>

#include "types.h"  // for Move (uint16_t alias)

namespace IndexFormat {

// ---------------- Name hash (FNV-1a 64, case-insensitive) ----------------

inline uint64_t name_hash(const char* p, size_t n) {
    uint64_t h = 14695981039346656037ULL;  // FNV-1a offset basis
    for (size_t i = 0; i < n; ++i) {
        unsigned char c = (unsigned char)p[i];
        if (c >= 'A' && c <= 'Z') c = c + 32;
        h ^= (uint64_t)c;
        h *= 1099511628211ULL;              // FNV-1a prime
    }
    return h;
}
inline uint64_t name_hash(const std::string& s) {
    return name_hash(s.data(), s.size());
}

// Pack 64-bit hash into 4 slots of 15 bits each (top 60 bits used). High bit
// forced so each slot is non-zero — keeps the slots from ever matching the
// MOVE_NONE game-separator.
inline void pack_name_hash(uint64_t h, Move out[4]) {
    out[0] = (Move)(uint16_t(((h >> 45) & 0x7FFFu) | 0x8000u));
    out[1] = (Move)(uint16_t(((h >> 30) & 0x7FFFu) | 0x8000u));
    out[2] = (Move)(uint16_t(((h >> 15) & 0x7FFFu) | 0x8000u));
    out[3] = (Move)(uint16_t(( h        & 0x7FFFu) | 0x8000u));
}

inline bool name_hash_eq(const Move* slots, const Move target[4]) {
    return uint16_t(slots[0]) == uint16_t(target[0])
        && uint16_t(slots[1]) == uint16_t(target[1])
        && uint16_t(slots[2]) == uint16_t(target[2])
        && uint16_t(slots[3]) == uint16_t(target[3]);
}

// ---------------- Date (2 slots: year 14b, month 4b, day 5b) -------------

inline void pack_date(int y, int m, int d, Move out[2]) {
    out[0] = (Move)(uint16_t(0x8000u | (uint16_t(y) & 0x3FFFu)));
    out[1] = (Move)(uint16_t(0x8000u | ((uint16_t(m) & 0xFu) << 5) | (uint16_t(d) & 0x1Fu)));
}
inline int year_of (Move s) { return  int(uint16_t(s)) & 0x3FFF; }
inline int month_of(Move s) { return (int(uint16_t(s)) >> 5) & 0xF; }
inline int day_of  (Move s) { return  int(uint16_t(s)) & 0x1F; }

// Convenience: pack a YYYY.MM.DD string. Missing components -> 0.
inline void parse_date(const char* s, size_t n, int& y, int& m, int& d) {
    y = m = d = 0;
    int v = 0; size_t i = 0;
    for (; i < n && s[i] >= '0' && s[i] <= '9'; ++i) v = v * 10 + (s[i] - '0');
    y = v;
    if (i >= n || s[i] != '.') return;
    ++i; v = 0;
    for (size_t k = 0; k < 2 && i < n && s[i] >= '0' && s[i] <= '9'; ++k, ++i)
        v = v * 10 + (s[i] - '0');
    m = v;
    if (i >= n || s[i] != '.') return;
    ++i; v = 0;
    for (size_t k = 0; k < 2 && i < n && s[i] >= '0' && s[i] <= '9'; ++k, ++i)
        v = v * 10 + (s[i] - '0');
    d = v;
}
inline void parse_date(const std::string& s, int& y, int& m, int& d) {
    parse_date(s.data(), s.size(), y, m, d);
}

// YYYYMMDD integer for cheap range comparison.
inline int date_int(int y, int m, int d) { return y * 10000 + m * 100 + d; }
inline int date_int_of(Move s0, Move s1)  {
    return date_int(year_of(s0), month_of(s1), day_of(s1));
}

// ---------------- ECO (1 slot: 3b letter + 7b number) --------------------

// letter index: 0 = unknown, 1..5 = A..E. 0 in low 10 bits => unknown.
inline Move pack_eco(const char* s, size_t n) {
    if (n < 3) return (Move)(uint16_t(0x8000u));
    char L = s[0];
    if (L < 'A' || L > 'E') return (Move)(uint16_t(0x8000u));
    int num = 0;
    if (s[1] >= '0' && s[1] <= '9' && s[2] >= '0' && s[2] <= '9')
        num = (s[1] - '0') * 10 + (s[2] - '0');
    int idx = (L - 'A' + 1);
    return (Move)(uint16_t(0x8000u | (uint16_t(idx) << 7) | (uint16_t(num) & 0x7Fu)));
}
inline Move pack_eco(const std::string& s) { return pack_eco(s.data(), s.size()); }

// ---------------- TimeControl (1 slot, low 4b = category enum) -----------

enum TC : uint8_t {
    TCUnknown        = 0,
    TCUltraBullet    = 1,
    TCBullet         = 2,
    TCBlitz          = 3,
    TCRapid          = 4,
    TCClassical      = 5,
    TCCorrespondence = 6
};

inline Move pack_tc(TC cat) {
    return (Move)(uint16_t(0x8000u | (uint16_t(cat) & 0xFu)));
}
inline TC tc_of(Move s) {
    return TC(int(uint16_t(s)) & 0xF);
}

// Parse PGN [TimeControl "..."] value to TC category using lichess's
// estimated-time bucketing: est = base + 40 * inc.
inline TC parse_tc(const char* s, size_t n) {
    // Trim trivial empties / unknowns.
    if (n == 0)                            return TCUnknown;
    if (n == 1 && s[0] == '-')             return TCCorrespondence;
    if (n == 1 && (s[0] == '?' || s[0] == '*')) return TCUnknown;

    int base = 0, inc = 0;
    size_t i = 0;
    bool sawDigit = false;
    while (i < n && s[i] >= '0' && s[i] <= '9') {
        base = base * 10 + (s[i] - '0');
        sawDigit = true;
        ++i;
    }
    if (!sawDigit) return TCUnknown;
    if (i < n && s[i] == '+') {
        ++i;
        while (i < n && s[i] >= '0' && s[i] <= '9') {
            inc = inc * 10 + (s[i] - '0');
            ++i;
        }
    }
    int est = base + 40 * inc;
    if (est < 30)    return TCUltraBullet;
    if (est < 180)   return TCBullet;
    if (est < 480)   return TCBlitz;
    if (est < 1500)  return TCRapid;
    return TCClassical;
}
inline TC parse_tc(const std::string& s) { return parse_tc(s.data(), s.size()); }

// Map user-facing category name (case-insensitive) to TC enum.
inline TC tc_from_name(const std::string& s) {
    std::string ls;
    ls.reserve(s.size());
    for (char c : s)
        ls += char((c >= 'A' && c <= 'Z') ? c + 32 : c);
    if (ls == "ultrabullet" || ls == "ultra-bullet" || ls == "ultra") return TCUltraBullet;
    if (ls == "bullet")    return TCBullet;
    if (ls == "blitz")     return TCBlitz;
    if (ls == "rapid")     return TCRapid;
    if (ls == "classical" || ls == "classic") return TCClassical;
    if (ls == "correspondence" || ls == "corr") return TCCorrespondence;
    return TCUnknown;
}

} // namespace IndexFormat

#endif // INDEX_FORMAT_H_INCLUDED
