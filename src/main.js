const { listen } = window.__TAURI__.event;
const { invoke } = window.__TAURI__.core;

const CONFIG = {
  bubble:    180,
  farDist:   380,
  patience:  5500,
  veryFarDist: 900,
  veryFarPatience: 3700,
  walkSpeed: 1.1,
  sleepAfter:18000,
  hitPad:    46,
};
const DEBUG = false;

const cv = document.getElementById('stage');
const ctx = cv.getContext('2d');
let W = 0, H = 0, DPR = Math.min(window.devicePixelRatio || 1, 2);
function resize(){ W=innerWidth; H=innerHeight; cv.width=W*DPR; cv.height=H*DPR;
  cv.style.width=W+'px'; cv.style.height=H+'px'; ctx.setTransform(DPR,0,0,DPR,0,0);
  ctx.imageSmoothingEnabled=false; }
addEventListener('resize', resize); resize();

const _raw = (localStorage.getItem('pugtopLang') || navigator.language || 'en').toLowerCase();
const LANG = _raw.startsWith('ru') ? 'ru' : _raw.startsWith('zh') ? 'zh' : 'en';
const STR = {
  ru: { title:'Привет! Это MeowTop', lead:'Не обижайте меня ♥',
        text:'Я живу на вашем экране, слежу за курсором и иногда засыпаю.',
        keys:[ {c:['Ctrl','Alt','S'], d:'режим фокуса — усыпить, чтобы не мешала'},
               {c:['Ctrl','Alt','H'], d:'спрятать / показать'},
               {c:['Ctrl','Alt','Q'], d:'выйти'},
               {c:['ЛКМ'], d:'зажми на кошке — взять и перенести'} ] },
  en: { title:"Hi! I'm MeowTop", lead:"Please don’t hurt me ♥",
        text:'I live on your screen, follow your cursor and sometimes take a nap.',
        keys:[ {c:['Ctrl','Alt','S'], d:"focus mode — put me to sleep so I don’t bother you"},
               {c:['Ctrl','Alt','H'], d:'hide / show'},
               {c:['Ctrl','Alt','Q'], d:'quit'},
               {c:['LMB'], d:'hold on me — pick up & carry'} ] },
  zh: { title:'你好！我是 MeowTop', lead:'请不要欺负我 ♥',
        text:'我住在你的屏幕上，会跟着光标，有时打个盹。',
        keys:[ {c:['Ctrl','Alt','S'], d:'专注模式 — 让我睡觉，不打扰你'},
               {c:['Ctrl','Alt','H'], d:'隐藏 / 显示'},
               {c:['Ctrl','Alt','Q'], d:'退出'},
               {c:['左键'], d:'长按我 — 拿起并移动'} ] },
};
const helloEl = document.getElementById('hello');
if(helloEl){
  const t = STR[LANG];
  document.getElementById('helloTitle').textContent = t.title;
  document.getElementById('helloText').innerHTML = '<b class="hello-lead">'+t.lead+'</b><br>'+t.text;
  document.getElementById('helloKeys').innerHTML = t.keys.map(k =>
    '<li><span class="combo">'+k.c.map(x=>'<kbd>'+x+'</kbd>').join('')+'</span> '+k.d+'</li>').join('');
  setTimeout(() => { helloEl.style.animation='none'; helloEl.classList.add('hide'); }, 8000);
  setTimeout(() => helloEl.remove(), 8800);
}

let cx = W*0.6, cy = H*0.4, pcx = cx, pcy = cy, lastMove = performance.now();
listen('cursor', (e) => {
  const [x, y] = e.payload;
  cx = x; cy = y;
  if (Math.hypot(cx-pcx, cy-pcy) > 1.5) lastMove = performance.now();
  pcx = cx; pcy = cy;
});

let interactive = false;
function setInteractive(on){ if(on!==interactive){ interactive=on; invoke('set_interactive',{on}); } }

let rightHeld=false, listenUntil=0, purrUntil=0, purrStart=0;

let pawreachUntil=0, pawreachNext=0;
const STRETCH_DUR=4400;

let over=false, grabHoldStart=0, grabbed=false, droppedUntil=0;
const GRAB_HOLD=350, DROP_SIT=5000;

let focusMode=false;
listen('toggle-focus', () => { focusMode = !focusMode; });
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('mousedown', e => {
  if(e.button===2) rightHeld=true;
  else if(e.button===0 && over && !grabbed) grabHoldStart=performance.now();
});
addEventListener('mouseup',   e => {
  if(e.button===2){ rightHeld=false; listenUntil=performance.now()+1300; }
  else if(e.button===0){
    if(grabbed){ grabbed=false; droppedUntil=performance.now()+DROP_SIT;
      pug.y += (FOOT-CARRY_TOP)*SPR;
    }
    grabHoldStart=0;
  }
});
addEventListener('dblclick',  () => { if(!grabbed){ purrUntil=performance.now()+2600; purrStart=performance.now(); } });

