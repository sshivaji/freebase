// cbh2pgn.cpp — Fast CBH→PGN converter
// Logic translated from cbh2pgn Python by Dominik Klein (MIT)
// C++ by Claude — compile: g++ -O2 -std=c++17 -o cbh2pgn cbh2pgn.cpp
#include <iostream>
#include <fstream>
#include <sstream>
#include <vector>
#include <map>
#include <string>
#include <cstdint>
#include <cstring>
#include <cstdlib>
#include <algorithm>
#include <stdexcept>

// ── Piece constants (match Python) ───────────────────────────────────────────
static const int EMPTY=0,W_QUEEN=1,W_KNIGHT=2,W_BISHOP=3,W_ROOK=4;
static const int B_QUEEN=5,B_KNIGHT=6,B_BISHOP=7,B_ROOK=8;
static const int W_KING=9,B_KING=10,W_PAWN=11,B_PAWN=12;

// ── ABS_TO_XY: abs square (0-63) → {file,rank} ───────────────────────────────
static const int ABS_TO_XY[64][2]={
  {0,0},{0,1},{0,2},{0,3},{0,4},{0,5},{0,6},{0,7},
  {1,0},{1,1},{1,2},{1,3},{1,4},{1,5},{1,6},{1,7},
  {2,0},{2,1},{2,2},{2,3},{2,4},{2,5},{2,6},{2,7},
  {3,0},{3,1},{3,2},{3,3},{3,4},{3,5},{3,6},{3,7},
  {4,0},{4,1},{4,2},{4,3},{4,4},{4,5},{4,6},{4,7},
  {5,0},{5,1},{5,2},{5,3},{5,4},{5,5},{5,6},{5,7},
  {6,0},{6,1},{6,2},{6,3},{6,4},{6,5},{6,6},{6,7},
  {7,0},{7,1},{7,2},{7,3},{7,4},{7,5},{7,6},{7,7},
};

static const char SQ[8][8][3]={
  {"a1","a2","a3","a4","a5","a6","a7","a8"},
  {"b1","b2","b3","b4","b5","b6","b7","b8"},
  {"c1","c2","c3","c4","c5","c6","c7","c8"},
  {"d1","d2","d3","d4","d5","d6","d7","d8"},
  {"e1","e2","e3","e4","e5","e6","e7","e8"},
  {"f1","f2","f3","f4","f5","f6","f7","f8"},
  {"g1","g2","g3","g4","g5","g6","g7","g8"},
  {"h1","h2","h3","h4","h5","h6","h7","h8"},
};

// ── Encoding tables: byte → {dx,dy}, {-99,-99} means invalid ─────────────────
struct Delta { int dx,dy; };
static const Delta INV={-99,-99};

static Delta mk_table(int pairs[][3], int n) { (void)n; return INV; }

// Build 256-element lookup from {byte,dx,dy} triples
static void fill(Delta t[256], int rows[][3], int n){
  for(int i=0;i<256;i++) t[i]=INV;
  for(int i=0;i<n;i++) t[rows[i][0]]={rows[i][1],rows[i][2]};
}

static Delta KING_ENC[256], QUEEN1[256], QUEEN2[256], QUEEN3[256];
static Delta ROOK1[256], ROOK2[256], ROOK3[256];
static Delta BISH1[256], BISH2[256], BISH3[256];
static Delta KNGT1[256], KNGT2[256], KNGT3[256];
static Delta PAWN[8][256]; // per-file pawn tables

static const uint8_t DEOBFUSCATE_2B[256]={
  0xA2,0x95,0x43,0xF5,0xC1,0x3D,0x4A,0x6C,0x53,0x83,0xCC,0x7C,0xFF,0xAE,0x68,0xAD,
  0xD1,0x92,0x8B,0x8D,0x35,0x81,0x5E,0x74,0x26,0x8E,0xAB,0xCA,0xFD,0x9A,0xF3,0xA0,
  0xA5,0x15,0xFC,0xB1,0x1E,0xED,0x30,0xEA,0x22,0xEB,0xA7,0xCD,0x4E,0x6F,0x2E,0x24,
  0x32,0x94,0x41,0x8C,0x6E,0x58,0x82,0x50,0xBB,0x02,0x8A,0xD8,0xFA,0x60,0xDE,0x52,
  0xBA,0x46,0xAC,0x29,0x9D,0xD7,0xDF,0x08,0x21,0x01,0x66,0xA3,0xF1,0x19,0x27,0xB5,
  0x91,0xD5,0x42,0x0E,0xB4,0x4C,0xD9,0x18,0x5F,0xBC,0x25,0xA6,0x96,0x04,0x56,0x6A,
  0xAA,0x33,0x1C,0x2B,0x73,0xF0,0xDD,0xA4,0x37,0xD3,0xC5,0x10,0xBF,0x5A,0x23,0x34,
  0x75,0x5B,0xB8,0x55,0xD2,0x6B,0x09,0x3A,0x57,0x12,0xB3,0x77,0x48,0x85,0x9B,0x0F,
  0x9E,0xC7,0xC8,0xA1,0x7F,0x7A,0xC0,0xBD,0x31,0x6D,0xF6,0x3E,0xC3,0x11,0x71,0xCE,
  0x7D,0xDA,0xA8,0x54,0x90,0x97,0x1F,0x44,0x40,0x16,0xC9,0xE3,0x2C,0xCB,0x84,0xEC,
  0x9F,0x3F,0x5C,0xE6,0x76,0x0B,0x3C,0x20,0xB7,0x36,0x00,0xDC,0xE7,0xF9,0x4F,0xF7,
  0xAF,0x06,0x07,0xE0,0x1A,0x0A,0xA9,0x4B,0x0C,0xD6,0x63,0x87,0x89,0x1D,0x13,0x1B,
  0xE4,0x70,0x05,0x47,0x67,0x7B,0x2F,0xEE,0xE2,0xE8,0x98,0x0D,0xEF,0xCF,0xC4,0xF4,
  0xFB,0xB0,0x17,0x99,0x64,0xF2,0xD4,0x2A,0x03,0x4D,0x78,0xC6,0xFE,0x65,0x86,0x88,
  0x79,0x45,0x3B,0xE5,0x49,0x8F,0x2D,0xB9,0xBE,0x62,0x93,0x14,0xE9,0xD0,0x38,0x9C,
  0xB2,0xC2,0x59,0x5D,0xB6,0x72,0x51,0xF8,0x28,0x7E,0x61,0x39,0xE1,0xDB,0x69,0x80,
};

