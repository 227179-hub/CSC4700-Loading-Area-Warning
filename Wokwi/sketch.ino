#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <time.h>
#include "broker_ca.h"

// Educational simulation only. Not a personnel-protection device.
constexpr int TRIG=18, ECHO=19, PIR=27, GREEN=25, RED=26, YELLOW=33, BUZZER=23, FAULT=32;
constexpr float WARNING_CM=80.0f, CLEAR_CM=90.0f;
constexpr uint32_t SAMPLE_PERIOD=200, HEARTBEAT=1000, SILENCE_MS=10000;
const char* BROKER="mqtt.flespi.io";
const char* STATE_TOPIC="csc4700/loading-demo/state";
const char* COMMAND_TOPIC="csc4700/loading-demo/command";

struct Sample { uint32_t seq, uptime; float cm; bool valid, motion, warning, muted; };
QueueHandle_t latestQueue, commandQueue;

void sampleTask(void*) {
  TickType_t next=xTaskGetTickCount();
  float window[3]={};
  unsigned count=0, index=0;
  uint32_t seq=0, muteStart=0;
  bool silenced=false, wasWarning=false;
  for (;;) {
    bool ack=false;
    const bool gotAck = xQueueReceive(commandQueue,&ack,0)==pdPASS && ack;
    digitalWrite(TRIG,LOW); delayMicroseconds(2); digitalWrite(TRIG,HIGH); delayMicroseconds(10); digitalWrite(TRIG,LOW);
    unsigned long us=pulseIn(ECHO,HIGH,25000);
    float cm=us ? us/58.0f : NAN;
    bool valid=us && digitalRead(FAULT)==HIGH && isfinite(cm) && cm>=2 && cm<=400;
    float filtered=NAN;
    if (!valid) { count=0; index=0; }
    else {
      window[index]=cm; index=(index+1)%3; if(count<3) ++count;
      if(count==3) { float a=window[0], b=window[1], c=window[2]; filtered=max(min(a,b),min(max(a,b),c)); }
    }
    bool ready=valid && count==3, motion=digitalRead(PIR)==HIGH;
    // Hold the previous decision only inside the band and with motion.
    const bool warning = ready && motion &&
      (wasWarning ? filtered < CLEAR_CM : filtered <= WARNING_CM);
    const uint32_t now = millis();
    if (!warning) {
      silenced = false;
    } else if (silenced) {
      // A repeat ACK cannot move the deadline, even on the expiry tick.
      if (now - muteStart >= SILENCE_MS) silenced = false;
    } else if (wasWarning && gotAck) {
      // Always sound the first cycle of a new warning.
      muteStart = now;
      silenced = true;
    }
    wasWarning = warning;
    const bool muted = warning && silenced;
    digitalWrite(GREEN, ready && !warning);
    digitalWrite(RED, warning);
    digitalWrite(YELLOW, !ready);
    if(warning && !muted) tone(BUZZER,1500); else noTone(BUZZER);
    Sample s={++seq,millis(),filtered,ready,motion,warning,muted};
    xQueueOverwrite(latestQueue,&s);
    vTaskDelayUntil(&next,pdMS_TO_TICKS(SAMPLE_PERIOD));
  }
}

void onMessage(char* topic, byte* bytes, unsigned length) {
  if(strcmp(topic,COMMAND_TOPIC)!=0) return;
  if(length==3 && memcmp(bytes,"ack",3)==0) { bool ack=true; xQueueOverwrite(commandQueue,&ack); }
}

