// Checks the firmware's decisions and walk against answers from the simulator. Run from firmware/test_host:
//   g++ -std=c++17 -I../include test.cpp -o test && ./test
#include <cstdio>
#include <fstream>
#include "brain.h"
#include "gait.h"
int main() {
  int n = 0, bad = 0; { std::ifstream f("cases.txt"); Senses s; int parked, want; while (f >> s.battery >> s.light >> s.activity >> s.hour >> parked >> s.temp >> want) { s.parked = parked; n++; if (decide(s) != want) bad++; } }
  int m = 0, off = 0; { std::ifstream f("gait_cases.txt"); int i; float p, v, w, yaw, lift; while (f >> i >> p >> v >> w >> yaw >> lift) { auto j = gait::leg(i, p, v, w); m++; if (std::fabs(j.yaw - yaw) > 2e-3f || std::fabs(j.lift - lift) > 2e-3f) off++; } }
  std::printf("decisions: %d checked, %d different\nwalking: %d checked, %d different\n", n, bad, m, off); return (n < 400 || m < 1200 || bad || off) ? 1 : 0;
}