static void init_tables(){
  int king[][3]={{0x49,0,1},{0x39,1,1},{0xD8,1,0},{0x5D,1,7},{0xC2,0,7},
                 {0xB1,7,7},{0xB2,7,0},{0x47,7,1},{0x76,2,0},{0xB5,-2,0}};
  fill(KING_ENC,king,10);

  int q1[][3]={{0xA5,0,1},{0xB8,0,2},{0xCB,0,3},{0x53,0,4},{0x7F,0,5},{0x6B,0,6},{0x8D,0,7},
               {0x79,1,0},{0xBE,2,0},{0xEB,3,0},{0x21,4,0},{0x99,5,0},{0xD2,6,0},{0x57,7,0},
               {0x4D,1,1},{0xB4,2,2},{0xBF,3,3},{0x62,4,4},{0xBD,5,5},{0x24,6,6},{0x96,7,7},
               {0xA7,1,7},{0x48,2,6},{0x28,3,5},{0x6E,4,4},{0x2F,5,3},{0x5A,6,2},{0x18,7,1}};
  fill(QUEEN1,q1,28);
  int q2[][3]={{0xE5,0,1},{0x94,0,2},{0x50,0,3},{0x11,0,4},{0xEA,0,5},{0x31,0,6},{0x01,0,7},
               {0x5C,1,0},{0x95,2,0},{0xCA,3,0},{0xD3,4,0},{0x1D,5,0},{0x7E,6,0},{0xEF,7,0},
               {0x44,1,1},{0x80,2,2},{0xA0,3,3},{0x1F,4,4},{0x83,5,5},{0x00,6,6},{0x4B,7,7},
               {0x67,1,7},{0x20,2,6},{0x5B,3,5},{0x2A,4,4},{0x92,5,3},{0xB6,6,2},{0x60,7,1}};
  fill(QUEEN2,q2,28);
  int q3[][3]={{0x1A,0,1},{0x42,0,2},{0x0F,0,3},{0x0D,0,4},{0xB0,0,5},{0xD1,0,6},{0x23,0,7},
               {0xF0,1,0},{0x7A,2,0},{0x54,3,0},{0x4F,4,0},{0xF4,5,0},{0xA8,6,0},{0x72,7,0},
               {0xE7,1,1},{0x40,2,2},{0x38,3,3},{0x59,4,4},{0x87,5,5},{0xE8,6,6},{0x6C,7,7},
               {0x86,1,7},{0x04,2,6},{0xF1,3,5},{0x8C,4,4},{0xCE,5,3},{0x6A,6,2},{0xDB,7,1}};
  fill(QUEEN3,q3,28);

  int r1[][3]={{0x4E,0,1},{0xF8,0,2},{0x43,0,3},{0xD7,0,4},{0x63,0,5},{0x9C,0,6},{0xE6,0,7},
               {0x2E,1,0},{0xC6,2,0},{0x26,3,0},{0x88,4,0},{0x30,5,0},{0x61,6,0},{0x6F,7,0}};
  fill(ROOK1,r1,14);
  int r2[][3]={{0x14,0,1},{0xA9,0,2},{0x68,0,3},{0xEE,0,4},{0xFB,0,5},{0x77,0,6},{0xE2,0,7},
               {0xA6,1,0},{0x05,2,0},{0x8B,3,0},{0xA1,4,0},{0x98,5,0},{0x32,6,0},{0x52,7,0}};
  fill(ROOK2,r2,14);
  int r3[][3]={{0x81,0,1},{0x82,0,2},{0x9A,0,3},{0x1B,0,4},{0x9D,0,5},{0x0A,0,6},{0x2B,0,7},
               {0x8F,1,0},{0xCD,2,0},{0xED,3,0},{0x10,4,0},{0x74,5,0},{0x69,6,0},{0xD6,7,0}};
  fill(ROOK3,r3,14);

  int b1[][3]={{0x02,1,1},{0x97,2,2},{0xE1,3,3},{0x41,4,4},{0xC3,5,5},{0x7C,6,6},{0xE4,7,7},
               {0x06,1,7},{0xB7,2,6},{0x55,3,5},{0xD9,4,4},{0x2C,5,3},{0xAE,6,2},{0x37,7,1}};
  fill(BISH1,b1,14);
  int b2[][3]={{0xF6,1,1},{0x3F,2,2},{0x08,3,3},{0x93,4,4},{0x73,5,5},{0x5E,6,6},{0x78,7,7},
               {0x35,1,7},{0xF2,2,6},{0x6D,3,5},{0x71,4,4},{0xA2,5,3},{0xF3,6,2},{0x16,7,1}};
  fill(BISH2,b2,14);
  int b3[][3]={{0x51,1,1},{0xB9,2,2},{0x45,3,3},{0x3B,4,4},{0x56,5,5},{0x91,6,6},{0xFD,7,7},
               {0xAB,1,7},{0x66,2,6},{0x3E,3,5},{0x46,4,4},{0xB3,5,3},{0xFC,6,2},{0xC8,7,1}};
  fill(BISH3,b3,14);

  int n1[][3]={{0x58,2,1},{0x3D,1,2},{0xFA,-1,2},{0xE9,-2,1},{0xBA,-2,-1},{0xD4,-1,-2},{0xDD,1,-2},{0x4A,2,-1}};
  fill(KNGT1,n1,8);
  int n2[][3]={{0xC4,2,1},{0x0E,1,2},{0xFE,-1,2},{0x5F,-2,1},{0x75,-2,-1},{0x07,-1,-2},{0x89,1,-2},{0x34,2,-1}};
  fill(KNGT2,n2,8);
  int n3[][3]={{0x9B,2,1},{0xC0,1,2},{0xE3,-1,2},{0xA3,-2,1},{0xAC,-2,-1},{0xC9,-1,-2},{0xEC,1,-2},{0x27,2,-1}};
  fill(KNGT3,n3,8);

  // Pawn tables [file][256]: dy always +1 or +2 for white; caller flips for black
  int pa[][3]={{0x2D,0,1},{0xC1,0,2},{0x8E,1,1},{0xF5,-1,1}};  fill(PAWN[0],pa,4);
  int pb[][3]={{0x64,0,1},{0x17,0,2},{0x70,1,1},{0xA4,-1,1}};  fill(PAWN[1],pb,4);
  int pc[][3]={{0x7B,0,1},{0xDA,0,2},{0xE0,1,1},{0x85,-1,1}};  fill(PAWN[2],pc,4);
  int pd[][3]={{0xC5,0,1},{0x0B,0,2},{0x90,1,1},{0xF9,-1,1}};  fill(PAWN[3],pd,4);
  int pe[][3]={{0x84,0,1},{0xFF,0,2},{0x15,1,1},{0x36,-1,1}};  fill(PAWN[4],pe,4);
  int pf[][3]={{0x09,0,1},{0x9E,0,2},{0x7D,1,1},{0xDE,-1,1}};  fill(PAWN[5],pf,4);
  int pg[][3]={{0xBB,0,1},{0xDF,0,2},{0xBC,1,1},{0x3A,-1,1}};  fill(PAWN[6],pg,4);
  int ph[][3]={{0x12,0,1},{0x33,0,2},{0x13,1,1},{0x19,-1,1}};  fill(PAWN[7],ph,4);
}

// ── Board state ───────────────────────────────────────────────────────────────
struct Square { int type=EMPTY; int nr=-1; };
struct GameState {
  Square board[8][8];
  int plist[13][8][2]; // [type][nr]={file,rank}, -1 = off board
  bool white_to_move=true;
  int move_number=1;
};

static void set_plist(GameState& g, int type, int nr, int f, int r){
  g.plist[type][nr][0]=f; g.plist[type][nr][1]=r;
}
static void clear_plist(GameState& g, int type, int nr){
  g.plist[type][nr][0]=-1; g.plist[type][nr][1]=-1;
}

static void init_standard(GameState& g){
  memset(&g.board,0,sizeof(g.board));
  for(int t=0;t<13;t++) for(int n=0;n<8;n++){g.plist[t][n][0]=-1;g.plist[t][n][1]=-1;}
  g.white_to_move=true; g.move_number=1;

  // Rank 1 (r=0) white pieces
  auto sq=[&](int f,int r,int t,int n){g.board[f][r]={t,n};set_plist(g,t,n,f,r);};
  sq(0,0,W_ROOK,0); sq(1,0,W_KNIGHT,0); sq(2,0,W_BISHOP,0); sq(3,0,W_QUEEN,0);
  sq(4,0,W_KING,0); sq(5,0,W_BISHOP,1); sq(6,0,W_KNIGHT,1); sq(7,0,W_ROOK,1);
  for(int f=0;f<8;f++) sq(f,1,W_PAWN,f);
  // Rank 8 (r=7) black pieces
  sq(0,7,B_ROOK,0); sq(1,7,B_KNIGHT,0); sq(2,7,B_BISHOP,0); sq(3,7,B_QUEEN,0);
  sq(4,7,B_KING,0); sq(5,7,B_BISHOP,1); sq(6,7,B_KNIGHT,1); sq(7,7,B_ROOK,1);
  for(int f=0;f<8;f++) sq(f,6,B_PAWN,f);
}

