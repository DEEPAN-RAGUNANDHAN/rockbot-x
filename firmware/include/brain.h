// The same decisions as web/core/brain.js. No Arduino code here, so it can be tested on a computer.
#pragma once
#include <cstddef>
#include "policy.h"
enum Action { EXPLORE = 0, CHARGE = 1, REST = 2 };
struct Senses { float battery, light, activity, hour; bool parked; float temp; };
template <size_t N> int binOf(float v, const float (&edges)[N]) { int n = 0; for (float e : edges) n += v >= e; return n; }
inline int stateOf(const Senses &s) { return ((binOf(s.battery, BATTERY_EDGES) * 12 + binOf(s.light, LIGHT_EDGES) * 3 + binOf(s.activity, ACTIVITY_EDGES)) * 4 + binOf(s.hour, HOUR_EDGES) % 4) * 2 + (s.parked ? 1 : 0); }
inline Action decide(const Senses &s) {
  if (s.temp >= HOT_C) return REST;
  if (s.battery < LOW_BATTERY) return s.light < LIGHT_EDGES[0] ? REST : CHARGE;
  const float *q = POLICY[stateOf(s)]; int k = 0; for (int a = 1; a < 3; a++) if (q[a] > q[k]) k = a; return static_cast<Action>(k);
}
