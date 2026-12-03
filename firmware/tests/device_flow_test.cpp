#include "../CloudTotem/device_flow.h"
#include <cassert>
int main() {
  BuddyFlow::PollSchedule p;
  p.begin(1000,5,300);
  assert(!p.ready(5999));assert(p.ready(6000));
  p.slow(6000,10);assert(p.interval==10000);assert(!p.ready(15999));
  p.slow(16000,5);assert(p.interval==15000);
  p.pending(31000);assert(!p.ready(45999));assert(p.ready(46000));
  p.timeout(46000);assert(p.interval==30000);
  p.limited(46000,60);assert(!p.ready(105999));assert(p.ready(106000));
  assert(p.expired(301000));assert(!p.ready(301000));
  p.begin(0xfffffff0,5,300);
  assert(!p.ready(4000));assert(p.ready(4984));
  assert(p.expired(static_cast<uint32_t>(0xfffffff0+300000u)));
}