// ── decrease_piece_nr: remove piece type/nr, shift higher ones down ───────────
static void decrease_piece_nr(GameState& g, int ptype, int nr){
  for(int n=nr;n<7;n++){
    g.plist[ptype][n][0]=g.plist[ptype][n+1][0];
    g.plist[ptype][n][1]=g.plist[ptype][n+1][1];
  }
  g.plist[ptype][7][0]=-1; g.plist[ptype][7][1]=-1;
  // update board: all pieces of same type with nr > removed nr get nr-1
  for(int f=0;f<8;f++) for(int r=0;r<8;r++){
    if(g.board[f][r].type==ptype && g.board[f][r].nr>nr)
      g.board[f][r].nr--;
  }
}

// ── Check detection ───────────────────────────────────────────────────────────
static bool isAttackedBy(const GameState& g, int tf, int tr, bool by_white){
  int wp=by_white?W_PAWN:B_PAWN, pd=by_white?-1:1; // pawn direction from attacker
  for(int df:{-1,1}){int af=tf+df,ar=tr+pd;if(af>=0&&af<8&&ar>=0&&ar<8&&g.board[af][ar].type==wp)return true;}
  int wn=by_white?W_KNIGHT:B_KNIGHT;
  int km[8][2]={{2,1},{2,-1},{-2,1},{-2,-1},{1,2},{1,-2},{-1,2},{-1,-2}};
  for(auto&m:km){int af=tf+m[0],ar=tr+m[1];if(af>=0&&af<8&&ar>=0&&ar<8&&g.board[af][ar].type==wn)return true;}
  int wb=by_white?W_BISHOP:B_BISHOP, wq=by_white?W_QUEEN:B_QUEEN;
  for(int df:{-1,1}) for(int dr:{-1,1}){
    int f=tf+df,r=tr+dr;
    while(f>=0&&f<8&&r>=0&&r<8){
      if(g.board[f][r].type!=EMPTY){if(g.board[f][r].type==wb||g.board[f][r].type==wq)return true;break;}
      f+=df;r+=dr;
    }
  }
  int wr=by_white?W_ROOK:B_ROOK;
  int dirs[4][2]={{0,1},{0,-1},{1,0},{-1,0}};
  for(auto&d:dirs){
    int f=tf+d[0],r=tr+d[1];
    while(f>=0&&f<8&&r>=0&&r<8){
      if(g.board[f][r].type!=EMPTY){if(g.board[f][r].type==wr||g.board[f][r].type==wq)return true;break;}
      f+=d[0];r+=d[1];
    }
  }
  int wk=by_white?W_KING:B_KING;
  for(int df=-1;df<=1;df++) for(int dr=-1;dr<=1;dr++){
    if(!df&&!dr)continue;
    int f=tf+df,r=tr+dr;
    if(f>=0&&f<8&&r>=0&&r<8&&g.board[f][r].type==wk)return true;
  }
  return false;
}

static bool inCheck(const GameState& g, bool white_king){
  int kt=white_king?W_KING:B_KING;
  int kf=g.plist[kt][0][0], kr=g.plist[kt][0][1];
  if(kf<0) return false;
  return isAttackedBy(g,kf,kr,!white_king);
}

// ── Can piece at (ff,fr) reach (tf,tr)? (no pin check) ───────────────────────
static bool canReach(const GameState& g, int ptype, int ff, int fr, int tf, int tr){
  int df=tf-ff, dr=tr-fr;
  bool isQ=(ptype==W_QUEEN||ptype==B_QUEEN);
  bool isR=(ptype==W_ROOK||ptype==B_ROOK);
  bool isB=(ptype==W_BISHOP||ptype==B_BISHOP);
  bool isN=(ptype==W_KNIGHT||ptype==B_KNIGHT);
  if(isN){
    int km[8][2]={{2,1},{2,-1},{-2,1},{-2,-1},{1,2},{1,-2},{-1,2},{-1,-2}};
    for(auto&m:km) if(m[0]==df&&m[1]==dr) return true;
    return false;
  }
  bool straight=(df==0||dr==0);
  bool diagonal=(df!=0&&dr!=0&&std::abs(df)==std::abs(dr));
  if(isR&&!straight) return false;
  if(isB&&!diagonal) return false;
  if(isQ&&!straight&&!diagonal) return false;
  int sf=(df==0)?0:(df>0?1:-1), sr=(dr==0)?0:(dr>0?1:-1);
  int f=ff+sf, r=fr+sr;
  while(f!=tf||r!=tr){if(g.board[f][r].type!=EMPTY)return false;f+=sf;r+=sr;}
  return true;
}

// ── Checkmate detection ────────────────────────────────────────────────────────
// Returns true if the side whose king is in check has no legal move.
static bool isCheckmate(const GameState& g, bool white_king){
  // Pieces belonging to the side that is in check
  static const int WP[]={W_QUEEN,W_KNIGHT,W_BISHOP,W_ROOK,W_KING,W_PAWN};
  static const int BP[]={B_QUEEN,B_KNIGHT,B_BISHOP,B_ROOK,B_KING,B_PAWN};
  const int* own=white_king?WP:BP;
  bool is_own[13]={};
  for(int i=0;i<6;i++) is_own[own[i]]=true;

  // Try moving piece (ptype,pnr) from (sf,sr) to (tf,tr); return true if king escapes
  auto trymv=[&](int ptype,int pnr,int sf,int sr,int tf,int tr)->bool{
    GameState ng=g;
    if(ng.board[tf][tr].type!=EMPTY){
      int ct=ng.board[tf][tr].type,cn=ng.board[tf][tr].nr;
      ng.plist[ct][cn][0]=ng.plist[ct][cn][1]=-1;
    }
    ng.board[tf][tr]={ptype,pnr};
    ng.board[sf][sr]={EMPTY,-1};
    ng.plist[ptype][pnr][0]=tf; ng.plist[ptype][pnr][1]=tr;
    return !inCheck(ng,white_king);
  };

  int pdr=white_king?1:-1; // pawn advance direction for the side in check
  static const int dirs8[][2]={{1,0},{-1,0},{0,1},{0,-1},{1,1},{1,-1},{-1,1},{-1,-1}};
  static const int km[][2]={{2,1},{2,-1},{-2,1},{-2,-1},{1,2},{1,-2},{-1,2},{-1,-2}};

  for(int i=0;i<6;i++){
    int pt=own[i];
    for(int nr=0;nr<8;nr++){
      int sf=g.plist[pt][nr][0],sr=g.plist[pt][nr][1];
      if(sf<0) continue;
      if(pt==W_KING||pt==B_KING){
        for(auto&d:dirs8){int tf=sf+d[0],tr=sr+d[1];if(tf<0||tf>7||tr<0||tr>7)continue;if(is_own[g.board[tf][tr].type])continue;if(trymv(pt,nr,sf,sr,tf,tr))return false;}
      } else if(pt==W_KNIGHT||pt==B_KNIGHT){
        for(auto&m:km){int tf=sf+m[0],tr=sr+m[1];if(tf<0||tf>7||tr<0||tr>7)continue;if(is_own[g.board[tf][tr].type])continue;if(trymv(pt,nr,sf,sr,tf,tr))return false;}
      } else if(pt==W_PAWN||pt==B_PAWN){
        // Forward
        {int tf=sf,tr=sr+pdr;if(tr>=0&&tr<8&&g.board[tf][tr].type==EMPTY&&trymv(pt,nr,sf,sr,tf,tr))return false;}
        // Double from start rank
        {int str=white_king?1:6;if(sr==str){int tf=sf,tr=sr+2*pdr;if(g.board[sf][sr+pdr].type==EMPTY&&g.board[tf][tr].type==EMPTY&&trymv(pt,nr,sf,sr,tf,tr))return false;}}
        // Captures
        for(int df:{-1,1}){int tf=sf+df,tr=sr+pdr;if(tf>=0&&tf<8&&tr>=0&&tr<8&&g.board[tf][tr].type!=EMPTY&&!is_own[g.board[tf][tr].type]&&trymv(pt,nr,sf,sr,tf,tr))return false;}
      } else {
        bool str=(pt==W_ROOK||pt==B_ROOK||pt==W_QUEEN||pt==B_QUEEN);
        bool dia=(pt==W_BISHOP||pt==B_BISHOP||pt==W_QUEEN||pt==B_QUEEN);
        for(int d=0;d<8;d++){
          if(d<4&&!str) continue;
          if(d>=4&&!dia) continue;
          for(int tf=sf+dirs8[d][0],tr=sr+dirs8[d][1];tf>=0&&tf<8&&tr>=0&&tr<8;tf+=dirs8[d][0],tr+=dirs8[d][1]){
            if(is_own[g.board[tf][tr].type]) break;
            if(trymv(pt,nr,sf,sr,tf,tr)) return false;
            if(g.board[tf][tr].type!=EMPTY) break;
          }
        }
      }
    }
  }
  return true;
}

