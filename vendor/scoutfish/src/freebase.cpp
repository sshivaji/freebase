// Freebase's browser/native adapter for Scoutfish. GPL-3.0-or-later.
#include "thread.h"
#include "uci.h"
#include "json.hpp"
#include <fstream>
#include <iostream>
#include <regex>
#include <stdexcept>
#include <set>
using json = nlohmann::json;
ThreadPool Threads;
namespace PSQT { void init(); }
namespace UCI {
std::string square(Square s) { return std::string{char('a' + file_of(s)), char('1' + rank_of(s))}; }
std::string move(Move m, bool) {
  if (m == MOVE_NONE) return "(none)";
  if (m == MOVE_NULL) return "0000";
  Square to = to_sq(m);
  if (type_of(m) == CASTLING) to = make_square(to > from_sq(m) ? FILE_G : FILE_C, rank_of(from_sq(m)));
  return square(from_sq(m)) + square(to) + (type_of(m) == PROMOTION ? std::string(1, " pnbrqk"[promotion_type(m)]) : "");
}
}
void prefetch(void*) {}
const std::string START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
void require(bool ok, const std::string& error) { if (!ok) throw std::runtime_error(error); }
void placement(const std::string& fen, bool kings = false) {
  int rank = 0, file = 0, white = 0, black = 0;
  int counts[256] = {};
  for (char c : fen) {
    if (c == ' ') break;
    if (c == '/') { require(file == 8, "Invalid FEN row"); rank++; file = 0; }
    else if (c >= '1' && c <= '8') file += c - '0';
    else { require(std::string("PNBRQKpnbrqk").find(c) != std::string::npos, "Invalid FEN piece"); file++; white += c == 'K'; black += c == 'k'; require(++counts[uint8_t(c)] <= (c == 'K' || c == 'k' ? 1 : 15), "Too many pieces of one type"); }
    require(file <= 8 && rank < 8, "Invalid FEN size");
  }
  require(rank == 7 && file == 8, "Expected eight FEN ranks");
  require(!kings || (white == 1 && black == 1), "Starting position needs both kings");
}
void strings(const json& value, const std::function<void(const std::string&)>& check) {
  require(value.is_string() || (value.is_array() && !value.empty() && value.size() <= 32), "Expected text or a nonempty list (up to 32 items)");
  for (const auto& v : value) { require(v.is_string(), "Expected text"); std::string s = v; require(s.size() <= 256, "Pattern text is too long"); check(s); }
}
void validate(const json& q, int& conditions, int depth = 0) {
  require(q.is_object() && !q.empty(), "Enter at least one pattern rule");
  require(depth <= 2, "Sequences can contain conditions or streaks");
  static const std::set<std::string> keys = {"pattern", "empty", "attack", "material", "imbalance", "sub-fen", "white-move", "black-move", "moved", "captured", "stm", "result", "result-type", "pass", "sequence", "streak"};
  for (auto it = q.begin(); it != q.end(); ++it) {
    const auto k = it.key(); const auto& v = it.value();
    require(keys.count(k), "Unknown Scout rule: " + k);
    if (k == "sequence" || k == "streak") {
      require(q.size() == 1 && (depth == 0 || (depth == 1 && k == "streak")), "Sequence/streak must stand alone");
      require(v.is_array() && !v.empty() && v.size() <= 32, "Use 1–32 sequence steps");
      for (const auto& step : v) { require(!step.count("sequence") && (k != "streak" || !step.count("streak")), "Nested sequences are not supported"); validate(step, conditions, depth + 1); }
      return;
    }
    if (k == "attack") {
      require(v.is_array() && !v.empty() && v.size() <= 16, "Attack needs pairs of piece patterns");
      for (const auto& pair : v) require(pair.is_array() && pair.size() == 2 && pair[0].is_string() && pair[1].is_string(), "Attack needs [attacker, target]");
    } else if (k == "stm") require(v == "white" || v == "black", "Side to move must be white or black");
    else if (k == "result-type") require(v == "mate" || v == "stalemate", "Unknown result type");
    else if (k == "pass") require(v == "", "pass must be an empty string");
    else if (k == "moved" || k == "captured") {
      require(v.is_string(), "Piece types must be text"); std::string s = v;
      require((k == "captured" || !s.empty()) && s.find_first_not_of("PNBRQK") == s.npos, "Use piece letters PNBRQK");
    } else strings(v, [&](const std::string& s) {
      if (k == "sub-fen") placement(s);
      else if (k == "material") {
        require(std::regex_match(s, std::regex("K[QRBNP]{0,15}K[QRBNP]{0,15}")), "Material: White then Black, e.g. KRPKR");
      } else if (k == "imbalance") require(std::regex_match(s, std::regex("[QRBNP]{0,15}v[QRBNP]{0,15}")), "Imbalance: e.g. PPvN");
      else if (k == "white-move" || k == "black-move") require(std::regex_match(s, std::regex("(O-O(-O)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h][1-8](=[QRBN])?|[a-h]x[a-h][1-8](=[QRBN])?)[+#]?")), "Use SAN moves, e.g. Nxd5, O-O, e8=Q");
      else if (k == "result") require(s == "1-0" || s == "0-1" || s == "1/2-1/2" || s == "*", "Invalid result");
      // Scout's designator parser validates pattern/empty/attack masks.
    });
  }
  require(++conditions <= 64, "Use at most 64 conditions");
}
struct Reader {
  std::vector<uint8_t> bytes;
  size_t at = 0;
  explicit Reader(const char* file) {
    std::ifstream in(file, std::ios::binary | std::ios::ate);
    const auto length = in.tellg();
    require(length >= 12 && length <= 64 * 1024 * 1024, "Invalid Scout segment size");
    bytes.resize(size_t(length)); in.seekg(0);
    require(bool(in.read(reinterpret_cast<char*>(bytes.data()), bytes.size())), "Cannot read Scout index");
  }
  template<class T> T read() {
    require(at + sizeof(T) <= bytes.size(), "Truncated Scout index");
    T value = 0;
    for (size_t i = 0; i < sizeof(T); i++) value = (value << 8) | bytes[at++];
    return value;
  }
  std::string text(size_t count) {
    require(at + count <= bytes.size(), "Truncated Scout position");
    std::string result(reinterpret_cast<char*>(bytes.data() + at), count); at += count; return result;
  }
};
int main(int argc, char** argv) {
  try {
    static bool initialized = false;
    if (!initialized) { PSQT::init(); Bitboards::init(); Position::init(); initialized = true; }
    require(argc == 4, "Usage: scoutfish index query.json offsets.json");
    std::ifstream queryFile(argv[2]), allowedFile(argv[3]);
    json query = json::parse(queryFile); int conditions = 0; validate(query, conditions);
    Thread th; StateInfo root;
    th.rootPos.set(START, false, &root, &th);
    auto& d = th.scout; d = Scout::Data();
    std::istringstream stream(query.dump()); Scout::parse_query(d, stream);
    const auto offsets = json::parse(allowedFile);
    require(offsets.is_array(), "Offsets must be an array");
    d.useOffsetFilter = true;
    for (const auto& offset : offsets) { require(offset.is_number_unsigned(), "Invalid offset"); d.allowedOffsets.insert(offset.get<uint64_t>()); }
    Reader in(argv[1]);
    require(in.text(8) == "FBSCOUT1", "Unsupported Scout index version");
    const auto count = in.read<uint32_t>(); require(count <= 1000000, "Scout segment too large");
    std::vector<Move> data;
    for (uint32_t row = 0; row < count; row++) {
      const auto offset = in.read<uint64_t>();
      const auto fenSize = in.read<uint16_t>(), result = in.read<uint16_t>();
      const auto plies = in.read<uint32_t>();
      require(fenSize < 256 && plies <= 16385 && result >= 1 && result <= 4, "Invalid Scout record");
      std::string fen = in.text(fenSize);
      if (!fen.empty()) { placement(fen, true); d.startingFens[offset] = fen; }
      const auto start = data.size(); data.resize(start + 19, Move(0x8000));
      write_be(offset, reinterpret_cast<uint8_t*>(data.data() + start));
      data[start + 4] = Move(result);
      for (uint32_t i = 0; i < plies; i++) {
        auto move = in.read<uint16_t>(); require(move != MOVE_NONE, "Unexpected Scout separator"); data.push_back(Move(move));
      }
      data.push_back(MOVE_NONE); d.maxPlies = std::max(d.maxPlies, size_t(plies));
    }
    require(in.at == in.bytes.size(), "Unexpected trailing Scout bytes");
    d.baseAddress = data.data(); d.dbSize = data.size();
    Threads.clear(); Threads.push_back(&th);
    if (!data.empty() && !d.allowedOffsets.empty()) Scout::search(&th);
    Threads.clear();
    json hits = json::array();
    for (const auto& hit : d.matches) hits.push_back({{"offset", hit.gameOfs}, {"plies", hit.plies}});
    std::cout << json({{"hits", hits}, {"moves", d.movesCnt}}).dump() << std::endl;
    return 0;
  } catch (const std::exception& e) {
    Threads.clear(); std::cout << json({{"error", e.what()}}).dump() << std::endl; return 1;
  }
}
