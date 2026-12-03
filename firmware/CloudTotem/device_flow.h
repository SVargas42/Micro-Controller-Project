#pragma once
#include <stdint.h>

namespace BuddyFlow {
inline bool due(uint32_t now, uint32_t deadline) {
  return static_cast<int32_t>(now - deadline) >= 0;
}
inline uint32_t larger(uint32_t a,uint32_t b) { return a>b?a:b; }
struct PollSchedule {
  uint32_t interval=5000, next=0, expires=0;
  void begin(uint32_t now,uint32_t seconds,uint32_t lifetime) {
    interval=larger(5,seconds)*1000;
    expires=now+(lifetime>300?300:lifetime)*1000;
    next=now+interval;
  }
  bool expired(uint32_t now) const { return due(now,expires); }
  bool ready(uint32_t now) const { return !expired(now)&&due(now,next); }
  void pending(uint32_t now) { next=now+interval; }
  void slow(uint32_t now,uint32_t seconds) {
    interval=larger(interval+5000,seconds*1000);next=now+interval;
  }
  void timeout(uint32_t now) {
    interval=interval<60000?larger(interval*2,5000):interval;
    next=now+interval;
  }
  void limited(uint32_t now,uint32_t seconds) {
    interval=larger(interval,seconds*1000);next=now+interval;
  }
};
}