void networkTask(void*) {
  WiFiClientSecure tls; tls.setCACert(BROKER_CA); PubSubClient mqtt(tls);
  mqtt.setServer(BROKER,8883); mqtt.setCallback(onMessage); mqtt.setBufferSize(512); mqtt.setSocketTimeout(3);
  String token, line; bool started=false; uint32_t lastAttempt=0,lastPublish=0; Sample latest={}; bool have=false;
  Serial.println("Local simulation running. Enter TOKEN <flespi-device-token> to enable MQTT.");
  for (;;) {
    static uint32_t wifiAt=0, syncAt=0, reportAt=0;
    static bool clockPending=false, overflow=false;
    while (Serial.available()) {
      char c=Serial.read();
      if (c=='\r') continue;
      if (c!='\n') {
        if (line.length()<230) line+=c; else overflow=true;
        continue;
      }
      line.trim();
      bool checkOnly=line=="CHECK" && !token.length();
      if (line.startsWith("TOKEN ")) line.remove(0,6);
      else if (!checkOnly) line="";
      line.trim();
      if (!overflow && (checkOnly || (line.length()>0 && line.indexOf(' ')==-1 && line.indexOf('\t')==-1))) {
        if (!checkOnly) {
          token=line;
          Serial.println("Credential loaded into RAM.");
        }
        mqtt.disconnect();
        tls.stop();
        tls.setHandshakeTimeout(20);
        mqtt.setSocketTimeout(12);
        if (WiFi.status()!=WL_CONNECTED) {
          Serial.println("[WiFi] Connecting to Wokwi-GUEST");
          WiFi.mode(WIFI_STA);
          WiFi.begin("Wokwi-GUEST","",6);
          wifiAt=millis();
        }
        started=true;
        lastAttempt=0;
      } else Serial.println("Use TOKEN followed by a space and the device token.");
      line="";
      overflow=false;
    }
    Sample in;
    if (xQueueReceive(latestQueue,&in,pdMS_TO_TICKS(20))==pdPASS) {
      latest=in;
      have=true;
    }
    uint32_t now=millis();
    if (started && WiFi.status()!=WL_CONNECTED) {
      clockPending=false;
      if (now-wifiAt>=20000) {
        Serial.println("[WiFi] Still offline. Retrying.");
        WiFi.reconnect();
        wifiAt=now;
      }
    } else if (started && time(nullptr)<1700000000) {
      // Let the SNTP client receive its reply before retrying.
      if (!clockPending || now-syncAt>=30000) {
        Serial.println("[NTP] WiFi connected. Synchronizing clock...");
        configTime(0,0,"pool.ntp.org","time.google.com","time.cloudflare.com");
        syncAt=reportAt=now;
        clockPending=true;
      } else if (now-reportAt>=5000) {
        Serial.println("[NTP] Waiting for time. MQTT has not started yet.");
        reportAt=now;
      }
    } else if (started && !mqtt.connected() && (!lastAttempt || now-lastAttempt>=10000)) {
      clockPending=false;
      Serial.println("[TLS] Clock ready. Connecting to mqtt.flespi.io:8883");
      if (!token.length()) {
        if (tls.connect(BROKER,8883)) {
          Serial.println("[TLS] CHECK passed. Enter TOKEN and the device token.");
          started=false;
        } else Serial.println("[TLS] CHECK failed. Retrying in 10 s.");
        tls.stop();
      } else {
        String id="loading-"+String((uint32_t)esp_random(),HEX);
        if (mqtt.connect(id.c_str(),token.c_str(),nullptr)) {
          Serial.println("MQTT connected");
          if (mqtt.subscribe(COMMAND_TOPIC,0)) Serial.println("[SUB] Command subscription requested.");
          else { Serial.println("[SUB] Request failed. Retrying."); mqtt.disconnect(); }
        } else {
          Serial.printf("MQTT failed: %d\n",mqtt.state());
          if (mqtt.state()==4 || mqtt.state()==5) Serial.println("[AUTH] Check device token and permissions.");
          if (mqtt.state()==-2) {
            char reason[100]={};
            tls.lastError(reason,sizeof(reason));
            Serial.printf("[TLS] TCP or certificate error: %s\n",reason);
          }
          tls.stop();
        }
      }
      lastAttempt=millis();
    }
    if (mqtt.connected()) mqtt.loop();
    if(have && millis()-latest.uptime<=1500 && millis()-lastPublish>=HEARTBEAT) {
      char distance[24]; if(latest.valid) snprintf(distance,sizeof(distance),"%.2f",latest.cm); else strcpy(distance,"null");
      const char* status=!latest.valid?"unknown":latest.warning?"warning":"normal";
      char msg[256]; snprintf(msg,sizeof(msg),"{\"device_seq\":%lu,\"uptime_ms\":%lu,\"distance_cm\":%s,\"distance_valid\":%s,\"motion\":%s,\"state\":\"%s\",\"muted\":%s}",
        (unsigned long)latest.seq,(unsigned long)latest.uptime,distance,latest.valid?"true":"false",latest.motion?"true":"false",status,latest.muted?"true":"false");
      if(mqtt.connected()) { if(mqtt.publish(STATE_TOPIC,msg,false)) { Serial.print("[MQTT] "); Serial.println(msg); } }
      else { Serial.print("[LOCAL] "); Serial.println(msg); }
      lastPublish=millis();
    }
  }
}

void setup() {
  Serial.begin(115200); pinMode(TRIG,OUTPUT); pinMode(ECHO,INPUT); pinMode(PIR,INPUT);
  pinMode(GREEN,OUTPUT); pinMode(RED,OUTPUT); pinMode(YELLOW,OUTPUT);
  pinMode(BUZZER,OUTPUT); pinMode(FAULT,INPUT_PULLUP);
  latestQueue=xQueueCreate(1,sizeof(Sample)); commandQueue=xQueueCreate(1,sizeof(bool));
  configASSERT(latestQueue && commandQueue);
  BaseType_t sensorCreated=xTaskCreatePinnedToCore(sampleTask,"sense",4096,nullptr,2,nullptr,1);
  BaseType_t networkCreated=xTaskCreatePinnedToCore(networkTask,"network",16384,nullptr,1,nullptr,1);
  configASSERT(sensorCreated==pdPASS && networkCreated==pdPASS);
}
void loop(){ vTaskDelay(portMAX_DELAY); }
