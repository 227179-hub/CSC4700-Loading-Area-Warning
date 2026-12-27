const fs=require('fs'), vm=require('vm'), assert=require('assert'), path=require('path');
const ids=['ack','ackStatus','fresh','state','distance','motion','buzzer','message','connection','form','url','token','prefix','disconnect','demoNormal','demoWarning','demoUnknown'];
const el=Object.fromEntries(ids.map(id=>[id,{value:'',textContent:'',disabled:false,handlers:{},addEventListener(k,f){this.handlers[k]=f}}]));
el.url.value='wss://mqtt.flespi.io:443';el.token.value='local-test-only';el.prefix.value='csc4700/loading-demo';
let now=1000, instance;
const fakeMqtt={connect(){instance={connected:true,events:{},on(k,f){this.events[k]=f;return this},subscribe(t,o,cb){this.topic=t;cb(null)},publish(t,p,o,cb){this.published={t,p,o};cb(null)},end(){this.connected=false}};return instance;}};
const context={document:{getElementById:id=>el[id]},mqtt:fakeMqtt,Date:class extends Date{static now(){return now}},Math,JSON,setInterval:()=>{},console};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../Dashboard/app.js'),'utf8'),context);
assert.equal(el.state.textContent,'OFFLINE / STALE');assert.equal(el.ack.disabled,true);
el.form.handlers.submit({preventDefault(){}});assert.equal(el.token.value,'');instance.events.connect();assert.equal(instance.topic,'csc4700/loading-demo/state');
const payload={device_seq:100,uptime_ms:20000,state:'warning',distance_valid:true,distance_cm:10.09,motion:true,muted:false};
instance.events.message('csc4700/loading-demo/state',Buffer.from(JSON.stringify(payload)));
assert.equal(el.state.textContent,'WARNING');assert.equal(el.distance.textContent,'10.1 cm');assert.equal(el.ack.disabled,false);
const send=(patch={},packet={})=>instance.events.message(instance.topic,Buffer.from(JSON.stringify({...payload,...patch})),packet);
function frames(patch={},packet={}){
  payload.device_seq+=5;payload.uptime_ms+=1000;
  send(patch,packet);
}
const tick=ms=>{now+=ms;vm.runInNewContext('render()',context);};
const sent=[];
instance.publish=(t,p,o,cb)=>sent.push({t,p,o,cb});
el.ack.onclick(); el.ack.onclick();
assert.equal(sent.length,1);assert.equal(sent[0].t,'csc4700/loading-demo/command');assert.equal(sent[0].p,'ack');
assert.equal(sent[0].o.retain,false);assert.equal(sent[0].o.qos,0);
assert(el.ack.disabled);assert.match(el.ack.textContent,/Waiting/);assert.equal(el.buzzer.textContent,'on');
tick(1000);frames();assert(el.ack.disabled);
send({muted:true});assert.equal(el.buzzer.textContent,'on');assert.match(el.ack.textContent,/Waiting/);
frames({muted:true},{retain:true});assert.equal(el.buzzer.textContent,'on');
frames({muted:true});assert(el.ack.disabled);assert.equal(el.buzzer.textContent,'temporarily silenced');
sent[0].cb(Error('late'));assert.equal(el.ackStatus.textContent,'');
frames();assert(!el.ack.disabled);
el.ack.onclick();sent[1].cb(null);tick(4000);frames();tick(999);assert(el.ack.disabled);
tick(1);assert(!el.ack.disabled);assert.match(el.ackStatus.textContent,/No confirmation/);
frames();assert.match(el.ackStatus.textContent,/No confirmation/);
el.ack.onclick();sent[1].cb(Error('old error'));assert(el.ack.disabled);
sent[2].cb(Error('failed'));assert(!el.ack.disabled);assert.match(el.ackStatus.textContent,/failed/);
el.ack.onclick();frames({state:'unknown',distance_valid:false,distance_cm:null});
assert(el.ack.disabled);assert.equal(el.ackStatus.textContent,'');assert.equal(el.distance.textContent,'N/A');
frames();assert(!el.ack.disabled);el.ack.onclick();frames({state:'normal',motion:false});
assert(el.ack.disabled);assert.equal(el.ackStatus.textContent,'');
frames();el.ack.onclick();instance.events.close();assert(el.ack.disabled);
assert.match(el.ackStatus.textContent,/not confirmed/);
instance.events.connect();assert(el.ack.disabled);frames();assert(!el.ack.disabled);
el.ack.onclick();
now+=5001;vm.runInNewContext('render()',context);assert.equal(el.state.textContent,'OFFLINE / STALE');assert.equal(el.ack.disabled,true);
assert.match(el.message.textContent,/stale/i);
instance.events.message(instance.topic,Buffer.from('{broken'));assert.match(el.message.textContent,/stale/i);
send();assert(el.ack.disabled);assert.equal(el.state.textContent,'OFFLINE / STALE');
frames({muted:true});assert.match(el.message.textContent,/confirmed buzzer silence/);
tick(4500);
for(const patch of [
  {}, {device_seq:payload.device_seq-5,uptime_ms:payload.uptime_ms-1000},
  {uptime_ms:payload.uptime_ms+1000}, {device_seq:payload.device_seq+5},
  {device_seq:payload.device_seq+5,uptime_ms:payload.uptime_ms-1000},
  {device_seq:payload.device_seq-5,uptime_ms:payload.uptime_ms+1000}
]){
  send(patch);
  assert.equal(el.buzzer.textContent,'temporarily silenced');assert(el.ack.disabled);
}
tick(499);assert.equal(el.state.textContent,'WARNING');
tick(1);assert.equal(el.state.textContent,'OFFLINE / STALE');
assert.match(el.message.textContent,/stale/i);assert.doesNotMatch(el.message.textContent,/confirmed buzzer silence/);
assert.equal(el.buzzer.textContent,'unknown');assert.equal(el.ack.textContent,'Acknowledge alert');
assert.equal(el.ackStatus.textContent,'');assert(el.ack.disabled);
const count=sent.length;
send();el.ack.onclick();assert.equal(sent.length,count);
frames();assert(!el.ack.disabled);
for(const key of ['device_seq','uptime_ms']){
  for(const value of [undefined,null,-1,1.25,'125',4294967296]){
    send({device_seq:payload.device_seq+5,uptime_ms:payload.uptime_ms+1000,[key]:value,muted:true});
    assert.equal(el.message.textContent,'Ignored invalid device message.');
    assert.equal(el.buzzer.textContent,'on');
  }
}
// Stale and reconnect must not discard the last accepted counters.
tick(4500);send();tick(500);assert(el.ack.disabled);
instance.events.close();instance.events.connect();send();assert(el.ack.disabled);
send({device_seq:5,uptime_ms:1000});assert(el.ack.disabled);assert.match(el.message.textContent,/restarted/);
frames();assert(!el.ack.disabled);
const reconnect=()=>{
  el.token.value='local-test-only';el.form.handlers.submit({preventDefault(){}});
  instance.events.connect();
};
reconnect();send({device_seq:5,uptime_ms:1000});assert(!el.ack.disabled);
reconnect();send({device_seq:0xfffffffe,uptime_ms:0xffffff00});
send({device_seq:3,uptime_ms:744,muted:true});assert.equal(el.buzzer.textContent,'temporarily silenced');
send({device_seq:0xfffffffe,uptime_ms:0xffffff00});assert(el.ack.disabled);
now+=5000;send({device_seq:3,uptime_ms:744});assert.equal(el.state.textContent,'OFFLINE / STALE');
assert.match(el.message.textContent,/stale/i);
console.log('PASS: duplicate, reordered, missing and invalid counters, 5 s mute expiry display, delayed timer, automatic reconnect, deliberate restart and uint32 wrap');
el.demoWarning.onclick();assert.equal(el.connection.textContent,'OFFLINE PREVIEW');assert.equal(el.ack.disabled,true);assert.equal(el.fresh.textContent,'OFFLINE SAMPLE · NOT DEVICE DATA');
console.log('PASS: offline and live rendering, ACK double click, retained packet, unmuted updates, device confirmation, timeout, retry, late callbacks, publish error, fault, normal, disconnect, stale data, malformed input and offline preview');