// ── SAN generation ────────────────────────────────────────────────────────────
static char pieceLetter(int t){
  if(t==W_QUEEN||t==B_QUEEN)  return 'Q';
  if(t==W_ROOK||t==B_ROOK)   return 'R';
  if(t==W_BISHOP||t==B_BISHOP)return 'B';
  if(t==W_KNIGHT||t==B_KNIGHT)return 'N';
  if(t==W_KING||t==B_KING)   return 'K';
  return 0;
}
static bool isWhitePiece(int t){return t==W_QUEEN||t==W_KNIGHT||t==W_BISHOP||t==W_ROOK||t==W_KING||t==W_PAWN;}

// Build SAN from move info. state = AFTER the move has been applied.
static std::string makeSAN(const GameState& before, const GameState& after,
                            int ff, int fr, int tf, int tr,
                            int ptype, bool is_capture, int promo, bool castle_short, bool castle_long){
  if(castle_short){ bool ch=inCheck(after,!before.white_to_move); return ch?(isCheckmate(after,!before.white_to_move)?"O-O#":"O-O+"):"O-O"; }
  if(castle_long) { bool ch=inCheck(after,!before.white_to_move); return ch?(isCheckmate(after,!before.white_to_move)?"O-O-O#":"O-O-O+"):"O-O-O"; }

  std::string san;
  char pl=pieceLetter(ptype);
  bool isPawn=(pl==0);

  if(!isPawn){ san+=pl; }

  // Disambiguation for non-pawn, non-king pieces
  if(!isPawn && pl!='K'){
    bool need_file=false, need_rank=false;
    int same_type=(before.white_to_move ? (isWhitePiece(ptype)?ptype:0) : (!isWhitePiece(ptype)?ptype:0));
    for(int n=0;n<8;n++){
      int f=before.plist[ptype][n][0], r=before.plist[ptype][n][1];
      if(f<0) continue;
      if(f==ff&&r==fr) continue;
      if(canReach(before,ptype,f,r,tf,tr)){
        if(f==ff) need_rank=true; else need_file=true;
      }
    }
    if(need_file) san+=(char)('a'+ff);
    if(need_rank) san+=(char)('1'+fr);
  }

  if(is_capture){
    if(isPawn) san+=(char)('a'+ff);
    san+='x';
  }
  san+=(char)('a'+tf);
  san+=(char)('1'+tr);

  if(promo>=0){
    const char* pp[]={"q","r","b","n"};
    san+='='; san+=std::toupper(pp[promo][0]);
  }

  if(inCheck(after,!before.white_to_move)){
    san+=isCheckmate(after,!before.white_to_move)?'#':'+';
  }
  return san;
}

// ── Apply move (one-byte) ─────────────────────────────────────────────────────
struct MoveResult { int ff,fr,tf,tr; bool capture,castle_short,castle_long; int promo; };

static MoveResult apply_move(GameState& g, int ptype, int piece_nr, const Delta* table, uint8_t tkn, bool pawn_flip){
  int ff=g.plist[ptype][piece_nr][0];
  int fr=g.plist[ptype][piece_nr][1];
  Delta d=table[tkn];
  int dx=d.dx, dy=d.dy;
  if(pawn_flip){dx=-dx;dy=-dy;}
  int tf=((ff+dx)%8+8)%8;
  int tr=((fr+dy)%8+8)%8;

  bool cap=false;
  int tgt=g.board[tf][tr].type, tnr=g.board[tf][tr].nr;
  if(tgt!=EMPTY && tgt!=W_KING && tgt!=B_KING && tgt!=W_PAWN && tgt!=B_PAWN){
    decrease_piece_nr(g,tgt,tnr); cap=true;
  } else if(tgt!=EMPTY) cap=true;

  // En passant: pawn captures diagonally to empty square — remove the passed pawn
  bool is_pawn=(ptype==W_PAWN||ptype==B_PAWN);
  if(is_pawn && dx!=0 && tgt==EMPTY){
    cap=true;
    g.board[tf][fr]={EMPTY,-1}; // captured pawn is on the destination file, origin rank
  }

  g.board[ff][fr]={EMPTY,-1};
  g.board[tf][tr]={ptype,piece_nr};
  g.plist[ptype][piece_nr][0]=tf; g.plist[ptype][piece_nr][1]=tr;

  bool cs=false,cl=false;
  if(ptype==W_KING&&tkn==0x76){cs=true;
    if(g.board[7][0].type!=EMPTY){int rn=g.board[7][0].nr;g.board[7][0]={EMPTY,-1};g.board[5][0]={W_ROOK,rn};g.plist[W_ROOK][rn][0]=5;g.plist[W_ROOK][rn][1]=0;}
  }
  if(ptype==B_KING&&tkn==0x76){cs=true;
    if(g.board[7][7].type!=EMPTY){int rn=g.board[7][7].nr;g.board[7][7]={EMPTY,-1};g.board[5][7]={B_ROOK,rn};g.plist[B_ROOK][rn][0]=5;g.plist[B_ROOK][rn][1]=7;}
  }
  if(ptype==W_KING&&tkn==0xB5){cl=true;
    if(g.board[0][0].type!=EMPTY){int rn=g.board[0][0].nr;g.board[0][0]={EMPTY,-1};g.board[3][0]={W_ROOK,rn};g.plist[W_ROOK][rn][0]=3;g.plist[W_ROOK][rn][1]=0;}
  }
  if(ptype==B_KING&&tkn==0xB5){cl=true;
    if(g.board[0][7].type!=EMPTY){int rn=g.board[0][7].nr;g.board[0][7]={EMPTY,-1};g.board[3][7]={B_ROOK,rn};g.plist[B_ROOK][rn][0]=3;g.plist[B_ROOK][rn][1]=7;}
  }
  return {ff,fr,tf,tr,cap,cs,cl,-1};
}