const pug = { x:130, y:170, vx:0, vy:0, facing:1 };
purrUntil = performance.now()+4000; purrStart = performance.now();
let walkPhase=0, walking=false, farTimer=0, alertUntil=0, lastState='rest';
let blinkAt=performance.now()+2500, blinking=false, blinkEnd=0;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

const SHEET = {
  rest:    { east: 1, west: 1, fps: 0 },
  walk:    { east: 6, west: 5, fps: 6 },
  listen:  { east: 5, west: 5, fps: 6, pp: true },
  stretch: { east: 6, west: 6, fps: 8, pp: true },
  pawreach:{ east: 6, west: 6, fps: 8, pp: true },
  purr:    { east: 1, west: 1, fps: 0 },
  drowsy:  { east: 1, west: 1, fps: 0 },
  sleep:   { east: 1, west: 1, fps: 0 },
  carry:   { south: 1, fps: 0 },
};
const SPRITES = {};
let spritesLoaded = 0, spritesTotal = 0;
for (const st in SHEET) {
  SPRITES[st] = {};
  for (const dir of ['east','west','south']) {
    const n = SHEET[st][dir]; if(!n) continue;
    SPRITES[st][dir] = [];
    for (let i=0; i<n; i++){
      spritesTotal++;
      const img = new Image();
      img.onload = () => spritesLoaded++;
      img.onerror = () => spritesLoaded++;
      img.src = `assets/sprites/${st}/${dir}/${i}.png`;
      SPRITES[st][dir].push(img);
    }
  }
}
const SPR = 160;
const FOOT = 0.72;
const CARRY_TOP = 0.315;

const ADJUST = {
  rest:    { scale: 1.00, foot: 0.750 },
  walk:    { scale: 0.95, foot: 0.745 },
  listen:  { scale: 1.00, foot: 0.750 },
  stretch: { scale: 1.00, foot: 0.750 },
  pawreach:{ scale: 1.00, foot: 0.750 },
  purr:    { scale: 1.00, foot: 0.750 },
  drowsy:  { scale: 0.95, foot: 0.734 },
  sleep:   { scale: 0.80, foot: 0.773 },
  carry:   { scale: 1.00, foot: 0.773 },
};

function frameIdx(state, dir, now){
  const sh = SHEET[state];
  const fr = SPRITES[state] && SPRITES[state][dir];
  if(!sh || !fr || !(sh.fps>0) || fr.length<2) return 0;
  const n = fr.length, step = Math.floor(now/1000*sh.fps);
  if(sh.pp){ const per=2*n-2, p=((step%per)+per)%per; return p<n ? p : per-p; }
  return step % n;
}

function drawSprite(o, now, hop){
  const dir = o.state==='carry' ? 'south' : (pug.facing>=0 ? 'east' : 'west');
  const frames = SPRITES[o.state] && SPRITES[o.state][dir];
  const idx = frameIdx(o.state, dir, now);
  const img = frames && frames.length ? frames[idx] : null;
  if(!img || !img.complete || !img.naturalWidth){

    ctx.save();ctx.translate(pug.x,pug.y-hop);ctx.scale(pug.facing,1);drawPug(o);ctx.restore();
    return;
  }
  ctx.save();
  ctx.translate(pug.x, pug.y-hop);
  if(o.state==='carry'){
    const s = Math.sin(now/1000*6);
    ctx.scale(1 - s*0.10, 1 + s*0.16);
  }
  if(o.state==='purr') ctx.translate(Math.sin(now*0.03)*0.8, 0);
  if(frames.length===1 && o.state!=='walk' && o.state!=='carry'){
    const lie = (o.state==='drowsy'||o.state==='sleep');
    const amp = lie ? 0.035 : 0.016, sp = lie ? 1.5 : 2.3;
    const s = Math.sin(now/1000*sp);
    ctx.scale(1 - s*amp*0.5, 1 + s*amp);
  }
  const adj = ADJUST[o.state] || {scale:1, foot:FOOT};
  const size = SPR*adj.scale;
  const topOff = o.state==='carry' ? -size*CARRY_TOP : -size*adj.foot;
  ctx.drawImage(img, -size/2, topOff, size, size);
  ctx.restore();
}

const C={fawn:'#E4C08A',fawnD:'#CFA76B',mask:'#39322C',ear:'#4A4038',
  eye:'#241F1B',nose:'#1E1A17',tongue:'#E8798C'};
