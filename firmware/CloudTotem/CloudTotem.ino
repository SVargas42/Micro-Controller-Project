#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <SPI.h>
#include <Adafruit_GFX.h>
#include <Adafruit_ST7789.h>
#include <Preferences.h>
#include <esp_system.h>
#include <math.h>
#include <time.h>
#include "secrets.h"
#include "device_flow.h"
#include "display_state.h"

constexpr int TFT_SCK=12,TFT_MOSI=11,TFT_CS=10,TFT_DC=9,TFT_RST=8,TFT_BL=7,BUZZER_PIN=15,BUDDY_BUTTON_PIN=0;
constexpr char CLIENT_ID[]="desk-buddy-esp32";
Adafruit_ST7789 screen(&SPI,TFT_CS,TFT_DC,TFT_RST);
GFXcanvas16 frame(240,320);
Preferences storage;
SemaphoreHandle_t stateLock;
TaskHandle_t networkHandle=nullptr;
String deviceUuid;
DeskState shared;
DeskState snapshot(){xSemaphoreTake(stateLock,portMAX_DELAY);DeskState s=shared;xSemaphoreGive(stateLock);return s;}
void publish(const DeskState& s){xSemaphoreTake(stateLock,portMAX_DELAY);shared=s;xSemaphoreGive(stateLock);}
void notice(Mode mode,const String& text){auto s=snapshot();s.mode=mode;s.notice=text;s.online=false;publish(s);}
bool validUuid(const String& id){
  if(id.length()!=36||id[14]<'1'||id[14]>'8'||String("89ab").indexOf(id[19])<0)return false;
  for(int i=0;i<36;i++){if(i==8||i==13||i==18||i==23){if(id[i]!='-')return false;}else if(!isxdigit((unsigned char)id[i]))return false;}
  return true;
}
String newUuid(){
  uint8_t b[16];esp_fill_random(b,sizeof(b));b[6]=(b[6]&15)|0x40;b[8]=(b[8]&63)|0x80;
  char id[37];snprintf(id,sizeof(id),"%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x",b[0],b[1],b[2],b[3],b[4],b[5],b[6],b[7],b[8],b[9],b[10],b[11],b[12],b[13],b[14],b[15]);return String(id);
}
Reply request(const char* path,const String& body="",const String& token=""){
  Reply r;WiFiClientSecure tls;tls.setCACert(ROOT_CA);tls.setHandshakeTimeout(10);
  HTTPClient http;http.setConnectTimeout(5000);http.setTimeout(5000);
  if(!http.begin(tls,String(SERVER_URL)+path))return r;
  http.setFollowRedirects(HTTPC_DISABLE_FOLLOW_REDIRECTS);
  const char* headers[]={"Retry-After"};http.collectHeaders(headers,1);
  if(token.length())http.addHeader("Authorization","Bearer "+token);
  if(body.length()){http.addHeader("Content-Type","application/json");r.status=http.POST(body);}else r.status=http.GET();
  r.retry=http.header("Retry-After").toInt();
  if(r.status>0&&http.getSize()<=8192){r.body=http.getString();if(r.body.length()>8192)r.body="";}
  http.end();return r;
}
void networkTask(void*){
  String token=storage.getString("token","");
  bool pairing=false,blocked=false,recovery=false;
  String deviceCode;
  BuddyFlow::PollSchedule schedule;
  uint32_t next=0,backoff=2000,lastReconnect=0;
  for(;;){
    uint32_t now=millis(),command=0;
    if(xTaskNotifyWait(0,UINT32_MAX,&command,0)==pdTRUE){pairing=false;blocked=false;recovery=true;deviceCode="";next=now;backoff=2000;notice(CONNECTING,"Requesting a fresh pairing code");}
    if(WiFi.status()!=WL_CONNECTED){auto s=snapshot();s.online=false;if(s.mode!=DESK&&!pairing){s.mode=CONNECTING;s.notice="Waiting for 2.4 GHz Wi-Fi";}publish(s);if(now-lastReconnect>=10000){lastReconnect=now;WiFi.reconnect();}vTaskDelay(pdMS_TO_TICKS(100));continue;}
    if(time(nullptr)<1700000000){notice(CONNECTING,"Waiting for secure clock sync");vTaskDelay(pdMS_TO_TICKS(250));continue;}
    if(blocked){vTaskDelay(pdMS_TO_TICKS(100));continue;}
    if(pairing){
      if(schedule.expired(now)){pairing=false;blocked=true;deviceCode="";notice(BLOCKED,"Code expired. Hold BOOT for 2 seconds to retry.");continue;}
      if(!schedule.ready(now)){vTaskDelay(pdMS_TO_TICKS(25));continue;}
      JsonDocument body;body["client_id"]=CLIENT_ID;body["grant_type"]="urn:ietf:params:oauth:grant-type:device_code";body["device_code"]=deviceCode;String payload;serializeJson(body,payload);
      Reply r=request("/api/oauth/token",payload);now=millis();JsonDocument result;auto parse=deserializeJson(result,r.body);
      if(r.status==200&&!parse&&result["access_token"].is<const char*>()&&result["device_uuid"].as<String>()==deviceUuid){
        String candidate=result["access_token"].as<String>();
        if(candidate.length()<32||candidate.length()>128){blocked=true;notice(BLOCKED,"Invalid credential response. Ask your teammate for help.");continue;}
        if(storage.putString("token",candidate)==0||storage.getString("token","")!=candidate){blocked=true;notice(BLOCKED,"Credential storage failed. Use website recovery.");continue;}
        token=candidate;pairing=false;recovery=false;deviceCode="";next=now;backoff=2000;notice(CONNECTING,"Paired. Loading desk state.");continue;
      }
      String error=parse?"":result["error"].as<String>();
      if(r.status==400&&error=="authorization_pending")schedule.pending(now);
      else if(r.status==400&&error=="slow_down")schedule.slow(now,result["interval"]|0);
      else if(r.status==429)schedule.limited(now,max((uint32_t)5,max(r.retry,result["interval"].as<uint32_t>())));
      else if(r.status<=0||r.status>=500||parse)schedule.timeout(now);
      else {pairing=false;blocked=true;deviceCode="";notice(BLOCKED,error=="access_denied"?"Pairing denied. Hold BOOT to retry.":"Pairing ended. Hold BOOT to retry.");}
      continue;
    }
    if(!BuddyFlow::due(now,next)){vTaskDelay(pdMS_TO_TICKS(25));continue;}
    if(token.length()&&!recovery){
      Reply r=request("/api/device/state","",token);now=millis();JsonDocument doc;auto parse=deserializeJson(doc,r.body);
      if(r.status==401){storage.remove("token");token="";blocked=true;notice(BLOCKED,"Access expired or removed. Allow re-pairing on the site, then hold BOOT.");continue;}
      if(r.status==200&&!parse&&doc["status"]["label"].is<const char*>()&&doc["remaining"].is<uint32_t>()){
        auto s=snapshot();s.mode=DESK;s.online=true;s.label=doc["status"]["label"].as<String>();s.note=doc["manualMessage"].is<const char*>()?doc["manualMessage"].as<String>():doc["message"].as<String>();s.timer=doc["timerState"].as<String>();s.remaining=doc["remaining"]|0;s.duration=doc["timerDurationSec"]|1500;s.synced=now;s.serverTime=doc["serverTime"].as<double>();s.session=doc["timerSessionId"]|0;s.task=doc["timerLabel"].as<String>();s.phase=doc["timerPlan"]["phase"].as<String>();s.round=doc["timerPlan"]["round"]|0;s.rounds=doc["timerPlan"]["rounds"]|0;
        String hex=doc["status"]["color"]|"#22C55E";uint32_t rgb=strtoul(hex.c_str()+1,nullptr,16);s.color=screen.color565(rgb>>16,(rgb>>8)&255,rgb&255);s.rainbow=doc["status"]["colorEffect"]=="rainbow";
        auto event=doc["calendarEvent"];s.event=!event.isNull();if(s.event){s.eventTitle=event["title"].as<String>();s.calendar=event["calendarName"].as<String>();s.eventStart=event["startsAt"].as<int64_t>()/1000;s.eventEnd=event["endsAt"].as<int64_t>()/1000;s.busyUntil=event["busyUntil"].as<int64_t>()/1000;}
        publish(s);backoff=2000;next=now+2000;
      }else{auto s=snapshot();s.online=false;publish(s);if(r.status==429)next=now+max((uint32_t)5,r.retry)*1000;else{next=now+backoff;backoff=min((uint32_t)60000,backoff*2);}}
      continue;
    }
    JsonDocument body;body["client_id"]=CLIENT_ID;body["scope"]="desk:read";body["device_uuid"]=deviceUuid;body["device_name"]=DEVICE_NAME;if(recovery)body["recovery"]=true;String payload;serializeJson(body,payload);
    Reply r=request("/api/oauth/device_authorization",payload);now=millis();JsonDocument result;auto parse=deserializeJson(result,r.body);
    if(r.status==200&&!parse&&result["device_code"].is<const char*>()&&result["user_code"].is<const char*>()&&result["verification_uri"].is<const char*>()){
      deviceCode=result["device_code"].as<String>();schedule.begin(now,result["interval"]|5,result["expires_in"]|300);pairing=true;auto s=snapshot();s.mode=PAIRING;s.online=true;s.code=result["user_code"].as<String>();s.verification=result["verification_uri"].as<String>();s.expires=schedule.expires;publish(s);backoff=2000;
    }else if(r.status<=0||r.status>=500||r.status==429){notice(CONNECTING,"Server unavailable. Retrying securely.");next=now+(r.status==429?max((uint32_t)5,r.retry)*1000:backoff);backoff=min((uint32_t)60000,backoff*2);}
    else{blocked=true;notice(BLOCKED,r.status==409?"Buddy already registered. Allow re-pairing on the site, then hold BOOT.":"Pairing configuration error. Check firmware settings.");}
  }
}
// ASCII is deliberate: the stock GFX font cannot render arbitrary Unicode.
String ascii(const String& text){String out;for(size_t i=0;i<text.length();i++){uint8_t c=text[i];if(c>=32&&c<127)out+=(char)c;else if(c<128||c>=192)out+='?';}return out;}
void text(const String& value,int x,int y,int size,uint16_t color=ST77XX_WHITE){frame.setTextSize(size);frame.setTextColor(color);frame.setCursor(x,y);frame.print(ascii(value));}
void wrapped(const String& value,int x,int y,int size,int lines,int width=212){
  String clean=ascii(value);int columns=width/(6*size);for(int line=0;line<lines&&clean.length();line++){String part=clean.substring(0,columns);clean=clean.substring(min((unsigned int)columns,clean.length()));if(line==lines-1&&clean.length()&&columns>=3)part=part.substring(0,columns-3)+"...";text(part,x,y+line*8*size,size);}
}
String clockText(int64_t seconds){time_t t=seconds;tm local{};localtime_r(&t,&local);char value[16];strftime(value,sizeof(value),"%I:%M%p",&local);String out=value;if(out.startsWith("0"))out.remove(0,1);return out;}
uint16_t accent(const DeskState& s){if(!s.rainbow)return s.color;float a=(millis()%48000)/48000.0f*6.2831853f;return screen.color565(190+60*sinf(a),190+60*sinf(a+2.0943951f),190+60*sinf(a+4.1887902f));}
void draw(const DeskState& s){
  frame.fillScreen(ST77XX_BLACK);frame.setTextWrap(false);text("DESK BUDDY",12,10,1);text(s.online?"ONLINE":"OFFLINE",180,10,1,s.online?ST77XX_GREEN:ST77XX_YELLOW);
  if(s.mode!=DESK){
    text("Buddy ID: "+deviceUuid.substring(deviceUuid.length()>8?deviceUuid.length()-8:0),12,34,1);
    if(s.mode==PAIRING){text("PAIR YOUR BUDDY",12,64,2);wrapped(s.verification,12,100,1,3);text(s.code,25,140,3);uint32_t seconds=BuddyFlow::due(millis(),s.expires)?0:(s.expires-millis()+999)/1000;text("Code expires in "+String(seconds)+"s",12,181,1);wrapped("Open the URL on your phone. Sign in, review this code and approve read-only access.",12,208,1,4);}
    else wrapped(s.notice,12,76,2,8);
    wrapped("Hold BOOT for 2 seconds to request a fresh pairing code.",12,286,1,3);return;
  }
  uint16_t color=accent(s);frame.fillRoundRect(8,31,224,44,5,color);text(s.label,14,45,2,ST77XX_BLACK);
  uint32_t elapsed=(millis()-s.synced)/1000,left=s.timer=="running"?(elapsed<s.remaining?s.remaining-elapsed:0):s.remaining;
  bool active=s.event&&(s.serverTime+(int64_t)elapsed<s.eventEnd);
  if(active){
    frame.drawRoundRect(8,83,224,173,5,color);text("ON YOUR CALENDAR",15,92,1);String cal=ascii(s.calendar);if(cal.length()>12)cal=cal.substring(0,9)+"...";frame.fillCircle(222-cal.length()*6-8,95,2,color);text(cal,222-cal.length()*6,92,1);
    wrapped(s.eventTitle,15,108,2,3,210);text(clockText(s.eventStart)+" - "+clockText(s.eventEnd),15,159,1);text(String((s.eventEnd-s.eventStart)/60)+" min total",15,174,1);
    int64_t mins=max((int64_t)0,(s.eventEnd-s.serverTime-elapsed+59)/60);text(String((unsigned long)mins)+" min remaining",15,194,2,color);
    text(String(s.busyUntil>s.eventEnd?"Busy to ":"Free at ")+clockText(s.busyUntil),15,225,2);
  }else{
    char value[12];snprintf(value,sizeof(value),"%02lu:%02lu",(unsigned long)(left/60),(unsigned long)(left%60));text(value,38,110,4);text(s.timer=="running"&&left==0?"Waiting for server":s.timer,12,157,1);
    if(s.rounds)text(s.phase+" "+String(s.round)+"/"+String(s.rounds),12,174,1);wrapped(s.task,12,196,1,2);
    frame.drawRect(12,229,216,10,color);uint32_t w=s.duration?min((uint32_t)214,(uint32_t)((uint64_t)left*214/s.duration)):0;frame.fillRect(13,230,w,8,color);
  }
  wrapped(s.note,12,270,1,3);text("Buddy ID: "+deviceUuid.substring(deviceUuid.length()-8),12,308,1);
}
void setup(){
  Serial.begin(115200);pinMode(TFT_BL,OUTPUT);digitalWrite(TFT_BL,HIGH);pinMode(BUDDY_BUTTON_PIN,INPUT_PULLUP);SPI.begin(TFT_SCK,-1,TFT_MOSI,TFT_CS);screen.init(240,320);screen.setRotation(0);
  stateLock=xSemaphoreCreateMutex();if(!stateLock||!frame.getBuffer()){screen.fillScreen(ST77XX_BLACK);screen.setCursor(10,20);screen.setTextColor(ST77XX_RED);screen.print("Display memory unavailable");while(true)delay(1000);}
  if(!String(SERVER_URL).startsWith("https://")||String(SERVER_URL).endsWith("/")){notice(BLOCKED,"Use an HTTPS server URL without a trailing slash.");draw(snapshot());screen.drawRGBBitmap(0,0,frame.getBuffer(),240,320);return;}
  if(!storage.begin("deskbuddy",false)){notice(BLOCKED,"Persistent storage unavailable.");draw(snapshot());screen.drawRGBBitmap(0,0,frame.getBuffer(),240,320);return;}
  deviceUuid=storage.getString("uuid","");String assigned=DEVICE_UUID;assigned.toLowerCase();
  if(!deviceUuid.length()){deviceUuid=assigned.length()?assigned:newUuid();if(validUuid(deviceUuid))storage.putString("uuid",deviceUuid);}
  if(!validUuid(deviceUuid)||storage.getString("uuid","")!=deviceUuid||(assigned.length()&&assigned!=deviceUuid)){notice(BLOCKED,"UUID storage mismatch. Restore the printed identity; do not replace it.");draw(snapshot());screen.drawRGBBitmap(0,0,frame.getBuffer(),240,320);return;}
  String origin=storage.getString("origin","");if(origin!=SERVER_URL){storage.remove("token");storage.putString("origin",SERVER_URL);}
  Serial.println("Device UUID (public): "+deviceUuid);
  WiFi.mode(WIFI_STA);WiFi.begin(WIFI_SSID,WIFI_PASSWORD);configTzTime(DISPLAY_TZ,"pool.ntp.org","time.google.com");
  if(xTaskCreatePinnedToCore(networkTask,"desk-network",16384,nullptr,1,&networkHandle,0)!=pdPASS)notice(BLOCKED,"Network task could not start.");
}
void loop(){
  static uint32_t lastDraw=0,held=0,tracked=0;static bool fired=false,sawRunning=false,alerted=false;
  uint32_t now=millis();if(digitalRead(BUDDY_BUTTON_PIN)==LOW){if(!held)held=now;if(!fired&&now-held>=2000&&networkHandle){xTaskNotify(networkHandle,1,eSetBits);fired=true;}}else{held=0;fired=false;}
  auto s=snapshot();if(s.session!=tracked){tracked=s.session;sawRunning=false;alerted=false;}if(s.mode==DESK&&s.timer=="running")sawRunning=true;
  if(s.mode==DESK&&s.timer=="completed"&&sawRunning&&!alerted){alerted=true;if(BUZZER_ENABLED)tone(BUZZER_PIN,2200,250);}
  if(now-lastDraw>=(s.mode==DESK&&s.rainbow?50u:250u)){lastDraw=now;draw(s);screen.drawRGBBitmap(0,0,frame.getBuffer(),240,320);}delay(5);
}