static MoveResult apply_2b_move(GameState& g, int ff, int fr, int tf, int tr, int promo_code){
  int ptype=g.board[ff][fr].type, pnr=g.board[ff][fr].nr;
  bool cap=false;
  int tgt=g.board[tf][tr].type, tnr=g.board[tf][tr].nr;
  if(tgt!=EMPTY && tgt!=W_KING && tgt!=B_KING && tgt!=W_PAWN && tgt!=B_PAWN){
    decrease_piece_nr(g,tgt,tnr); cap=true;
  } else if(tgt!=EMPTY) cap=true;

  int promoted_type=-1;
  const int WP_TO[]={W_QUEEN,W_ROOK,W_BISHOP,W_KNIGHT};
  const int BP_TO[]={B_QUEEN,B_ROOK,B_BISHOP,B_KNIGHT};
  if((ptype==W_PAWN&&tr==7)||(ptype==B_PAWN&&tr==0)){
    promoted_type=(ptype==W_PAWN)?WP_TO[promo_code]:BP_TO[promo_code];
    // find free slot
    int slot=0; while(slot<8&&g.plist[promoted_type][slot][0]>=0)slot++;
    g.board[ff][fr]={EMPTY,-1};
    g.board[tf][tr]={promoted_type,slot};
    g.plist[ptype][pnr][0]=-1; g.plist[ptype][pnr][1]=-1;
    g.plist[promoted_type][slot][0]=tf; g.plist[promoted_type][slot][1]=tr;
  } else {
    g.board[ff][fr]={EMPTY,-1};
    g.board[tf][tr]={ptype,pnr};
    g.plist[ptype][pnr][0]=tf; g.plist[ptype][pnr][1]=tr;
  }
  return {ff,fr,tf,tr,cap,false,false,promo_code};
}

// ── Decode piece locations from bitstream (custom start position) ─────────────
static void decode_piece_locations(const std::string& bits, GameState& g){
  int s=0,b=0;
  while(s<(int)bits.size()&&b<64){
    if(bits[s]=='0'){s++;b++;continue;}
    if((int)bits.size()-s<5) break;
    std::string p=bits.substr(s,5);
    auto [f,r]=std::make_pair(ABS_TO_XY[b][0],ABS_TO_XY[b][1]);
    int t=EMPTY,n=0;
    if(p=="10001"){t=W_KING;n=0;}
    else if(p=="10010"){for(n=0;n<8&&g.plist[W_QUEEN][n][0]>=0;n++);t=W_QUEEN;}
    else if(p=="10011"){for(n=0;n<8&&g.plist[W_KNIGHT][n][0]>=0;n++);t=W_KNIGHT;}
    else if(p=="10100"){for(n=0;n<8&&g.plist[W_BISHOP][n][0]>=0;n++);t=W_BISHOP;}
    else if(p=="10101"){for(n=0;n<8&&g.plist[W_ROOK][n][0]>=0;n++);t=W_ROOK;}
    else if(p=="10110"){for(n=0;n<8&&g.plist[W_PAWN][n][0]>=0;n++);t=W_PAWN;}
    else if(p=="11001"){t=B_KING;n=0;}
    else if(p=="11010"){for(n=0;n<8&&g.plist[B_QUEEN][n][0]>=0;n++);t=B_QUEEN;}
    else if(p=="11011"){for(n=0;n<8&&g.plist[B_KNIGHT][n][0]>=0;n++);t=B_KNIGHT;}
    else if(p=="11100"){for(n=0;n<8&&g.plist[B_BISHOP][n][0]>=0;n++);t=B_BISHOP;}
    else if(p=="11101"){for(n=0;n<8&&g.plist[B_ROOK][n][0]>=0;n++);t=B_ROOK;}
    else if(p=="11110"){for(n=0;n<8&&g.plist[B_PAWN][n][0]>=0;n++);t=B_PAWN;}
    if(t!=EMPTY){g.board[f][r]={t,n};g.plist[t][n][0]=f;g.plist[t][n][1]=r;}
    s+=5;b++;
  }
}

static bool decode_start_position(const std::vector<uint8_t>& cbg, uint32_t offset, GameState& g){
  if(offset+32>(uint32_t)cbg.size()) return false;
  uint8_t ep_byte=cbg[offset+5];
  bool black_to_move=(ep_byte>>4)&1;
  uint8_t castle=cbg[offset+6];
  int move_no=cbg[offset+7];

  memset(&g.board,0,sizeof(g.board));
  for(int t=0;t<13;t++) for(int n=0;n<8;n++){g.plist[t][n][0]=-1;g.plist[t][n][1]=-1;}

  std::string bits;
  for(int i=8;i<32;i++){
    for(int b=7;b>=0;b--) bits+=(char)('0'+((cbg[offset+i]>>b)&1));
  }
  decode_piece_locations(bits,g);
  g.white_to_move=!black_to_move;
  g.move_number=(move_no>0)?move_no:1;
  return true;
}

// Preserve arbitrary starting positions in converted PGN (the desktop converter
// emitted SetUp without FEN). Castling/EP bits follow the upstream CBH decoder.
static std::string start_fen(const GameState& g, uint8_t castle, uint8_t ep){
  const char pieces[]=" QNBRqnbrKkPp";
  std::ostringstream out;
  for(int r=7;r>=0;r--){
    int empty=0;
    for(int f=0;f<8;f++){
      int t=g.board[f][r].type;
      if(t==EMPTY){empty++;continue;}
      if(empty){out<<empty;empty=0;}
      out<<pieces[t];
    }
    if(empty)out<<empty;
    if(r)out<<'/';
  }
  out<<(g.white_to_move?" w ":" b ");
  std::string rights;
  if(castle&2)rights+='K';if(castle&1)rights+='Q';
  if(castle&8)rights+='k';if(castle&4)rights+='q';
  out<<(rights.empty()?"-":rights)<<' ';
  if(ep>=1&&ep<=8)out<<char('a'+ep-1)<<(g.white_to_move?'6':'3');else out<<'-';
  out<<" 0 "<<g.move_number;
  return out.str();
}

// ── CBA annotation support ────────────────────────────────────────────────────
struct Annotation { int type; std::vector<uint8_t> payload; };
using AnnotMap = std::map<int, std::vector<Annotation>>;

static std::string cba_sq(uint8_t b){ // 1=a1..64=h8 column-major
    if(b<1||b>64) return "";
    int i=b-1; char s[3]={(char)('a'+i/8),(char)('1'+i%8),0}; return s;
}
static char cba_col(uint8_t c){ return c==3?'Y':c==4?'R':'G'; }

static AnnotMap parse_cba(const std::vector<uint8_t>& cba, uint32_t off){
    AnnotMap r;
    if(cba.empty()||off==0||off+14>(uint32_t)cba.size()) return r;
    uint32_t total=((uint32_t)cba[off+10]<<24)|((uint32_t)cba[off+11]<<16)|
                   ((uint32_t)cba[off+12]<<8)|cba[off+13];
    if(total<14) return r;
    uint32_t end=off+total; if(end>(uint32_t)cba.size()) end=(uint32_t)cba.size();
    uint32_t p=off+14;
    while(p+6<=end){
        int32_t mv=(int32_t)(((uint32_t)cba[p]<<16)|((uint32_t)cba[p+1]<<8)|cba[p+2]);
        if(mv&0x800000) mv|=0xFF000000;
        uint8_t tp=cba[p+3];
        uint16_t len=((uint16_t)cba[p+4]<<8)|cba[p+5]; // big-endian (empirically confirmed)
        if(len<6||p+(uint32_t)len>end) break;
        Annotation a; a.type=tp;
        if(len>6) a.payload=std::vector<uint8_t>(cba.begin()+p+6,cba.begin()+p+len);
        r[(int)mv].push_back(a);
        p+=len;
    }
    return r;
}