function ell(x,y,rx,ry){ctx.beginPath();ctx.ellipse(x,y,rx,ry,0,0,7);ctx.fill();}
function rr(x,y,w,h,r){h=Math.max(h,2);r=Math.min(r,w/2,h/2);ctx.beginPath();
  ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);
  ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath();ctx.fill();}
function drawHead(o,hx,hy,baseTilt){
  ctx.save();ctx.translate(hx,hy);ctx.rotate(baseTilt+o.headTilt+o.lookV*0.06);
  const ey=o.lookV*2.4;
  ctx.fillStyle=C.fawn;ell(0,0,22,21);
  ctx.fillStyle=C.mask;ell(9,5,15,14);
  ctx.fillStyle=C.ear;
  ctx.save();ctx.translate(-12,-14);ctx.rotate(-0.35);ell(0,0,7,12);ctx.restore();
  ctx.save();ctx.translate(12,-14);ctx.rotate(0.4-o.earPerk*0.95);ell(0,0,7,12);ctx.restore();
  ctx.strokeStyle='rgba(80,60,40,.35)';ctx.lineWidth=2;ctx.lineCap='round';
  ctx.beginPath();ctx.moveTo(-6,-10);ctx.quadraticCurveTo(2,-13,10,-10);ctx.stroke();
  const eyes=[[-2,-2+ey],[11,-1+ey]];
  if(o.eyeOpen<=0.06){ctx.strokeStyle=C.eye;ctx.lineWidth=2.4;eyes.forEach(p=>{
    ctx.beginPath();ctx.moveTo(p[0]-4,p[1]);ctx.lineTo(p[0]+4,p[1]);ctx.stroke();});}
  else{eyes.forEach(p=>{ctx.fillStyle=C.eye;const r=5*Math.max(0.35,o.eyeOpen);
    ell(p[0],p[1],5,r);ctx.fillStyle='#fff';ell(p[0]-1.6,p[1]-1.9,1.5,1.5);});}
  ctx.fillStyle=C.nose;ell(20,5,4.5,3.6);
  if(o.mouth>0.06){ctx.fillStyle='#3A2A28';ell(18,13,5+o.mouth*3,4+o.mouth*5);
    ctx.fillStyle=C.tongue;ell(18,15,3.5,3+o.mouth*2);}
  else{ctx.strokeStyle=C.eye;ctx.lineWidth=2;ctx.beginPath();
    ctx.moveTo(16,11);ctx.quadraticCurveTo(20,14,24,11);ctx.stroke();}
  ctx.restore();
}
function drawPug(o){
  const t=o.t, tail=o.tail;
  if(o.pose==='lie'){
    ctx.fillStyle=C.fawnD;ell(-6,-11,41,11);
    ctx.fillStyle=C.fawn;ell(-8,-15,38,13);ell(-30,-14,18,12);
    ctx.fillStyle=C.fawnD;rr(16,-8,11,8,3);rr(29,-8,11,8,3);
    ctx.save();ctx.translate(-44,-15);ctx.rotate(0.35+Math.sin(t*1.6)*0.06*tail);
    ctx.strokeStyle=C.fawn;ctx.lineWidth=7;ctx.lineCap='round';
    ctx.beginPath();ctx.arc(0,0,7,Math.PI*0.1,Math.PI*1.3);ctx.stroke();ctx.restore();
    drawHead(o,26,-18,-0.14);return;
  }
  const stand=o.pose==='stand', bb=-14;
  function leg(x,ph,far){const up=(stand&&o.moving)?Math.max(0,Math.sin(ph))*7:0;
    const sw=(stand&&o.moving)?Math.cos(ph)*2.5:0;
    ctx.fillStyle=far?C.fawnD:C.fawn;rr(x-4+sw,bb,8,(0-up)-bb,4);}
  const pA=o.walkPhase,pB=o.walkPhase+Math.PI;
  if(stand){leg(-24,pA,true);leg(10,pB,true);}
  ctx.save();ctx.translate(-46,-40);ctx.rotate(Math.sin(t*(tail>0.6?9:3))*0.5*tail);
  ctx.strokeStyle=C.fawn;ctx.lineWidth=7;ctx.lineCap='round';
  ctx.beginPath();ctx.arc(0,0,8,Math.PI*0.15,Math.PI*1.65);ctx.stroke();ctx.restore();
  ctx.fillStyle=C.fawn;
  if(stand){ell(-30,-32,22,22);ell(-6,-34,38,24);ell(16,-30,20,19);}
  else{ell(-24,-19,24,20);ell(-2,-34,28,24);ell(16,-34,20,20);}
  ctx.fillStyle=C.fawnD; if(stand)ell(-6,-24,34,12); else ell(-20,-11,20,10);
  if(stand){leg(16,pA,false);leg(-18,pB,false);}
  else{ctx.fillStyle=C.fawn;rr(9,-21,9,21,4);rr(20,-23,9,23,4);
    ctx.fillStyle=C.fawnD;ell(13,-2,10,4);ell(24,-3,10,4);}
  drawHead(o, stand?32:19, stand?-48:-55, 0);
}
function bubble(x,y,txt){
  ctx.fillStyle='#fff';ctx.strokeStyle='rgba(120,95,60,.28)';ctx.lineWidth=1.5;
  rr(x-15,y-12,30,26,9);ctx.stroke();
  ctx.beginPath();ctx.moveTo(x-5,y+13);ctx.lineTo(x,y+21);ctx.lineTo(x+5,y+13);
  ctx.closePath();ctx.fillStyle='#fff';ctx.fill();
  ctx.fillStyle='#C77A2E';ctx.font='700 16px system-ui';ctx.textAlign='center';
  ctx.fillText(txt,x,y+6);ctx.textAlign='start';
}

