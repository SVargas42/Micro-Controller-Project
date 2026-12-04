#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <SPI.h>
#include <Adafruit_GFX.h>
#include <Adafruit_ST7789.h>
#include <time.h>
#include "secrets.h"

// Matches the hardware proposal. No physical buttons in this version.
constexpr int TFT_SCK=12,TFT_MOSI=11,TFT_CS=10,TFT_DC=9,TFT_RST=8,TFT_BL=7,BUZZER_PIN=15;
Adafruit_ST7789 screen(&SPI,TFT_CS,TFT_DC,TFT_RST);
String statusLabel="Connecting",note="",timerState="idle";
uint16_t statusColor=ST77XX_GREEN;
uint32_t remainingAtSync=0,timerDuration=1500,timerSession=0,syncMillis=0,lastPoll=0,lastDraw=0,lastReconnect=0;
bool online=false,haveState=false,started=false,previousOnline=false;
uint32_t trackedSession=0;bool sawRunning=false,alerted=false;
uint16_t color565(const char* hex){uint32_t c=strtoul(hex+1,nullptr,16);return screen.color565((c>>16)&255,(c>>8)&255,c&255);}
void drawBase(){screen.fillScreen(ST77XX_BLACK);screen.setTextWrap(true);screen.setTextSize(1);screen.setTextColor(ST77XX_WHITE);screen.setCursor(12,12);screen.print("SMART DESK / ");screen.print(online?"ONLINE":"OFFLINE");screen.fillRect(8,38,224,52,statusColor);screen.setTextColor(ST77XX_BLACK);screen.setTextSize(2);screen.setCursor(14,54);screen.print(statusLabel);screen.setTextColor(ST77XX_WHITE);screen.setTextSize(2);screen.setCursor(12,214);screen.print(note);}
void drawTimer(){uint32_t left=remainingAtSync;if(timerState=="running"){uint32_t passed=(millis()-syncMillis)/1000;left=passed<left?left-passed:0;}screen.fillRect(8,100,224,100,ST77XX_BLACK);screen.setTextColor(ST77XX_WHITE);screen.setTextSize(4);screen.setCursor(38,115);char text[12];snprintf(text,sizeof(text),"%02lu:%02lu",(unsigned long)(left/60),(unsigned long)(left%60));screen.print(text);screen.setTextSize(1);screen.setCursor(12,163);screen.print(timerState=="running"&&left==0?"Waiting for server completion":timerState);screen.drawRect(12,184,216,10,ST77XX_WHITE);uint32_t width=timerDuration?min((uint32_t)214,(uint32_t)((uint64_t)left*214/timerDuration)):0;screen.fillRect(13,185,width,8,statusColor);}
bool request(const char* path,bool heartbeat=false){WiFiClientSecure tls;tls.setCACert(ROOT_CA);HTTPClient http;http.setTimeout(1500);if(!http.begin(tls,String(SERVER_URL)+path))return false;http.addHeader("Authorization",String("Bearer ")+DEVICE_API_KEY);int code=heartbeat?http.POST(""):http.GET();if(code!=200){http.end();return false;}if(heartbeat){http.end();return true;}JsonDocument doc;auto error=deserializeJson(doc,http.getString());http.end();if(error||!doc["status"]["label"].is<const char*>()||!doc["remaining"].is<uint32_t>())return false;
 String newLabel=doc["status"]["label"].as<String>(),newNote=doc["message"].as<String>(),newTimer=doc["timerState"].as<String>();const char* hex=doc["status"]["color"]|"#22C55E";uint16_t newColor=color565(hex);uint32_t session=doc["timerSessionId"]|0;
 if(!haveState||session!=trackedSession){trackedSession=session;sawRunning=false;alerted=false;}
 if(newTimer=="running")sawRunning=true;
 if(newTimer=="completed"&&sawRunning&&!alerted){alerted=true;if(BUZZER_ENABLED)tone(BUZZER_PIN,2200,250);}
 bool changed=!haveState||!online||newLabel!=statusLabel||newNote!=note||newColor!=statusColor;
 statusLabel=newLabel;note=newNote;statusColor=newColor;timerState=newTimer;remainingAtSync=doc["remaining"].as<uint32_t>();timerDuration=doc["timerDurationSec"]|1500;timerSession=session;syncMillis=millis();online=true;haveState=true;if(changed)drawBase();return true;}
void setup(){Serial.begin(115200);pinMode(TFT_BL,OUTPUT);digitalWrite(TFT_BL,HIGH);SPI.begin(TFT_SCK,-1,TFT_MOSI,TFT_CS);screen.init(240,320);screen.setRotation(0);drawBase();drawTimer();WiFi.mode(WIFI_STA);WiFi.begin(WIFI_SSID,WIFI_PASSWORD);configTime(0,0,"pool.ntp.org","time.google.com");Serial.println("Cloud Totem started. Waiting for Wi-Fi and clock.");}
void loop(){uint32_t now=millis();if(WiFi.status()!=WL_CONNECTED){if(now-lastReconnect>10000){lastReconnect=now;WiFi.reconnect();}online=false;}else if(time(nullptr)>1700000000&&(!started||now-lastPoll>=2000)){started=true;lastPoll=now;if(!request("/api/state"))online=false;else request("/api/device/heartbeat",true);}
 if(online!=previousOnline){previousOnline=online;drawBase();}if(now-lastDraw>=1000){lastDraw=now;drawTimer();}delay(5);}