static std::string emit_annots(const AnnotMap& am, int pos, bool pre){
    auto it=am.find(pos); if(it==am.end()) return "";
    std::string nag_out, text_out, arrow_out;
    for(const auto& ann:it->second){
        bool is_pre=(ann.type==0x82);
        if(pre!=is_pre) continue;
        if(ann.type==0x02||ann.type==0x82){
            if(ann.payload.size()>=3){
                std::string t;
                for(size_t i=2;i<ann.payload.size();i++){
                    uint8_t c=ann.payload[i]; if(!c)break;
                    if(c==0x9E) t+='#';
                    else if(c==0xBD) t+="1/2";
                    else if(c==0xA2) t+='K';
                    else if(c==0xA3) t+='Q';
                    else if(c==0xA4) t+='N';
                    else if(c==0xA5) t+='B';
                    else if(c==0xA6) t+='R';
                    else if(c=='{') t+='[';
                    else if(c=='}') t+=']';
                    else if(c>=' '&&c<0x7F) t+=(char)c;
                    else t+=' ';
                }
                while(!t.empty()&&t.back()==' ') t.pop_back();
                if(!t.empty()) text_out+=" {"+t+"}";
            }
        } else if(ann.type==0x03){
            static const char* ms[]={"","$1","$2","$3","$4","$5","$6","","$8",""};
            if(!ann.payload.empty()&&ann.payload[0]>0&&ann.payload[0]<9){
                nag_out+=' '; nag_out+=ms[ann.payload[0]];
            }
            if(ann.payload.size()>=2&&ann.payload[1]){
                // second byte is the evaluation NAG number; 0x0B is CB's code for $11 (equal)
                int nag=(ann.payload[1]==0x0B)?11:(int)ann.payload[1];
                nag_out+=' '; nag_out+='$'; nag_out+=std::to_string(nag);
            }
            if(ann.payload.size()>=3&&ann.payload[2]){
                // third byte is an additional editorial NAG (e.g. 0x8E=$142=only move)
                nag_out+=' '; nag_out+='$'; nag_out+=std::to_string((int)ann.payload[2]);
            }
        } else if(ann.type==0x04&&!ann.payload.empty()){
            std::string csl;
            for(size_t i=0;i+1<ann.payload.size();i+=2){
                std::string s=cba_sq(ann.payload[i+1]);
                if(!s.empty()){ if(!csl.empty())csl+=','; csl+=cba_col(ann.payload[i]); csl+=s; }
            }
            if(!csl.empty()) arrow_out+=" {[%csl "+csl+"]}";
        } else if(ann.type==0x05&&!ann.payload.empty()){
            std::string cal;
            for(size_t i=0;i+2<ann.payload.size();i+=3){
                std::string f=cba_sq(ann.payload[i+1]),t=cba_sq(ann.payload[i+2]);
                if(!f.empty()&&!t.empty()){ if(!cal.empty())cal+=','; cal+=cba_col(ann.payload[i]); cal+=f; cal+=t; }
            }
            if(!cal.empty()) arrow_out+=" {[%cal "+cal+"]}";
        }
    }
    // PGN order: NAG first, then comment text, then arrows
    return nag_out + text_out + arrow_out;
}

// ── Move tree ─────────────────────────────────────────────────────────────────
// Each node stores the SAN of the move that led to it, plus children where
// children[0] is the mainline continuation and children[1..] are alternatives.
// This mirrors python-chess add_variation() semantics: first call → mainline.
struct TNode {
  std::string san;
  int move_pos=0;
  bool before_white=true;
  int move_number=1;
  std::vector<int> children;
};

// In PGN, alternatives to move M appear AFTER M:  prev M ( alt1 ) ( alt2 ) M_next
// We carry parent_alts one step forward so they're emitted after the current node's san.
static void render_line(int idx, const std::vector<TNode>& nodes,
                        std::ostringstream& out, bool force_num,
                        const AnnotMap& annots,
                        std::vector<int> parent_alts={}){
  bool after_var=force_num;
  bool leading=true; // suppress the initial space at start of a variation
  while(idx>=0){
    const TNode& n=nodes[idx];
    // Pre-move annotation (type 0x82)
    std::string pre=emit_annots(annots,n.move_pos-1,true);
    if(leading){
      // Right after '(' — no leading space; strip it from pre-comment if any
      if(!pre.empty()){ out<<pre.substr(1)<<' '; } // "{comment} " (no leading space, trailing space)
      // else: nothing — move number follows immediately after '('
      leading=false;
    } else {
      if(!pre.empty()) out<<pre<<' '; // " {comment} "
      else             out<<' ';      // " "
    }
    // Move number
    bool show_num=n.before_white||after_var;
    if(show_num){ out<<n.move_number; if(n.before_white)out<<'.'; else out<<"..."; out<<' '; }
    out<<n.san;
    // Post-move annotations (NAG, comment, CSL, CAL)
    out<<emit_annots(annots,n.move_pos-1,false);
    // Alternatives to THIS node (carried from parent's children[1..])
    after_var=false;
    for(int alt:parent_alts){
      out<<" (";
      render_line(alt,nodes,out,true,annots);
      out<<")";
      after_var=true;
    }
    // Carry alternatives to the next move forward; advance to mainline
    parent_alts.assign(n.children.begin()+std::min(1,(int)n.children.size()),n.children.end());
    idx=n.children.empty()?-1:n.children[0];
  }
  // Flush trailing alternatives (game ends before mainline is exhausted)
  for(int alt:parent_alts){
    out<<" (";
    render_line(alt,nodes,out,true,annots);
    out<<")";
  }
}