let prev=performance.now();
let lastDrawAt=0, lastKey='';
function frame(now){
  const dtms=Math.min(now-prev,50), dt=dtms/16.67; prev=now;
  const idle=now-lastMove;
  let dx=pug.x-cx, dy=pug.y-cy, dist=Math.hypot(dx,dy)||0.001;

  if(grabHoldStart && !grabbed && over && now-grabHoldStart>GRAB_HOLD) grabbed=true;
  const sitting = now<droppedUntil;
  if(grabbed){ pug.x=cx; pug.y=cy; pug.vx=0; pug.vy=0; walking=false; farTimer=0; }
  if(focusMode && !grabbed){ walking=false; farTimer=0; }

  if(!grabbed && !sitting && dist>CONFIG.farDist) farTimer+=dtms; else if(!grabbed) farTimer=Math.max(0,farTimer-dtms*2.2);

  const listening = rightHeld || now<listenUntil;
  const purr = now<purrUntil;
  const restGap = CONFIG.farDist*0.55;

  if(!walking && !listening && !purr && !grabbed && !sitting && !focusMode
     && idle < CONFIG.sleepAfter*0.40 && dist < CONFIG.bubble
     && now > pawreachNext && now >= pawreachUntil){
    pawreachUntil = now + 2800; pawreachNext = now + 15000;
  }
  const pawreaching = now < pawreachUntil;

  const patNow = dist>CONFIG.veryFarDist ? CONFIG.veryFarPatience : CONFIG.patience;
  if(!walking && !listening && !purr && !grabbed && !sitting && !focusMode && farTimer>patNow) walking=true;
  if(walking){
    const nd=[dx/dist,dy/dist];
    const tgt=[cx+nd[0]*restGap, cy+nd[1]*restGap];
    const tox=tgt[0]-pug.x, toy=tgt[1]-pug.y, need=Math.hypot(tox,toy);
    const mouseMoving = (now - lastMove) < 200;
    if(!mouseMoving && (need<12 || dist<restGap)){ walking=false; farTimer=0; }
    else{ const dr=[tox/need,toy/need];
      pug.vx+=(dr[0]*CONFIG.walkSpeed-pug.vx)*0.07*dt;
      pug.vy+=(dr[1]*CONFIG.walkSpeed-pug.vy)*0.07*dt; }
  }
  if(!walking){ pug.vx*=Math.pow(0.88,dt); pug.vy*=Math.pow(0.88,dt); }
  pug.x+=pug.vx*dt; pug.y+=pug.vy*dt;
  const spd=Math.hypot(pug.vx,pug.vy);

  let state;
  if(grabbed) state='carry';
  else if(focusMode) state='sleep';
  else if(listening) state='listen';
  else if(purr) state='purr';
  else if(walking) state='walk';
  else if(idle>CONFIG.sleepAfter) state='sleep';
  else if(idle>CONFIG.sleepAfter*0.55) state='drowsy';
  else if(idle>CONFIG.sleepAfter*0.55 - STRETCH_DUR) state='stretch';
  else if(pawreaching) state='pawreach';
  else state='rest';
  if((lastState==='sleep'||lastState==='drowsy') && state==='rest') alertUntil=now+1100;
  const alerting = now<alertUntil && state==='rest';
  lastState=state;

  if(state==='sleep' || state==='drowsy'){  }
  else if(walking && spd>0.15){ if(pug.vx>0.15)pug.facing=1; else if(pug.vx<-0.15)pug.facing=-1; }
  else if(Math.abs(cx-pug.x)>25) pug.facing = cx>pug.x?1:-1;

  if(!blinking && now>blinkAt){blinking=true;blinkEnd=now+120;}
  if(blinking && now>blinkEnd){blinking=false;blinkAt=now+2200+Math.random()*2800;}

  const o={t:now/1000, state, walkPhase, moving:false, pose:'sit', headTilt:0,
    eyeOpen:1, mouth:0, earPerk:0, tail:0.22, lookV:0};
  let hop=0;
  if(state==='walk'){o.pose='stand';o.moving=true;o.tail=0.4; walkPhase+=(0.08+spd*0.05)*dt;}
  if(state==='rest'){const yS=CONFIG.sleepAfter*0.30;
    if(idle>yS && idle<yS+900){o.mouth=1;o.eyeOpen=0.4;}}
  if(state==='drowsy'){o.pose='lie';o.eyeOpen=0.4;o.tail=0.05;}
  if(state==='sleep'){o.pose='lie';o.eyeOpen=0;o.tail=0;}
  if(state==='listen'){o.headTilt=0.44;o.earPerk=1;o.tail=0.2;}
  if(state==='purr'){o.tail=1;o.mouth=0.3;}
  if(alerting){o.earPerk=1;o.eyeOpen=1;}
  if(dist<CONFIG.bubble && (state==='rest'||alerting)) o.earPerk=Math.max(o.earPerk,0.6);
  if(o.eyeOpen>0.5 && blinking) o.eyeOpen=0;

  const flat=(o.pose==='lie');
  const headY=pug.y-hop-(flat?38:70);
  o.lookV=clamp((cy-headY)/280,-1,1);

  over = Math.abs(cx-pug.x)<CONFIG.hitPad && (cy>pug.y-96-hop) && (cy<pug.y+14);
  setInteractive(over || grabbed);
  if(!over && !grabbed) rightHeld=false;

  requestAnimationFrame(frame);

  const active = grabbed || state==='walk' || state==='purr' || state==='listen'
              || state==='stretch' || state==='pawreach' || alerting;
  const fps = active ? 60 : ((state==='sleep'||state==='drowsy') ? 7 : 13);
  if(now - lastDrawAt < 1000/fps - 1) return;
  const dir = pug.facing>=0 ? 'east' : 'west';
  const aIdx = frameIdx(o.state, o.state==='carry'?'south':dir, now);
  const key = state+dir+aIdx+'_'+Math.round(pug.x)+'_'+Math.round(pug.y)+'_'+Math.round(hop);

  const alwaysAnim = active || state==='sleep' || state==='drowsy';
  if(!alwaysAnim && key===lastKey) return;
  lastKey = key; lastDrawAt = now;

  ctx.clearRect(0,0,W,H);
  if(DEBUG){
    ctx.setLineDash([2,5]);ctx.strokeStyle='rgba(111,163,106,.6)';ctx.lineWidth=1.5;
    ctx.beginPath();ctx.arc(pug.x,pug.y-40,CONFIG.bubble,0,7);ctx.stroke();
    ctx.setLineDash([6,7]);ctx.strokeStyle='rgba(199,122,46,.5)';
    ctx.beginPath();ctx.arc(pug.x,pug.y-40,CONFIG.farDist,0,7);ctx.stroke();ctx.setLineDash([]);
  }
  drawSprite(o, now, hop);

  const bx=pug.x+pug.facing*10, top=pug.y-hop-(flat?60:96);
  if(state==='sleep'){for(let i=0;i<3;i++){const p=(now/700+i*0.8)%3;
    ctx.font=`600 ${11+i*4}px system-ui`;ctx.globalAlpha=clamp(1-p/3,0,1);
    ctx.fillStyle='rgba(90,110,150,.85)';ctx.textAlign='center';
    ctx.fillText('z', pug.x+18+i*10, top+20-p*16);}ctx.globalAlpha=1;ctx.textAlign='start';}
  else if(state==='listen') bubble(bx,top,'?');
  else if(state==='purr'){ctx.textAlign='center';
    for(let i=0;i<3;i++){const p=(now/900+i*0.6)%3;
      ctx.globalAlpha=clamp(1-p/3,0,1);ctx.fillStyle='#E0607A';
      ctx.font=`700 ${14+i*3}px system-ui`;
      ctx.fillText('♥', bx+(i-1)*10, top+6-p*14);}
    ctx.globalAlpha=1;ctx.textAlign='start';}
  else if(alerting) bubble(bx,top,'!');
}
requestAnimationFrame(frame);
