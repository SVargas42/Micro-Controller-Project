#pragma once
#include <Arduino.h>
#include <Adafruit_ST7789.h>
enum Mode {CONNECTING,PAIRING,DESK,BLOCKED};
struct DeskState {
  Mode mode=CONNECTING;
  bool online=false,rainbow=false,event=false;
  String notice="Connecting to Wi-Fi",code="",verification="",label="Free",note="",timer="idle",task="",phase="";
  String eventTitle="",calendar="";
  uint16_t color=ST77XX_GREEN;
  uint32_t remaining=1500,duration=1500,synced=0,expires=0,session=0,round=0,rounds=0;
  int64_t serverTime=0,eventStart=0,eventEnd=0,busyUntil=0;
};

struct Reply {int status=-1;String body;uint32_t retry=0;};