// ── Main game decoder ─────────────────────────────────────────────────────────
// Builds a move tree from the CBG byte stream, then renders it.
// The first variation at any node becomes its mainline (children[0]), matching
// python-chess add_variation() semantics — no special-case swap logic needed.
static std::string decode_game(const std::vector<uint8_t>& cbg,
                                uint32_t moves_start, uint32_t game_end,
                                GameState init_state,
                                const AnnotMap& annots=AnnotMap()){
  // --- Build phase ---
  std::vector<TNode> nodes;
  nodes.reserve(512);
  nodes.push_back(TNode{});  // root (dummy)
  int current=0;

  struct StackEntry { int node_idx; GameState g; };
  std::vector<StackEntry> stk;

  GameState g=init_state;
  int processed=0;
  int move_pos=0;

  for(uint32_t idx=moves_start; idx<game_end; ){
    uint8_t raw=cbg[idx];
    uint8_t tkn=(uint8_t)(((int)raw-processed+256)%256);
    bool is_special=(tkn==0x9F||tkn==0x29||tkn==0xDC||tkn==0x0C);
    if(!is_special) processed=(processed+1)%256;

    if(tkn==0x9F){ idx++; continue; }

    if(tkn==0x0C){
      if(idx+1>=game_end) break;  // game terminator
      // END_VAR: restore tree position and board state (processed stays global)
      if(!stk.empty()){
        current=stk.back().node_idx;
        g=stk.back().g;
        stk.pop_back();
      }
      idx++; continue;
    }

    if(tkn==0xDC){
      // START_VAR: push current position WITHOUT advancing it.
      // On the next move, add_child(current) will make it children[0] if first,
      // or children[1..] if subsequent — exactly like add_variation().
      stk.push_back({current,g});
      idx++; continue;
    }

    if(tkn==0xAA){
      TNode nn; nn.san="--"; nn.move_pos=++move_pos;
      nn.before_white=g.white_to_move; nn.move_number=g.move_number;
      int ni=(int)nodes.size(); nodes.push_back(nn);
      nodes[current].children.push_back(ni); current=ni;
      if(!g.white_to_move) g.move_number++;
      g.white_to_move=!g.white_to_move;
      idx++; continue;
    }

    if(tkn==0x29){
      if(idx+2>=game_end) break;
      int i1=((int)cbg[idx+1]-processed+256)%256;
      int i2=((int)cbg[idx+2]-processed+256)%256;
      uint8_t b0=DEOBFUSCATE_2B[i1], b1=DEOBFUSCATE_2B[i2];
      uint16_t m2b=((uint16_t)b0<<8)|b1;
      int src=m2b&0x3F, dst=(m2b>>6)&0x3F, promo=(m2b>>12)&0x3;
      int ff=ABS_TO_XY[src][0],fr_=ABS_TO_XY[src][1];
      int tf=ABS_TO_XY[dst][0],tr=ABS_TO_XY[dst][1];
      if(ff>=0&&ff<8&&fr_>=0&&fr_<8&&tf>=0&&tf<8&&tr>=0&&tr<8&&g.board[ff][fr_].type!=EMPTY){
        int ptype=g.board[ff][fr_].type;
        GameState before=g;
        MoveResult mr=apply_2b_move(g,ff,fr_,tf,tr,promo);
        bool is_pawn=(ptype==W_PAWN||ptype==B_PAWN);
        int promo_out=(is_pawn&&((ptype==W_PAWN&&tr==7)||(ptype==B_PAWN&&tr==0)))?promo:-1;
        std::string san=makeSAN(before,g,ff,fr_,tf,tr,ptype,mr.capture,promo_out,false,false);
        TNode nn; nn.san=san; nn.move_pos=++move_pos;
        nn.before_white=before.white_to_move; nn.move_number=before.move_number;
        int ni=(int)nodes.size(); nodes.push_back(nn);
        nodes[current].children.push_back(ni); current=ni;
        if(!before.white_to_move) g.move_number++;
        g.white_to_move=!before.white_to_move;
      }
      processed=(processed+1)%256;
      idx+=3; continue;
    }

    // One-byte move
    MoveResult mr{}; mr.ff=-1;
    int ptype=-1;
    GameState before=g;
    auto try_move=[&](int pt, int pnr, Delta* tbl, bool flip)->bool{
      if(tbl[tkn].dx==-99) return false;
      ptype=pt; mr=apply_move(g,pt,pnr,tbl,tkn,flip); return true;
    };
    bool ok=false;
    if(g.white_to_move){
      ok=try_move(W_KING,0,KING_ENC,false)
        ||try_move(W_QUEEN,0,QUEEN1,false) ||try_move(W_QUEEN,1,QUEEN2,false) ||try_move(W_QUEEN,2,QUEEN3,false)
        ||try_move(W_ROOK,0,ROOK1,false)   ||try_move(W_ROOK,1,ROOK2,false)   ||try_move(W_ROOK,2,ROOK3,false)
        ||try_move(W_BISHOP,0,BISH1,false) ||try_move(W_BISHOP,1,BISH2,false) ||try_move(W_BISHOP,2,BISH3,false)
        ||try_move(W_KNIGHT,0,KNGT1,false) ||try_move(W_KNIGHT,1,KNGT2,false) ||try_move(W_KNIGHT,2,KNGT3,false);
      if(!ok) for(int fn=0;fn<8&&!ok;fn++){
        if(before.plist[W_PAWN][fn][0]<0) continue;
        if(PAWN[fn][tkn].dx!=-99){ok=true;ptype=W_PAWN;mr=apply_move(g,W_PAWN,fn,PAWN[fn],tkn,false);}
      }
    } else {
      ok=try_move(B_KING,0,KING_ENC,false)
        ||try_move(B_QUEEN,0,QUEEN1,false) ||try_move(B_QUEEN,1,QUEEN2,false) ||try_move(B_QUEEN,2,QUEEN3,false)
        ||try_move(B_ROOK,0,ROOK1,false)   ||try_move(B_ROOK,1,ROOK2,false)   ||try_move(B_ROOK,2,ROOK3,false)
        ||try_move(B_BISHOP,0,BISH1,false) ||try_move(B_BISHOP,1,BISH2,false) ||try_move(B_BISHOP,2,BISH3,false)
        ||try_move(B_KNIGHT,0,KNGT1,false) ||try_move(B_KNIGHT,1,KNGT2,false) ||try_move(B_KNIGHT,2,KNGT3,false);
      if(!ok) for(int fn=0;fn<8&&!ok;fn++){
        if(before.plist[B_PAWN][fn][0]<0) continue;
        if(PAWN[fn][tkn].dx!=-99){ok=true;ptype=B_PAWN;mr=apply_move(g,B_PAWN,fn,PAWN[fn],tkn,true);}
      }
    }
    if(ok){
      std::string san=makeSAN(before,g,mr.ff,mr.fr,mr.tf,mr.tr,ptype,mr.capture,-1,mr.castle_short,mr.castle_long);
      TNode nn; nn.san=san; nn.move_pos=++move_pos;
      nn.before_white=before.white_to_move; nn.move_number=before.move_number;
      int ni=(int)nodes.size(); nodes.push_back(nn);
      nodes[current].children.push_back(ni); current=ni;
      if(!before.white_to_move) g.move_number++;
      g.white_to_move=!before.white_to_move;
    }
    idx++;
  }

  // --- Render phase ---
  std::ostringstream out;
  std::string a0=emit_annots(annots,-1,true)+emit_annots(annots,-1,false);
  if(!a0.empty()){ if(a0[0]==' ')a0=a0.substr(1); out<<a0<<' '; }
  if(!nodes[0].children.empty()){
    // Root alternatives belong immediately after the first mainline move,
    // just as later alternatives follow the move they replace.
    const auto& first_moves=nodes[0].children;
    render_line(first_moves[0],nodes,out,true,annots,
                std::vector<int>(first_moves.begin()+1,first_moves.end()));
  }
  std::string result=out.str();
  while(!result.empty()&&result[0]==' ') result=result.substr(1);
  return result;
}

// ── File helpers ──────────────────────────────────────────────────────────────
static std::vector<uint8_t> readFile(const std::string& path){
  std::ifstream f(path,std::ios::binary);
  if(!f) return {};
  return {std::istreambuf_iterator<char>(f),{}};
}
static uint32_t u32be(const std::vector<uint8_t>& v, size_t off){
  return ((uint32_t)v[off]<<24)|((uint32_t)v[off+1]<<16)|((uint32_t)v[off+2]<<8)|v[off+3];
}
static uint16_t u16be(const std::vector<uint8_t>& v, size_t off){
  return ((uint16_t)v[off]<<8)|v[off+1];
}
static std::string readStr(const std::vector<uint8_t>& v, size_t off, size_t maxlen){
  std::string s;
  for(size_t i=0;i<maxlen&&off+i<v.size()&&v[off+i];i++) s+=(char)v[off+i];
  return s;
}

