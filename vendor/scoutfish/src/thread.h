// Freebase single-worker adapter. Scout's matching code runs synchronously
// inside the database Web Worker; no native threads or engine hash tables.
#ifndef THREAD_H_INCLUDED
#define THREAD_H_INCLUDED
#include "position.h"
#include "search.h"
class Thread {
public:
  size_t idx = 0;
  Position rootPos;
  Scout::Data scout;
};
struct ThreadPool : public std::vector<Thread*> {
  Thread* main() { return at(0); }
};
extern ThreadPool Threads;
#endif
