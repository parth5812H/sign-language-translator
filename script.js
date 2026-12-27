const video=document.getElementById('cam'),canvas=document.getElementById('overlay'),ctx=canvas.getContext('2d');
const detectedEl=document.getElementById('detected'),confEl=document.getElementById('confidence');
const sentenceEl=document.getElementById('sentence'),statusEl=document.getElementById('status');
const startBtn=document.getElementById('startBtn'),stopBtn=document.getElementById('stopBtn');
let camera=null,hands=null,sentence='',stableSign=null,stableSince=0,lastAdded='',lastAddedAt=0;
let motionTrail=[];let voteTrail=[]; // {x,y,t} of index/pinky tip for J and Z

// Landmark indices: thumb 4/3, index 8/6, middle 12/10, ring 16/14, pinky 20/18
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
// Smooth landmarks across frames to reduce jitter
let smoothLm=null;
function smooth(lm){
  if(!smoothLm||smoothLm.length!==lm.length){smoothLm=lm.map(p=>({...p}));return smoothLm;}
  const a=0.45;
  smoothLm=smoothLm.map((p,i)=>({x:p.x+(lm[i].x-p.x)*a,y:p.y+(lm[i].y-p.y)*a,z:(p.z||0)+(((lm[i].z||0)-(p.z||0))*a)}));
  return smoothLm;
}
// Hand size = wrist to middle-finger base; all thresholds scale with it
function handScale(lm){return Math.max(0.05,dist(lm[0],lm[9]));}
// Finger extension by joint angle: straight finger ~180deg, curled much less
function angle(a,b,c){
  const v1={x:a.x-b.x,y:a.y-b.y},v2={x:c.x-b.x,y:c.y-b.y};
  const m1=Math.hypot(v1.x,v1.y)||1,m2=Math.hypot(v2.x,v2.y)||1;
  return Math.acos(Math.max(-1,Math.min(1,(v1.x*v2.x+v1.y*v2.y)/(m1*m2))))*180/Math.PI;
}
function fingersUp(lm){
  const ext=(base,mid,tip)=>angle(lm[base],lm[mid],lm[tip])>150 && lm[tip].y<lm[base].y+0.02;
  return {
    thumb: angle(lm[2],lm[3],lm[4])>140 && dist(lm[4],lm[17])>dist(lm[3],lm[17]),
    index: ext(5,6,8),
    middle: ext(9,10,12),
    ring: ext(13,14,16),
    pinky: ext(17,18,20)
  };
}
// How curled is a finger: 0 = straight, 1 = fully folded into palm
function curl(lm,base,mid,tip){
  const a=angle(lm[base],lm[mid],lm[tip]);
  return Math.max(0,Math.min(1,(175-a)/110));
}
function classify(lm){
  const f=fingersUp(lm);
  const up=[f.index,f.middle,f.ring,f.pinky].filter(Boolean).length;
  const S=handScale(lm);
  const pinch=dist(lm[4],lm[8])<0.32*S;
  const thumbTip=lm[4];
  // Thumb position helpers
  const thumbAcross = thumbTip.x > lm[6].x && thumbTip.x < lm[14].x; // thumb over fingers (rough)
  if(f.thumb&&up===0&&lm[4].y<lm[5].y-0.55*S)return 'YES 👍';
  if(f.thumb&&f.index&&f.middle&&f.ring&&f.pinky)return 'HELLO ✋';
  if(pinch&&f.middle&&f.ring&&f.pinky)return 'F';
  if(f.thumb&&f.pinky&&!f.index&&!f.middle&&!f.ring)return 'Y';
  // D first: index up, middle/ring/pinky curled down to thumb (thumb may look 'up')
  if(f.index&&!f.middle&&!f.ring&&!f.pinky&&curl(lm,9,10,12)>0.45&&dist(lm[4],lm[12])<0.62*S)return 'D';
  if(f.thumb&&f.index&&!f.middle&&!f.ring&&!f.pinky)return 'L';
  // P: like K but hand pointing down
  if(!f.ring&&!f.pinky&&lm[8].y>lm[5].y+0.35*S&&lm[12].y>lm[9].y+0.35*S&&angle(lm[5],lm[6],lm[8])>140&&angle(lm[9],lm[10],lm[12])>140)return 'P';
  // K: index+middle up, thumb between them (thumb tip high)
  if(f.index&&f.middle&&!f.ring&&!f.pinky&&thumbTip.y<lm[10].y)return 'K';
  // R: index+middle crossed (tips closer than bases / swapped x)
  if(f.index&&f.middle&&!f.ring&&!f.pinky&&Math.abs(lm[8].x-lm[12].x)<Math.abs(lm[5].x-lm[9].x)*0.55)return 'R';
  if(!f.thumb&&f.index&&f.middle&&!f.ring&&!f.pinky){
    // U: together, V: apart
    return dist(lm[8],lm[12])<0.3*S?'U':'V';
  }
  if(!f.thumb&&f.index&&f.middle&&f.ring&&!f.pinky)return 'W';
  if(!f.thumb&&f.index&&f.middle&&f.ring&&f.pinky)return 'B';
  if(!f.thumb&&!f.index&&!f.middle&&!f.ring&&f.pinky)return 'I';
  if(f.index&&!f.middle&&!f.ring&&!f.pinky&&dist(lm[4],lm[12])<0.48*S)return 'D';
  // G/Q: index pointing sideways (tip level with base), thumb parallel
  if(!f.middle&&!f.ring&&!f.pinky&&Math.abs(lm[8].y-lm[5].y)<0.28*S&&Math.abs(lm[8].x-lm[5].x)>0.42*S){
    return lm[8].y>lm[0].y-0.05?'Q':'G';
  }
  // H: index+middle sideways
  if(f.index!==true&&!f.ring&&!f.pinky&&Math.abs(lm[8].y-lm[5].y)<0.32*S&&Math.abs(lm[12].y-lm[9].y)<0.32*S&&Math.abs(lm[8].x-lm[5].x)>0.42*S)return 'H';
  // X: index hooked (tip bent down toward palm, others closed)
  if(!f.middle&&!f.ring&&!f.pinky&&lm[8].y>lm[7].y&&lm[6].y<lm[5].y)return 'X';
  if(up===0){
    // C: all fingers half-curved (not tight fist), thumb and index form open C gap
    const avgCurl=(curl(lm,5,6,8)+curl(lm,9,10,12)+curl(lm,13,14,16)+curl(lm,17,18,20))/4;
    const thumbIndexGap=dist(lm[4],lm[8]);
    if(avgCurl>0.25&&avgCurl<0.78&&thumbIndexGap>0.55*S&&dist(lm[8],lm[0])>1.05*S)return 'C';
    // O: fingertips meet thumb in a circle
    if(dist(lm[4],lm[8])<0.38*S&&dist(lm[4],lm[12])<0.55*S)return 'O';
    // T: thumb tip poking up between index and middle
    if(thumbTip.y<lm[6].y&&thumbTip.x>Math.min(lm[5].x,lm[9].x)&&thumbTip.x<Math.max(lm[5].x,lm[9].x))return 'T';
    // M/N: thumb tucked under fingers — thumb tip hidden low near palm, fist tight
    if(thumbTip.y>lm[10].y){
      return thumbTip.x<lm[13].x?'M':'N';
    }
    // S: thumb across front of fingers
    if(thumbAcross&&thumbTip.y>lm[6].y)return 'S';
    // E: fingers tightly curled, fingertips down near palm
    if(lm[8].y>lm[6].y&&dist(lm[8],lm[0])<1.15*S)return 'E';
    const spread=dist(lm[8],lm[20]);
    if(spread>0.58*S&&avgCurl<0.78)return 'C';
    return 'A';
  }
  return null;
}

