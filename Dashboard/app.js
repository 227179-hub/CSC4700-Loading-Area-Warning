/* The broker credentials remain only in this browser page's memory. */
let client=null, receivedAt=0, lastState=null, previewMode=false;
const $=id=>document.getElementById(id);
const STALE_MS=5000, ACK_TIMEOUT_MS=5000;
const STALE_MESSAGE='Device data is stale. Current buzzer status cannot be confirmed.';
let pending=null;
function isCounter(value){
  return Number.isInteger(value) && value>=0 && value<=0xffffffff;
}
// Both ESP32 counters are uint32_t. Gaps are normal: sampling is faster
// than publishing. Accept forward movement across wrap, never equality.
function advances(value,previous){
  const delta=(value-previous)>>>0;
  return delta>0 && delta<0x80000000;
}
function ackStatus(text='',error=false){
  $('ackStatus').textContent=text;
  $('ackStatus').className=error?'error':'';
}
function clearData(message){
  const interrupted=!!pending;
  pending=null;
  ackStatus(interrupted?'Connection lost. Silence was not confirmed.':'',interrupted);
  receivedAt=0;lastState=null;render();$('message').textContent=message;
}
function render(){
  const now=Date.now();
  const fresh=lastState!==null && (previewMode || now-receivedAt<STALE_MS);
  if(!fresh && lastState!==null){
    lastState=null;
    receivedAt=0;
    $('message').textContent=STALE_MESSAGE;
    ackStatus();
  }
  if(pending && (!fresh || now>=pending.deadline)){
    pending=null;
    ackStatus(fresh?'No confirmation within 5 seconds. Check the device before retrying.':'Device updates stopped. Silence was not confirmed.',true);
  }
  $('ack').disabled=!(fresh && !previewMode && !pending && client?.connected && lastState.state==='warning' && !lastState.muted);
  $('ack').textContent=pending?'Waiting for device…':fresh && lastState.muted?'Buzzer silenced':'Acknowledge alert';
  $('fresh').textContent=previewMode?'OFFLINE SAMPLE · NOT DEVICE DATA':fresh?'Updated '+new Date(receivedAt).toLocaleTimeString():'No recent device message';
  if(!fresh){$('state').textContent='OFFLINE / STALE';$('state').className='unknown';$('distance').textContent='—';$('motion').textContent='—';$('buzzer').textContent='unknown';return;}
  $('state').textContent=lastState.state.toUpperCase();$('state').className=lastState.state;
  $('distance').textContent=lastState.distance_valid && typeof lastState.distance_cm==='number'?lastState.distance_cm.toFixed(1)+' cm':'N/A';
  $('motion').textContent=lastState.motion?'DETECTED':'NO EVENT';
  $('buzzer').textContent=lastState.state==='warning'?(lastState.muted?'temporarily silenced':'on'):'off';
}
$('form').addEventListener('submit',event=>{
  event.preventDefault();
  if(typeof mqtt==='undefined'){$('message').textContent='Local MQTT library unavailable.';return;}
  previewMode=false;
  if(client){const old=client;client=null;old.end(true);}
  clearData('Connecting...');
  const token=$('token').value.trim(),prefix='csc4700/loading-demo';
  if (!token) return;
  const active=client=mqtt.connect('wss://mqtt.flespi.io:443',{username:token,clientId:'loading-web-'+Math.random().toString(16).slice(2),connectTimeout:10000,reconnectPeriod:3000,clean:true,queueQoSZero:false});
  // Keep the last accepted counters across stale periods and automatic
  // reconnects. Only an explicit Connect starts a new device session.
  let lastAccepted=null;
  $('token').value='';
  active.on('connect',()=>{
    if(active!==client)return;
    $('connection').textContent='CONNECTED';
    $('message').textContent='Waiting for the next device update.';
    active.subscribe(prefix+'/state',{qos:0},(err,grants)=>{
      if(active!==client)return;
      if(err || grants?.[0]?.qos===128)clearData('Subscription refused. Check the token permissions.');
    });
  });
  active.on('message',(topic,payload,packet)=>{
    if(active!==client || !active.connected || topic!==prefix+'/state' || packet?.retain)return;
    // Expire the old reading even when a background tab delayed its timer.
    render();
    try{
      const v=JSON.parse(payload.toString());
      if(!isCounter(v.device_seq) || !isCounter(v.uptime_ms)
        || !['normal','warning','unknown'].includes(v.state) || typeof v.motion!=='boolean'
        || typeof v.distance_valid!=='boolean' || typeof v.muted!=='boolean'
        || (v.distance_valid?!Number.isFinite(v.distance_cm):v.distance_cm!==null)
        || (v.state==='unknown')===v.distance_valid || (v.muted && v.state!=='warning')
        || (v.state==='warning' && !v.motion))throw Error();
      if(lastAccepted){
        const seqNew=advances(v.device_seq,lastAccepted.device_seq);
        const timeNew=advances(v.uptime_ms,lastAccepted.uptime_ms);
        if(!seqNew || !timeNew){
          if(!lastState && v.device_seq<lastAccepted.device_seq && v.uptime_ms<lastAccepted.uptime_ms){
            $('message').textContent=STALE_MESSAGE+' Counters decreased. If the ESP32 restarted, enter the dashboard token and click Connect again.';
          }
          return;
        }
      }
      lastAccepted=v;
      if(v.state!=='warning' || v.muted){
        pending=null;
        ackStatus();
      }
      lastState=v;
      receivedAt=Date.now();
      $('message').textContent=v.muted?'Device confirmed buzzer silence.':'Live message received.';
      render();
    }catch(e){
      if(lastState || !lastAccepted)$('message').textContent='Ignored invalid device message.';
    }
  });
  active.on('error',()=>{if(active===client)$('message').textContent='Connection error. Check the network and dashboard token.';});
  active.on('close',()=>{if(active===client){$('connection').textContent='DISCONNECTED';clearData('Connection closed or reconnecting.');}});
  $('ack').onclick=()=>{
    render();
    if(client!==active || !active.connected || $('ack').disabled)return;
    const request=pending={deadline:Date.now()+ACK_TIMEOUT_MS};
    ackStatus('Waiting up to 5 seconds for the device to report silence.');
    render();
    // QoS 0 publish success alone does not confirm a change on the ESP32.
    function published(err){
      if(!err || client!==active || pending!==request)return;
      pending=null;
      ackStatus('Command failed. Check the connection before retrying.',true);
      render();
    }
    try{active.publish(prefix+'/command','ack',{qos:0,retain:false},published);}
    catch(error){published(error);}
  };
});
$('disconnect').onclick=()=>{if(client)client.end(true);client=null;previewMode=false;$('connection').textContent='DISCONNECTED';clearData('Disconnected.');};
function preview(state,distance,motion){
 pending=null;ackStatus();
 if(client)client.end(true);client=null;previewMode=true;receivedAt=Date.now();
 lastState={state,distance_valid:distance!==null,distance_cm:distance,motion,muted:false};
 $('connection').textContent='OFFLINE PREVIEW';$('message').textContent='Sample data only; not connected to Wokwi or the broker.';render();
}
$('demoNormal').onclick=()=>preview('normal',152.12,false);
$('demoWarning').onclick=()=>preview('warning',10.09,true);
$('demoUnknown').onclick=()=>preview('unknown',null,false);
setInterval(render,250);render();
