#include <cstdio>
constexpr unsigned HEARTBEAT = 1000;
unsigned millis() { return 10000; }
int main() {
  const bool have = true;
  struct Case { unsigned age, gap; bool expected; };
  Case tests[] = {
    {100, 999, false}, {100, 1000, true}, {100, 1001, true},
    {1499, 2000, true}, {1500, 2000, true}, {1501, 2000, false}
  };
  for (auto t : tests) {
    struct { unsigned uptime; } latest = {millis() - t.age};
    unsigned lastPublish = millis() - t.gap;
    bool allow = have && millis()-latest.uptime<=1500 &&
                 millis()-lastPublish>=HEARTBEAT;
    std::printf("%u %u %s\n", t.age, t.gap, allow ? "allow" : "skip");
    if (allow != t.expected) return 1;
  }
  return 0;
}
