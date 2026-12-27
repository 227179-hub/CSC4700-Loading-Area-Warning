"""Build the actual sensing task with a mock clock, sensor and FreeRTOS queues."""
from pathlib import Path
import os, json, tempfile, subprocess, shutil
base=Path(__file__).resolve().parents[1]/'Wokwi'
code=(base/'sketch.ino').read_text(encoding='utf8')
diagram=json.loads((base/'diagram.json').read_text(encoding='utf8'))
parts={p['id']:p for p in diagram['parts']}
wires=[tuple(c[:2]) for c in diagram['connections']]
assert sorted(w for w in wires if any(x.startswith('fault:') for x in w))==[('esp:D32','fault:2'),('fault:1','esp:GND.2')]
for i,(led,pin) in enumerate(zip(['green','red','yellow'],[25,26,33]),1):
    r='r'+str(i)
    assert parts[r]['attrs']['value']=='220'
    assert (f'esp:D{pin}',led+':A') in wires and (led+':C',r+':1') in wires and (r+':2','esp:GND.2') in wires
print('PASS: fault switch and three independent LED branches',flush=True)
harness=r"""
#include <cstdint>
#include <cmath>
#include <cstdio>
#include <cassert>
#include <algorithm>
using namespace std;
using QueueHandle_t=int; using TickType_t=uint32_t;
constexpr int LOW=0,HIGH=1,pdPASS=1;
uint32_t t=0;
uint32_t millis(){return t;}
TickType_t xTaskGetTickCount(){return t;}
TickType_t pdMS_TO_TICKS(int n){return n;}
void delayMicroseconds(int){}
int n=0; int sound=0; bool pins[40]={};
void tone(int,int hz){sound=hz;}
void noTone(int){sound=0;}
void digitalWrite(int p,bool v){pins[p]=v;}
struct In{int cm;bool pir;bool fault;bool ack;char want;};
In cases[200];
int len=0;
void put(int d,char want,bool motion=true,bool fault=false,bool ack=false){cases[len++]={d,motion,fault,ack,want};}
unsigned long pulseIn(int,int,int){return cases[n].cm*58;}
int xQueueReceive(int,bool *p,int){return *p=cases[n].ack;}
int digitalRead(int p){return p==27?cases[n].pir:!cases[n].fault;}
void vTaskDelayUntil(TickType_t*,int period){assert(period==200);t+=period;if(++n==len)throw 1;}
""" + code[code.index('constexpr int TRIG'):code.index('void sampleTask')] + r"""
void xQueueOverwrite(int,Sample *v){
 char state=!v->valid?'U':!v->warning?'N':v->muted?'M':'W';
 if(state!=cases[n].want){fprintf(stderr,"Tick %d, wanted %c, got %c with %.1f cm\n",n,cases[n].want,state,v->cm);exit(2);}
 assert(pins[25]==(state=='N') && pins[26]==(state=='W'||state=='M') && pins[33]==(state=='U'));
 assert(sound==(state=='W'?1500:0));
 assert(v->muted==(state=='M'));
 assert(v->valid==isfinite(v->cm));
}
""" + code[code.index('void sampleTask'):code.index('void onMessage')] + r"""
int cycles=0;
void run(const char *name,uint32_t start=0){
 n=0;t=start;
 try{sampleTask(nullptr);}catch(int){}
 assert(n==len);cycles+=n;len=0;
 printf("PASS: %s (%d ticks)\n",name,n);
}
int main(){
 put(85,'U');put(85,'U');put(85,'N');
 put(80,'N');put(80,'W');put(81,'W');put(81,'W');put(89,'W');put(89,'W');
 put(90,'W');put(90,'N');put(81,'N');put(81,'N');put(79,'N');put(79,'W');
 for(int i=0;i<24;++i)put(i%2?79:81,'W');
 put(85,'W');put(85,'W');put(85,'N',false);put(85,'N');
 run("80 enter, 90 exit, band memory, jitter and motion loss");
 put(40,'U');put(40,'U');put(40,'N',false);put(40,'W',true,false,true);
 put(40,'M',true,false,true);put(40,'U',true,true,true);
 put(40,'U');put(40,'U');put(40,'W');put(40,'M',true,false,true);
 put(40,'N',false);put(40,'W');put(0,'U');put(401,'U');put(1,'U');
 put(85,'U');put(85,'U');put(85,'N');
 run("new warning sounds, fault clears mute and latch, recovery needs three valid samples");
 for(int scenario=0;scenario<4;++scenario){
   for(int i=0;i<75;++i){
     bool ack=i==15 || (scenario==1 && i==40) || (scenario>=2 && i>15 && i<=65);
     char want=i<2?'U':(i>=15 && i<65?'M':'W');
     put(40,want,true,false,ack);
   }
   put(40,'M',true,false,true);
   const char* names[]={"ACK at 3 s, sound at 13 s","ACKs at 3 and 8 s, sound at 13 s","ACKs every 200 ms through 13 s, sound at 13 s","same case across uint32 wrap"};
   run(names[scenario],scenario==3?0xfffff000u:0u);
 }
 printf("PASS: %d cycles with LED and buzzer checks\n",cycles);
}
"""
env=os.environ.copy()
compiler=shutil.which('g++') or shutil.which('clang++') or shutil.which('cl')
if not compiler and os.name=='nt':
    ms=Path('C:/Program Files (x86)/Microsoft Visual Studio/2022/BuildTools/VC/Tools/MSVC/14.44.35207')
    sdk=Path('C:/Program Files (x86)/Windows Kits/10')
    ver='10.0.26100.0'
    env=os.environ.copy()
    env['INCLUDE']=';'.join(str(i) for i in [ms/'include',sdk/'Include'/ver/'ucrt',sdk/'Include'/ver/'shared',sdk/'Include'/ver/'um'])
    env['LIB']=';'.join(str(i) for i in [ms/'lib/x64',sdk/'Lib'/ver/'ucrt/x64',sdk/'Lib'/ver/'um/x64'])
    bin=ms/'bin/Hostx64/x64'
    env['PATH']=str(bin)+';'+env['PATH']
    compiler=str(bin/'cl.exe')
if not compiler:
    raise SystemExit('Run with a C++ compiler on PATH.')
with tempfile.TemporaryDirectory() as temp:
    folder=Path(temp)
    (folder/'test.cpp').write_text(harness,encoding='utf8')
    flags=['/nologo','/EHsc','test.cpp'] if Path(compiler).stem=='cl' else ['-std=c++17','test.cpp','-o','test.exe']
    subprocess.run([compiler,*flags],cwd=temp,env=env,check=True)
    subprocess.run([folder/'test.exe'],cwd=temp,check=True,timeout=10)
    print('N1: age_ms gap_ms decision', flush=True)
    probe=(base.parent/'tests'/'n1.cpp').read_text(encoding='ascii')
    import re
    compact=lambda s: re.sub(r'\s+', '', s)
    predicate=compact(probe).split('boolallow=')[1].split(';')[0]
    period=compact(probe).split('HEARTBEAT=')[1].split(';')[0]
    if 'if('+predicate+')' not in compact(code) or 'HEARTBEAT='+period+',' not in compact(code):
        raise SystemExit('N1 test and firmware differ. Review the send condition.')
    (folder/'test.cpp').write_text(probe,encoding='ascii')
    subprocess.run([compiler,*flags],cwd=temp,env=env,check=True)
    subprocess.run([folder/'test.exe'],cwd=temp,check=True,timeout=10)
    print('PASS: 6 timing boundaries from Appendix A6')
