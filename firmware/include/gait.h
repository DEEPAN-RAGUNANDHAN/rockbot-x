// The same walk as web/core/robot.js. Metres, seconds, radians.
#pragma once
#include <algorithm>
#include <cmath>
namespace gait {
constexpr float COXA = 0.012f, LEG = 0.052f, HEIGHT = 0.035f, SWING = 0.022f, CYCLE = 1.0f, MAX_YAW = 0.27f, HIP_Y = 0.032f, PI_F = 3.14159265f;
inline float reach() { return std::sqrt(LEG * LEG - HEIGHT * HEIGHT) + COXA; }
inline float halfTrack() { return HIP_Y + reach(); }
inline float maxSpeed() { return 4 * reach() * std::sin(MAX_YAW) / CYCLE; }
struct Joint { float yaw, lift; };
// leg 0..5 = front left, front right, middle left, middle right, rear left, rear right
inline Joint leg(int i, float phase, float v, float w) {
  const float side = i % 2 ? -1.f : 1.f, group = (i == 0 || i == 3 || i == 4) ? 0.f : 1.f;
  const float speed = std::max(-maxSpeed(), std::min(maxSpeed(), v - w * side * halfTrack())), stride = speed * CYCLE / 2;
  const float p = std::fmod(phase + group * 0.5f, 1.0f); const bool down = p < 0.5f; const float k = down ? p * 2 : (p - 0.5f) * 2;
  const float fwd = down ? stride * (0.5f - k) : stride * (k - 0.5f), up = (down || std::fabs(stride) <= 1e-5f) ? 0 : SWING * std::sin(PI_F * k);
  const float lift = std::asin((HEIGHT - up) / LEG); return {std::asin(fwd / (COXA + LEG * std::cos(lift))), lift};
}
}  // namespace gait