function detectMotion(lm){
  if(motionTrail.length<12)return null;
  const f=fingersUp(lm);
  const first=motionTrail[0],last=motionTrail[motionTrail.length-1];
  // Z: index finger draws Z — moves right, then diagonal down-left, then right
  if(f.index&&!f.middle&&!f.ring&&!f.pinky){
    const xs=motionTrail.map(p=>p.ix),ys=motionTrail.map(p=>p.iy);
    const xRange=Math.max(...xs)-Math.min(...xs);
    const yRange=Math.max(...ys)-Math.min(...ys);
    // path length vs straight distance: Z has a long zigzag path
    let path=0;for(let i=1;i<motionTrail.length;i++)path+=Math.hypot(motionTrail[i].ix-motionTrail[i-1].ix,motionTrail[i].iy-motionTrail[i-1].iy);
    // direction changes in x: right -> left -> right (mirrored camera, accept either)
    let changes=0,prevDir=0;
    for(let i=2;i<motionTrail.length;i++){
      const dx=motionTrail[i].ix-motionTrail[i-2].ix;
      if(Math.abs(dx)>0.012){const dir=Math.sign(dx);if(prevDir&&dir!==prevDir)changes++;prevDir=dir;}
    }
    if(xRange>0.14&&yRange>0.07&&path>0.42&&changes>=2){
      motionTrail=[];return 'Z';
    }
  }
  // J: pinky up, hand moves down then curves sideways (hook)
  if(!f.index&&!f.middle&&!f.ring&&f.pinky){
    const ys=motionTrail.map(p=>p.py),xs=motionTrail.map(p=>p.px);
    const yDrop=Math.max(...ys)-ys[0];
    const xShift=Math.abs(xs[xs.length-1]-xs[0]);
    let path=0;for(let i=1;i<motionTrail.length;i++)path+=Math.hypot(motionTrail[i].px-motionTrail[i-1].px,motionTrail[i].py-motionTrail[i-1].py);
    if(yDrop>0.1&&xShift>0.05&&path>0.2){
      motionTrail=[];return 'J';
    }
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
    const lm=smooth(res.multiHandLandmarks[0]);
    draw(lm);
    const nowMs=Date.now();
    motionTrail.push({ix:lm[8].x,iy:lm[8].y,px:lm[20].x,py:lm[20].y,t:nowMs});
    motionTrail=motionTrail.filter(p=>nowMs-p.t<1400);
    lastLm=lm;
    let rawSign=templateMatch(lm)||classify(lm);
    const motionSign=detectMotion(lm);
    if(motionSign)rawSign=motionSign;
    // Majority vote: sign must dominate recent frames (kills flicker between similar letters)
    voteTrail.push(rawSign);if(voteTrail.length>9)voteTrail.shift();
    const counts={};voteTrail.forEach(v=>{if(v)counts[v]=(counts[v]||0)+1;});
    let sign=null,best=0;
    for(const k in counts){if(counts[k]>best){best=counts[k];sign=k;}}
    if(motionSign)sign=motionSign;
    else if(best<5)sign=null;
    const now=Date.now();
    if(sign){
      detectedEl.textContent=sign;
      if(sign===stableSign){
        const held=now-stableSince;
        confEl.textContent=held>=900?'Added ✓':'Hold steady… '+Math.min(100,Math.round(held/9))+'% · match '+Math.round(best/9*100)+'%';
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

// Tutorial + practice mode
const ALPHABET=[
 ['A','Closed fist, thumb resting beside the fingers',true],
 ['B','Four fingers up together, thumb across the palm',true],
 ['C','Curve your hand into a C shape, like holding a glass',true],
 ['D','Index finger up, other fingertips touch the thumb',true],
 ['E','Fingers tightly curled, thumb tucked below',true],
 ['F','Index and thumb form an OK circle, other three fingers up',true],
 ['G','Index finger pointing sideways, thumb parallel to it',true],
 ['H','Index and middle fingers pointing sideways, together',true],
 ['I','Only the pinky finger up',true],
 ['J','Pinky up, then draw a J shape in the air (motion)',true],
 ['K','Index and middle up like a V, thumb between them',true],
 ['L','Index up, thumb out to the side — an L shape',true],
 ['M','Fist with thumb tucked under three fingers',true],
 ['N','Fist with thumb tucked under two fingers',true],
 ['O','All fingertips meet the thumb to form an O',true],
 ['P','Like K, but the hand points downward',true],
 ['Q','Like G, but pointing downward',true],
 ['R','Index and middle fingers crossed over each other',true],
 ['S','Closed fist, thumb across the front of the fingers',true],
 ['T','Thumb poking up between index and middle fingers',true],
 ['U','Index and middle fingers up, together',true],
 ['V','Index and middle fingers up, apart — peace sign',true],
 ['W','Three fingers up, spread apart',true],
 ['X','Index finger bent like a hook',true],
 ['Y','Thumb and pinky out, other fingers closed',true],
 ['Z','Draw a Z in the air with your index finger (motion)',true]
];
let target=null,score=0;
const grid=document.getElementById('alphabetGrid');
grid.innerHTML=ALPHABET.map(([l,d,ready])=>`
 <div class="letter-card">
   <span class="big">${l}</span> ${ready?'<span class="badge-ok">Camera ready</span>':''}
   <p>${d}</p>
   <button data-practice="${l}" ${ready?'':'disabled title="Camera cannot recognise this letter yet"'}>🎯 Practice ${l}</button>
 </div>`).join('');
function setTarget(l){
  target=l;
  document.getElementById('targetLetter').textContent=l||'—';
  statusEl.textContent=l?`Practice: show the sign for "${l}" to the camera and hold it for 1 second.`:'';
  window.scrollTo({top:0,behavior:'smooth'});
}
grid.querySelectorAll('[data-practice]').forEach(b=>b.addEventListener('click',()=>setTarget(b.dataset.practice)));
document.getElementById('randomTargetBtn').addEventListener('click',()=>{
  const ready=ALPHABET.filter(a=>a[2]).map(a=>a[0]);
  setTarget(ready[Math.floor(Math.random()*ready.length)]);
});
// Hook into detection: wrap onResults sign handling via MutationObserver on detected element
new MutationObserver(()=>{
  const sign=detectedEl.textContent.trim();
  if(target&&sign===target&&confEl.textContent.includes('Added')){
    score++;
    document.getElementById('practiceScore').textContent='Score: '+score;
    statusEl.textContent=`✅ Correct! "${target}" recognised. Score: ${score}`;
    speak('Correct! '+target);
    target=null;
    document.getElementById('targetLetter').textContent='—';
  }
}).observe(confEl,{childList:true,characterData:true,subtree:true});

// ---- Train My Hand: personal templates beat generic rules ----
let templates=JSON.parse(localStorage.getItem('signTemplates')||'{}');
let lastLm=null;
function normalizeLm(lm){
  const S=handScale(lm),w=lm[0];
  // mirror so left/right hand both work: thumb side determines flip
  const flip=lm[4].x>lm[17].x?-1:1;
  return lm.map(p=>[(p.x-w.x)*flip/S,(p.y-w.y)/S]);
}
function templateMatch(lm){
  const letters=Object.keys(templates).filter(l=>templates[l]&&templates[l].length);
  if(!letters.length)return null;
  const v=normalizeLm(lm);
  let best=null,bestD=1e9,secondD=1e9;
  for(const letter of letters){
    for(const sample of templates[letter]){
      let d=0;
      for(let i=0;i<21;i++){const dx=v[i][0]-sample[i][0],dy=v[i][1]-sample[i][1];d+=dx*dx+dy*dy;}
      d=Math.sqrt(d/21);
      if(d<bestD){secondD=bestD;bestD=d;best=letter;}
      else if(d<secondD){secondD=d;}
    }
  }
  // Accept only if close enough and clearly better than runner-up
  if(bestD<0.34&&bestD<secondD*0.88)return best;
  return null;
}
function refreshTrainInfo(){
  const counts=Object.entries(templates).map(([l,a])=>l+':'+a.length).join('  ');
  document.getElementById('trainInfo').textContent=counts?('Trained → '+counts):'No letters trained yet.';
}
document.getElementById('captureBtn').addEventListener('click',()=>{
  const letter=document.getElementById('trainLetter').value;
  if(!lastLm){statusEl.textContent='Turn the camera on and show a sign first, then press Capture.';return;}
  templates[letter]=templates[letter]||[];
  templates[letter].push(normalizeLm(lastLm));
  if(templates[letter].length>8)templates[letter].shift();
  localStorage.setItem('signTemplates',JSON.stringify(templates));
  refreshTrainInfo();
  statusEl.textContent=`✅ Sample saved for "${letter}" (${templates[letter].length}). Take 3-4 samples from different angles for better accuracy.`;
});
document.getElementById('clearTrainBtn').addEventListener('click',()=>{
  if(confirm('Delete all training data?')){templates={};localStorage.removeItem('signTemplates');refreshTrainInfo();}
});
refreshTrainInfo();

// ---- Text to Sign ----
const POSES={
 // [thumb,index,middle,ring,pinky] curl 0=straight 1=folded, plus thumb side offset
 A:{c:[.2,1,1,1,1],t:0},B:{c:[1,0,0,0,0],t:0},C:{c:[.5,.55,.55,.55,.55],t:-.4},
 D:{c:[.7,0,.9,.9,.9],t:.3},E:{c:[1,1,1,1,1],t:0},F:{c:[.8,.85,0,0,0],t:.4},
 G:{c:[.3,.1,1,1,1],t:0,rot:-80},H:{c:[1,.1,.1,1,1],t:0,rot:-80},
 I:{c:[1,1,1,1,0],t:0},J:{c:[1,1,1,1,0],t:0,motion:'J'},
 K:{c:[.4,0,0,1,1],t:.2},L:{c:[0,0,1,1,1],t:-1},
 M:{c:[1,1,1,1,.6],t:.2},N:{c:[1,1,1,.6,.6],t:.2},
 O:{c:[.75,.75,.75,.75,.75],t:.5},P:{c:[.4,0,0,1,1],t:.2,rot:160},
 Q:{c:[.3,.1,1,1,1],t:0,rot:170},R:{c:[1,0,0,1,1],t:0,cross:true},
 S:{c:[.6,1,1,1,1],t:.6},T:{c:[.3,1,1,1,1],t:.35},
 U:{c:[1,0,0,1,1],t:0,together:true},V:{c:[1,0,0,1,1],t:0},
 W:{c:[1,0,0,0,1],t:0},X:{c:[1,.55,1,1,1],t:0},
 Y:{c:[0,1,1,1,0],t:-1},Z:{c:[1,0,1,1,1],t:0,motion:'Z'},
 HELLO:{c:[0,0,0,0,0],t:-.7},YES:{c:[0,1,1,1,1],t:0},
 NO:{c:[.8,.8,.8,1,1],t:.3},'THANK YOU':{c:[.6,0,0,0,0],t:0},
 'I LOVE YOU':{c:[0,0,1,1,0],t:-1},STOP:{c:[0,0,0,0,0],t:-.7}
};
function drawSignHand(pose,label,motionT){
  const cv=document.getElementById('signCanvas'),ctx=cv.getContext('2d');
  const W=cv.width,H=cv.height;
  ctx.clearRect(0,0,W,H);
  // soft backdrop circle
  ctx.fillStyle='rgba(56,189,248,.08)';
  ctx.beginPath();ctx.arc(W/2,H/2+18,168,0,7);ctx.fill();
  ctx.save();ctx.translate(W/2,H/2+52);
  if(pose.motion==='Z'&&motionT!=null){
    const p=motionT;let x,y;
    if(p<.33){x=-70+140*(p/.33);y=-90;}
    else if(p<.66){const q=(p-.33)/.33;x=70-140*q;y=-90+80*q;}
    else{const q=(p-.66)/.34;x=-70+140*q;y=-10;}
    ctx.translate(x*.5,y*.3);
  }
  if(pose.motion==='J'&&motionT!=null)ctx.translate(Math.sin(motionT*Math.PI)*30,motionT*38);
  ctx.rotate((pose.rot||0)*Math.PI/180);
  const skin='#f4c99b',shade='#e8b07e',line='#a96f3d';
  const fingers=[
    {x:-54+(pose.t||0)*-30,y:26,len:82,w:31,ang:-58+(pose.t||0)*-30,curl:pose.c[0]},
    {x:-42,y:-34,len:98,w:26,ang:-6,curl:pose.c[1]},
    {x:-14,y:-40,len:110,w:26,ang:0,curl:pose.c[2]},
    {x:14,y:-38,len:100,w:25,ang:6,curl:pose.c[3]},
    {x:40,y:-30,len:78,w:22,ang:14,curl:pose.c[4]}
  ];
  if(pose.together){fingers[1].ang=-2;fingers[2].ang=2;}
  if(pose.cross){fingers[1].ang=13;fingers[2].ang=-13;}
  // fingers first (behind palm top edge)
  fingers.forEach((fg,i)=>{
    let x=fg.x,y=fg.y,ang=(fg.ang-90)*Math.PI/180;
    const segLens=[fg.len*.4,fg.len*.34,fg.len*.26];
    const pts=[[x,y]];
    segLens.forEach((L,si)=>{
      x+=Math.cos(ang)*L;y+=Math.sin(ang)*L;pts.push([x,y]);
      ang+=fg.curl*(si===0?0.62:1.0)*(i===0?0.65:1);
    });
    // outline pass then skin pass for clean edges
    for(const [col,extra] of [[line,5],[skin,0]]){
      ctx.strokeStyle=col;ctx.lineCap='round';ctx.lineJoin='round';
      for(let si=0;si<3;si++){
        ctx.lineWidth=fg.w*(1-si*.15)+extra;
        ctx.beginPath();ctx.moveTo(pts[si][0],pts[si][1]);ctx.lineTo(pts[si+1][0],pts[si+1][1]);ctx.stroke();
      }
    }
    // knuckle creases
    ctx.strokeStyle=shade;ctx.lineWidth=2.5;
    for(let si=1;si<3;si++){ctx.beginPath();ctx.arc(pts[si][0],pts[si][1],fg.w*(1-si*.15)/2.6,0.3,2.8);ctx.stroke();}
  });
  // palm over finger bases
  ctx.fillStyle=skin;ctx.strokeStyle=line;ctx.lineWidth=4;
  ctx.beginPath();ctx.roundRect(-58,-38,116,122,30);ctx.fill();ctx.stroke();
  // palm lines
  ctx.strokeStyle=shade;ctx.lineWidth=3;ctx.lineCap='round';
  ctx.beginPath();ctx.moveTo(-34,6);ctx.quadraticCurveTo(0,20,34,2);ctx.stroke();
  ctx.beginPath();ctx.moveTo(-30,34);ctx.quadraticCurveTo(2,46,30,34);ctx.stroke();
  // wrist
  ctx.fillStyle=skin;ctx.strokeStyle=line;
  ctx.beginPath();ctx.roundRect(-40,76,80,54,16);ctx.fill();ctx.stroke();
  ctx.restore();
  ctx.fillStyle='#7dd3fc';ctx.font='800 42px system-ui';ctx.textAlign='center';
  ctx.fillText(label,W/2,56);
}
let ttsTimer=null,ttsQueue=[],ttsIdx=0;
function ttsStep(){
  const speed=+document.getElementById('ttsSpeed').value;
  if(ttsIdx>=ttsQueue.length){
    document.getElementById('ttsCurrent').textContent='✅ Done';
    document.getElementById('ttsProgress').textContent='';
    ttsTimer=null;return;
  }
  const item=ttsQueue[ttsIdx];
  document.getElementById('ttsCurrent').textContent=item===' '?'␣ (space)':item;
  document.getElementById('ttsProgress').textContent=ttsQueue.map((q,i)=>i<ttsIdx?'·':q).join(' ');
  if(item===' '){drawSignHand({c:[1,1,1,1,1],t:0},'');}
  else{
    const pose=POSES[item]||POSES.A;
    if(pose.motion){
      const start=Date.now();
      const anim=()=>{
        const p=(Date.now()-start)/speed;
        if(p<1&&ttsTimer!==null){drawSignHand(pose,item,p);requestAnimationFrame(anim);}
      };
      anim();
    }else drawSignHand(pose,item,null);
  }
  ttsIdx++;
  ttsTimer=setTimeout(ttsStep,speed);
}
document.getElementById('ttsPlay').addEventListener('click',()=>{
  const raw=document.getElementById('ttsInput').value.trim().toUpperCase();
  if(!raw)return;
  clearTimeout(ttsTimer);ttsTimer=1;
  const words=raw.split(/\s+/);ttsQueue=[];
  words.forEach((w,wi)=>{
    if(POSES[w]&&w.length>1)ttsQueue.push(w);
    else w.split('').forEach(ch=>{if(/[A-Z]/.test(ch))ttsQueue.push(ch);});
    if(wi<words.length-1)ttsQueue.push(' ');
  });
  ttsIdx=0;ttsStep();
});
document.getElementById('ttsStop').addEventListener('click',()=>{
  clearTimeout(ttsTimer);ttsTimer=null;
  document.getElementById('ttsCurrent').textContent='—';
  document.getElementById('ttsProgress').textContent='';
});
drawSignHand(POSES.HELLO,'HELLO',null);
