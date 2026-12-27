const video=document.getElementById('cam'),canvas=document.getElementById('overlay'),ctx=canvas.getContext('2d');
const detectedEl=document.getElementById('detected'),confEl=document.getElementById('confidence');
const sentenceEl=document.getElementById('sentence'),statusEl=document.getElementById('status');
const startBtn=document.getElementById('startBtn'),stopBtn=document.getElementById('stopBtn');
let camera=null,hands=null,sentence='',stableSign=null,stableSince=0,lastAdded='',lastAddedAt=0;

// Landmark indices: thumb 4/3, index 8/6, middle 12/10, ring 16/14, pinky 20/18
function fingersUp(lm){
  return {
    thumb: Math.abs(lm[4].x-lm[17].x) > Math.abs(lm[3].x-lm[17].x),
    index: lm[8].y < lm[6].y,
    middle: lm[12].y < lm[10].y,
    ring: lm[16].y < lm[14].y,
    pinky: lm[20].y < lm[18].y
  };
}
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
function classify(lm){
  const f=fingersUp(lm);
  const up=[f.index,f.middle,f.ring,f.pinky].filter(Boolean).length;
  const pinch=dist(lm[4],lm[8])<0.06;
  if(f.thumb&&up===0&&lm[4].y<lm[3].y)return 'YES 👍';
  if(f.thumb&&f.index&&f.middle&&f.ring&&f.pinky)return 'HELLO ✋';
  if(pinch&&f.middle&&f.ring&&f.pinky)return 'F';
  if(f.thumb&&f.pinky&&!f.index&&!f.middle&&!f.ring)return 'Y';
  if(f.thumb&&f.index&&!f.middle&&!f.ring&&!f.pinky)return 'L';
  if(!f.thumb&&f.index&&f.middle&&!f.ring&&!f.pinky)return 'V';
  if(!f.thumb&&f.index&&f.middle&&f.ring&&!f.pinky)return 'W';
  if(!f.thumb&&f.index&&f.middle&&f.ring&&f.pinky)return 'B';
  if(!f.thumb&&!f.index&&!f.middle&&!f.ring&&f.pinky)return 'I';
  if(f.index&&!f.middle&&!f.ring&&!f.pinky&&dist(lm[4],lm[12])<0.09)return 'D';
  if(up===0&&!f.thumb){
    const spread=dist(lm[8],lm[20]);
    return spread>0.11?'C':'A';
  }
  return null;
}
function draw(lm){
  canvas.width=video.videoWidth||640;canvas.height=video.videoHeight||480;
  ctx.clearRect(0,0,canvas.width,canvas.height);
  const conns=[[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
  ctx.strokeStyle='rgba(56,189,248,.85)';ctx.lineWidth=3;
  conns.forEach(([a,b])=>{ctx.beginPath();ctx.moveTo(lm[a].x*canvas.width,lm[a].y*canvas.height);ctx.lineTo(lm[b].x*canvas.width,lm[b].y*canvas.height);ctx.stroke();});
  ctx.fillStyle='#f472b6';
  lm.forEach(p=>{ctx.beginPath();ctx.arc(p.x*canvas.width,p.y*canvas.height,4,0,7);ctx.fill();});
}
function speak(text){
  if(!text.trim())return;
  const u=new SpeechSynthesisUtterance(text);
  u.lang='en-IN';u.rate=0.95;
  speechSynthesis.cancel();speechSynthesis.speak(u);
}
function renderSentence(){
  sentenceEl.textContent=sentence||'Your translated text will appear here…';
}
function onResults(res){
  if(res.multiHandLandmarks&&res.multiHandLandmarks.length){
    const lm=res.multiHandLandmarks[0];
    draw(lm);
    const sign=classify(lm);
    const now=Date.now();
    if(sign){
      detectedEl.textContent=sign;
      if(sign===stableSign){
        const held=now-stableSince;
        confEl.textContent=held>=900?'Added ✓':'Hold steady… '+Math.min(100,Math.round(held/9))+'%';
        if(held>=900&&(sign!==lastAdded||now-lastAddedAt>1600)){
          const text=sign.replace(/[^A-Z]/g,'');
          sentence+=(sentence&&text.length>1?' ':'')+text+(text.length>1?' ':'');
          lastAdded=sign;lastAddedAt=now;stableSince=now;
          renderSentence();
          if(document.getElementById('autoSpeak').checked)speak(text);
        }
      }else{stableSign=sign;stableSince=now;confEl.textContent='Hold steady…';}
    }else{detectedEl.textContent='?';confEl.textContent='Sign not recognised';stableSign=null;}
  }else{
    ctx.clearRect(0,0,canvas.width,canvas.height);
    detectedEl.textContent='—';confEl.textContent='Show your hand to the camera';stableSign=null;
  }
}
startBtn.addEventListener('click',async()=>{
  try{
    statusEl.textContent='Loading hand-tracking model…';
    hands=new Hands({locateFile:f=>`https://cdn.jsdelivr.net/npm/@mediapipe/hands/${f}`});
    hands.setOptions({maxNumHands:1,modelComplexity:1,minDetectionConfidence:0.6,minTrackingConfidence:0.6});
    hands.onResults(onResults);
    camera=new Camera(video,{onFrame:async()=>{await hands.send({image:video});},width:640,height:480});
    await camera.start();
    document.getElementById('camPlaceholder').style.display='none';
    startBtn.disabled=true;stopBtn.disabled=false;
    statusEl.textContent='Camera on. Show a sign and hold it for 1 second.';
  }catch(e){
    statusEl.textContent='Camera could not start. Allow camera permission and use HTTPS or localhost.';
  }
});
stopBtn.addEventListener('click',()=>{
  if(camera)camera.stop();
  if(video.srcObject)video.srcObject.getTracks().forEach(t=>t.stop());
  ctx.clearRect(0,0,canvas.width,canvas.height);
  document.getElementById('camPlaceholder').style.display='flex';
  startBtn.disabled=false;stopBtn.disabled=true;
  detectedEl.textContent='—';confEl.textContent='';
  statusEl.textContent='Camera stopped.';
});
document.getElementById('speakBtn').addEventListener('click',()=>speak(sentence));
document.getElementById('spaceBtn').addEventListener('click',()=>{sentence+=' ';renderSentence();});
document.getElementById('backBtn').addEventListener('click',()=>{sentence=sentence.slice(0,-1);renderSentence();});
document.getElementById('clearBtn').addEventListener('click',()=>{sentence='';renderSentence();});