static std::string getPlayer(const std::vector<uint8_t>& cbp, uint32_t player_no){
  if(cbp.empty()) return "?";
  size_t base=(cbp.size()>0x18&&cbp[0x18]==4)?32:28;
  size_t off=base+player_no*67;
  if(off+59>cbp.size()) return "?";
  std::string last=readStr(cbp,off+9,30);
  std::string first=readStr(cbp,off+39,20);
  if(first.empty()) return last;
  return last+", "+first;
}

static std::pair<std::string,std::string> getEventSite(const std::vector<uint8_t>& cbt, uint32_t tourn_no){
  if(cbt.empty()) return {"?","?"};
  size_t base=(cbt.size()>0x18&&cbt[0x18]==4)?32:28;
  size_t off=base+tourn_no*99;
  if(off+79>cbt.size()) return {"?","?"};
  return {readStr(cbt,off+9,40), readStr(cbt,off+49,30)};
}

// ── Main ──────────────────────────────────────────────────────────────────────
static std::string pgn_tag(const std::string& value){
  std::string out;
  for(char c:value){
    if(c=='\\' || c=='"')out+='\\';
    out+=(c=='\n'||c=='\r')?' ':c;
  }
  return out;
}
int main(int argc, char* argv[]){
  init_tables();

  std::string in_path, out_path;
  for(int i=1;i<argc;i++){
    if(!strcmp(argv[i],"-i")&&i+1<argc) in_path=argv[++i];
    if(!strcmp(argv[i],"-o")&&i+1<argc) out_path=argv[++i];
  }
  if(in_path.empty()||out_path.empty()){
    std::cerr<<"Usage: cbh2pgn -i file.cbh -o file.pgn\n"; return 1;
  }
  // Strip .cbh extension
  if(in_path.size()>4&&in_path.substr(in_path.size()-4)==".cbh") in_path=in_path.substr(0,in_path.size()-4);
  if(out_path.size()<4||out_path.substr(out_path.size()-4)!=".pgn") out_path+=".pgn";

  auto cbh=readFile(in_path+".cbh");
  auto cbg=readFile(in_path+".cbg");
  auto cbp=readFile(in_path+".cbp");
  auto cbt=readFile(in_path+".cbt");
  auto cba=readFile(in_path+".cba"); // annotations (may be empty)
  if(cbh.empty()||cbg.empty()){std::cerr<<"Cannot open CBH/CBG files\n";return 1;}

  std::ofstream out(out_path);
  if(!out){std::cerr<<"Cannot open output: "<<out_path<<"\n";return 1;}

  const size_t REC=46;
  size_t nr=(cbh.size()/REC);
  int written=0,errors=0,skipped=0;
  if(cbh.size()<REC*2){std::cerr<<"Invalid or empty CBH header\n";return 1;}
  std::cerr<<"Converting "<<(nr-1)<<" records...\n";

  for(size_t i=1;i<nr;i++){
    const uint8_t* rec=cbh.data()+i*REC;

    // Flags
    bool is_game=(rec[0]&0x01)==1;
    bool deleted=(rec[0]&0x80)!=0;
    if(!is_game||deleted) continue;

    // Game offset + info
    uint32_t game_off=((uint32_t)rec[1]<<24)|((uint32_t)rec[2]<<16)|((uint32_t)rec[3]<<8)|rec[4];
    if((uint64_t)game_off+4>cbg.size()){errors++;continue;}

    uint32_t info=((uint32_t)cbg[game_off]<<24)|((uint32_t)cbg[game_off+1]<<16)|
                  ((uint32_t)cbg[game_off+2]<<8)|cbg[game_off+3];
    bool not_initial=(info>>30)&1;
    bool not_encoded=(info>>31)&1;
    bool is_960=(info&0x00A00000)!=0;
    uint32_t game_len=info&0x00FFFFFF;
    bool special=(info>>26)&1;

    if(not_encoded||is_960||special){skipped++;continue;}
    if(game_len<4||(uint64_t)game_off+game_len>cbg.size()){errors++;continue;}

    // Player names
    uint32_t wp_no=((uint32_t)rec[9]<<16)|((uint32_t)rec[10]<<8)|rec[11];
    uint32_t bp_no=((uint32_t)rec[12]<<16)|((uint32_t)rec[13]<<8)|rec[14];
    std::string white=getPlayer(cbp,wp_no);
    std::string black=getPlayer(cbp,bp_no);

    // Date
    uint32_t yymmdd=((uint32_t)rec[24]<<16)|((uint32_t)rec[25]<<8)|rec[26];
    int year=(yymmdd>>9)&0x7FFF, month=(yymmdd>>5)&0xF, day=yymmdd&0x1F;
    char date[16];
    snprintf(date,sizeof(date),"%04d.%02d.%02d",year?year:0,month,day);
    if(!year) snprintf(date,sizeof(date),"????.??.??");

    // Result
    const char* res="*";
    if(rec[27]==2) res="1-0"; else if(rec[27]==1) res="1/2-1/2"; else if(rec[27]==0) res="0-1";

    // Tournament
    uint32_t t_no=((uint32_t)rec[15]<<16)|((uint32_t)rec[16]<<8)|rec[17];
    auto [event,site]=getEventSite(cbt,t_no);

    // Round
    int round=rec[29], subround=rec[30];
    char rnd[16]; if(subround) snprintf(rnd,sizeof(rnd),"%d(%d)",round,subround); else snprintf(rnd,sizeof(rnd),"%d",round);

    // Elo
    uint16_t welo=((uint16_t)rec[31]<<8)|rec[32];
    uint16_t belo=((uint16_t)rec[33]<<8)|rec[34];

    // Setup initial position
    GameState gs;
    uint32_t moves_start;
    std::string fen;
    if(not_initial){
      if(game_len<32||!decode_start_position(cbg,game_off,gs)){errors++;continue;}
      fen=start_fen(gs,cbg[game_off+6],cbg[game_off+5]&15);
      moves_start=game_off+4+28;
    } else {
      init_standard(gs);
      moves_start=game_off+4;
    }
    if(moves_start>game_off+game_len) continue;

    // CBA annotations (bytes 5-8 of CBH record, big-endian)
    uint32_t cba_off=((uint32_t)rec[5]<<24)|((uint32_t)rec[6]<<16)|((uint32_t)rec[7]<<8)|rec[8];
    AnnotMap annots=parse_cba(cba,cba_off);

    std::string moves;
    try {
      moves=decode_game(cbg,moves_start,game_off+game_len,gs,annots);
    } catch(...){ errors++; continue; }

    // Write PGN
    out<<"[Event \""<<pgn_tag(event)<<"\"]\n";
    out<<"[Site \""<<pgn_tag(site)<<"\"]\n";
    out<<"[Date \""<<date<<"\"]\n";
    out<<"[Round \""<<rnd<<"\"]\n";
    out<<"[White \""<<pgn_tag(white)<<"\"]\n";
    out<<"[Black \""<<pgn_tag(black)<<"\"]\n";
    out<<"[Result \""<<res<<"\"]\n";
    if(welo) out<<"[WhiteElo \""<<welo<<"\"]\n";
    if(belo) out<<"[BlackElo \""<<belo<<"\"]\n";
    if(not_initial) out<<"[SetUp \"1\"]\n[FEN \""<<fen<<"\"]\n";
    out<<'\n'<<moves<<' '<<res<<"\n\n";
    written++;

    if(written%10000==0) std::cerr<<written<<" games written\r";
  }
  std::cerr<<"\nDone: "<<written<<" games written, "<<errors<<" errors, "<<skipped<<" unsupported records skipped.\n";
  return 0;
}
