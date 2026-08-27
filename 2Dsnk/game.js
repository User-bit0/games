(() => {
  'use strict';

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const menu = document.getElementById('menu');
  const toastEl = document.getElementById('toast');
  const startBtn = document.getElementById('startBtn');

  const W = 1280, H = 760;
  const TABLE = {x:110,y:105,w:1060,h:570};
  const CUSHION = 36;
  const PLAY = {x:TABLE.x+CUSHION,y:TABLE.y+CUSHION,w:TABLE.w-2*CUSHION,h:TABLE.h-2*CUSHION};
  PLAY.right = PLAY.x + PLAY.w;
  PLAY.bottom = PLAY.y + PLAY.h;
  PLAY.cx = PLAY.x + PLAY.w/2;
  PLAY.cy = PLAY.y + PLAY.h/2;

  const BALL_R = 11;
  const POCKET_R = 24;
  const MAX_SHOT_SPEED = 900;
  const MIN_SHOT_SPEED = 34;
  const STOP_SPEED = 3;
  const CUSHION_RESTITUTION = 0.93;
  const POWER_CURVE = 1.25;
  const CHARGE_TIME = 1.8;

  const COLORS = {
    bg:'#181c1f', wood:'#58301c', wood2:'#764422', cloth:'#16663f', clothDark:'#0f4e30',
    white:'#f5f5f5', black:'#0f0f0f', gray:'#9b9b9b', yellow:'#f5d732', green:'#198746',
    brown:'#804e2b', blue:'#2364dc', pink:'#f67ea5', red:'#b91e26', gold:'#e6bc50'
  };
  const BALL_COLORS = {cue:COLORS.white,red:COLORS.red,yellow:COLORS.yellow,green:COLORS.green,brown:COLORS.brown,blue:COLORS.blue,pink:COLORS.pink,black:COLORS.black};
  const BALL_VALUES = {red:1,yellow:2,green:3,brown:4,blue:5,pink:6,black:7};
  const CLEARANCE_ORDER = ['yellow','green','brown','blue','pink','black'];
  const CN_BALL = {red:'红球',yellow:'黄球',green:'绿球',brown:'棕球',blue:'蓝球',pink:'粉球',black:'黑球'};

  const BAULK_X = PLAY.x + Math.floor(PLAY.w*(737/3569));
  const D_RADIUS = Math.floor(PLAY.h*(292/1778));
  const CENTER_Y = PLAY.cy;
  const SPOTS = {
    yellow:[BAULK_X,CENTER_Y+D_RADIUS],
    green:[BAULK_X,CENTER_Y-D_RADIUS],
    brown:[BAULK_X,CENTER_Y],
    blue:[PLAY.cx,CENTER_Y],
    pink:[PLAY.x+Math.floor(PLAY.w*.75),CENTER_Y],
    black:[PLAY.x+Math.floor(PLAY.w*(1-324/3569)),CENTER_Y]
  };
  const POCKETS = [
    [PLAY.x,PLAY.y],[PLAY.cx,PLAY.y-2],[PLAY.right,PLAY.y],
    [PLAY.x,PLAY.bottom],[PLAY.cx,PLAY.bottom+2],[PLAY.right,PLAY.bottom]
  ];

  class Ball {
    constructor(kind,x,y){this.kind=kind;this.x=x;this.y=y;this.vx=0;this.vy=0;this.active=true;this.radius=BALL_R;}
    speed(){return Math.hypot(this.vx,this.vy);}
  }

  let balls = [], cueBall = null;
  let scores = [0,0], currentPlayer = 0;
  let phase = 'red', clearanceIndex = 0, nominatedColor = null;
  let cueInHand = true, suddenDeathBlack = false;
  let shotInProgress = false, charging = false, chargeStart = 0, charge = 0;
  let firstContact = null, pottedThisShot = [], cuePottedThisShot = false;
  let winner = null;
  let gameStarted = false, paused = false;
  let gameMode = 'practice', opponentMode = 'pvp';
  let aiWaiting = false, aiReadyAt = 0;
  let mouse = {x:640,y:380};
  let lastTs = performance.now();
  let predictionCache = {key:'',value:null};
  let toastTimer = null;

  const clamp = (v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const isColour = k => k in BALL_VALUES && k !== 'red';
  const shotSpeedFromCharge = c => MIN_SHOT_SPEED + (MAX_SHOT_SPEED-MIN_SHOT_SPEED)*(clamp(c,0,1)**POWER_CURVE);
  const remainingReds = ()=>balls.filter(b=>b.active&&b.kind==='red').length;
  const allStopped = ()=>balls.every(b=>!b.active||b.speed()<0.05);
  const colourBall = kind => balls.find(b=>b.kind===kind);
  const currentOn = () => suddenDeathBlack ? 'black' : phase==='red'?'red' : phase==='color'?nominatedColor : (phase==='clearance'&&clearanceIndex<CLEARANCE_ORDER.length?CLEARANCE_ORDER[clearanceIndex]:null);
  const ballMatchesCurrentTarget = kind => phase==='red'&&!suddenDeathBlack ? kind==='red' : currentOn()!==null && kind===currentOn();
  const targetValueForPhase = ()=>{const on=currentOn(); return on==null?(phase==='color'?7:4):(BALL_VALUES[on]||4);};

  function showMessage(text,ms=1800){
    toastEl.textContent=text; toastEl.classList.add('show');
    if(toastTimer) clearTimeout(toastTimer);
    toastTimer=setTimeout(()=>toastEl.classList.remove('show'),ms);
  }

  function setupGame(){
    balls=[];scores=[0,0];currentPlayer=0;phase='red';clearanceIndex=0;nominatedColor=null;
    cueInHand=true;suddenDeathBlack=false;shotInProgress=false;charging=false;charge=0;
    firstContact=null;pottedThisShot=[];cuePottedThisShot=false;winner=null;aiWaiting=false;paused=false;
    cueBall=new Ball('cue',BAULK_X-D_RADIUS*.5,CENTER_Y);balls.push(cueBall);
    for(const [kind,pos] of Object.entries(SPOTS)) balls.push(new Ball(kind,pos[0],pos[1]));
    const pinkX=SPOTS.pink[0], startX=pinkX+BALL_R*2.06, gap=BALL_R*2.02;
    for(let row=0;row<5;row++){
      const x=startX+row*gap*Math.sqrt(3)/2;
      const y0=CENTER_Y-row*gap/2;
      for(let j=0;j<=row;j++) balls.push(new Ball('red',x,y0+j*gap));
    }
    beginCueInHand(); predictionCache={key:'',value:null};
    showMessage('玩家1开球：先在D区点击放置白球',2500);
  }

  function beginCueInHand(){cueInHand=true;cueBall.active=false;cueBall.vx=cueBall.vy=0;}
  function inD(x,y){return x<=BAULK_X && (x-BAULK_X)**2+(y-CENTER_Y)**2<=D_RADIUS**2;}
  function cuePlaceValid(x,y){
    if(!inD(x,y)) return false;
    if(x<PLAY.x+BALL_R||x>PLAY.right-BALL_R||y<PLAY.y+BALL_R||y>PLAY.bottom-BALL_R) return false;
    return balls.every(b=>b===cueBall||!b.active||Math.hypot(b.x-x,b.y-y)>=BALL_R*2.05);
  }
  function placeCueBall(x,y){if(!cuePlaceValid(x,y))return false; cueBall.x=x;cueBall.y=y;cueBall.vx=cueBall.vy=0;cueBall.active=true;cueInHand=false;predictionCache.key='';return true;}
  function autoPlaceCueBall(){
    const c=[[BAULK_X-D_RADIUS*.55,CENTER_Y],[BAULK_X-D_RADIUS*.35,CENTER_Y-D_RADIUS*.35],[BAULK_X-D_RADIUS*.35,CENTER_Y+D_RADIUS*.35],[BAULK_X-D_RADIUS*.70,CENTER_Y]];
    for(const p of c) if(placeCueBall(...p)) return true;
    for(let dx=-D_RADIUS;dx<=0;dx+=5) for(let dy=-D_RADIUS;dy<=D_RADIUS;dy+=5) if(placeCueBall(BAULK_X+dx,CENTER_Y+dy)) return true;
    return false;
  }

  function spotFree(pos,ignore){
    return balls.every(b=>!b.active||b===ignore||Math.hypot(b.x-pos[0],b.y-pos[1])>=BALL_R*2.02);
  }
  function ballAtSpot(kind){
    const b=colourBall(kind), own=SPOTS[kind]; if(spotFree(own,b)) return own;
    for(const k of ['black','pink','blue','brown','green','yellow']) if(spotFree(SPOTS[k],b)) return SPOTS[k];
    const [ox,oy]=own; const step=Math.max(1,Math.floor(BALL_R*.25));
    for(let x=ox+step;x<=PLAY.right-BALL_R;x+=step) if(spotFree([x,oy],b)) return [x,oy];
    if(kind==='pink'||kind==='black') for(let x=ox-step;x>=PLAY.x+BALL_R;x-=step) if(spotFree([x,CENTER_Y],b)) return [x,CENTER_Y];
    return own;
  }
  function respot(kind){const b=colourBall(kind);if(!b)return;const p=ballAtSpot(kind);b.x=p[0];b.y=p[1];b.vx=b.vy=0;b.active=true;}
  function ensureCurrentTargetPresent(){
    if(phase==='clearance'&&clearanceIndex<CLEARANCE_ORDER.length){const k=CLEARANCE_ORDER[clearanceIndex],b=colourBall(k);if(b&&!b.active)respot(k);}
    if(suddenDeathBlack){const b=colourBall('black');if(b&&!b.active)respot('black');}
  }

  function resolveBallCollision(a,b){
    let dx=b.x-a.x,dy=b.y-a.y,dist=Math.hypot(dx,dy),minDist=a.radius+b.radius;
    if(dist===0){dx=.01;dy=0;dist=.01;} if(dist>=minDist)return false;
    const nx=dx/dist, ny=dy/dist, overlap=minDist-dist;
    a.x-=nx*overlap*.5;a.y-=ny*overlap*.5;b.x+=nx*overlap*.5;b.y+=ny*overlap*.5;
    const rvx=b.vx-a.vx,rvy=b.vy-a.vy,rel=rvx*nx+rvy*ny; if(rel>0)return true;
    const imp=-rel; a.vx-=imp*nx;a.vy-=imp*ny;b.vx+=imp*nx;b.vy+=imp*ny; return true;
  }
  function pocketCheck(b){
    for(const [px,py] of POCKETS){
      if(Math.hypot(b.x-px,b.y-py)<POCKET_R){
        b.active=false;b.vx=b.vy=0;
        if(b.kind==='cue')cuePottedThisShot=true;else pottedThisShot.push(b.kind);
        return true;
      }
    }
    return false;
  }
  function physicsSubstep(dt){
    for(const b of balls){
      if(!b.active)continue;b.x+=b.vx*dt;b.y+=b.vy*dt;if(pocketCheck(b))continue;
      if(b.x-BALL_R<PLAY.x){b.x=PLAY.x+BALL_R;b.vx=Math.abs(b.vx)*CUSHION_RESTITUTION;}
      else if(b.x+BALL_R>PLAY.right){b.x=PLAY.right-BALL_R;b.vx=-Math.abs(b.vx)*CUSHION_RESTITUTION;}
      if(b.y-BALL_R<PLAY.y){b.y=PLAY.y+BALL_R;b.vy=Math.abs(b.vy)*CUSHION_RESTITUTION;}
      else if(b.y+BALL_R>PLAY.bottom){b.y=PLAY.bottom-BALL_R;b.vy=-Math.abs(b.vy)*CUSHION_RESTITUTION;}
      pocketCheck(b);
    }
    const active=balls.filter(b=>b.active);
    for(let i=0;i<active.length;i++) for(let j=i+1;j<active.length;j++){
      const a=active[i],b=active[j],dx=b.x-a.x,dy=b.y-a.y;
      if(dx*dx+dy*dy<=(BALL_R*2.05)**2){
        const cueInvolved=(a===cueBall&&b.kind!=='cue')||(b===cueBall&&a.kind!=='cue');
        if(cueInvolved&&firstContact===null){const other=a===cueBall?b:a;firstContact=other.kind;}
        resolveBallCollision(a,b);
      }
    }
    const decel=.992**(dt*60);
    for(const b of balls){if(!b.active)continue;b.vx*=decel;b.vy*=decel;if(Math.abs(b.vx)<STOP_SPEED)b.vx=0;if(Math.abs(b.vy)<STOP_SPEED)b.vy=0;}
  }
  function updatePhysics(dt){
    let maxSpeed=0;for(const b of balls)if(b.active)maxSpeed=Math.max(maxSpeed,b.speed());
    const needed=Math.max(1,Math.ceil(maxSpeed*dt/(BALL_R*.30))),steps=Math.min(16,needed),sub=dt/steps;
    for(let i=0;i<steps;i++)physicsSubstep(sub);
  }

  function startRespottedBlack(){
    suddenDeathBlack=true;phase='clearance';clearanceIndex=CLEARANCE_ORDER.length-1;nominatedColor=null;winner=null;respot('black');currentPlayer=Math.random()<.5?0:1;beginCueInHand();
    const who=opponentMode==='pve'&&currentPlayer===1?'电脑':`玩家${currentPlayer+1}`;showMessage(`平分：黑球重置，抽签由${who}先打`,2600);
  }
  function decideWinnerFromScores(){if(scores[0]>scores[1])winner=0;else if(scores[1]>scores[0])winner=1;else startRespottedBlack();}

  function finishShot(){
    let foul=false,foulValue=4,foulReason='',scoreGain=0,keepTurn=false;
    const shotPhase=phase,shotClearanceIndex=clearanceIndex,shotNomination=nominatedColor,onValue=targetValueForPhase();
    const addFoul=(value,reason)=>{foul=true;foulValue=Math.max(foulValue,4,value);if(!foulReason)foulReason=reason;};

    if(shotPhase==='color'&&shotNomination===null)addFoul(7,'红球后未指定彩球');
    else if(firstContact===null)addFoul(onValue,'白球未碰到任何目标球');
    else if(!ballMatchesCurrentTarget(firstContact))addFoul(Math.max(onValue,BALL_VALUES[firstContact]||4),`首先碰到非目标球（${CN_BALL[firstContact]||firstContact}）`);
    if(cuePottedThisShot)addFoul(onValue,'白球落袋');

    if(suddenDeathBlack){
      const off=pottedThisShot.filter(k=>k!=='black');if(off.length)addFoul(Math.max(7,...off.map(k=>BALL_VALUES[k]||4)),'黑球决胜时非黑球落袋');
      if(!foul&&pottedThisShot.includes('black'))scoreGain=7;
    }else if(shotPhase==='red'){
      const reds=pottedThisShot.filter(k=>k==='red').length,off=pottedThisShot.filter(k=>k!=='red');
      if(off.length)addFoul(Math.max(...off.map(k=>BALL_VALUES[k]||4)),'红球为目标时彩球落袋');
      if(!foul&&reds>0){scoreGain=reds;keepTurn=true;phase='color';nominatedColor=null;}
    }else if(shotPhase==='color'){
      const off=pottedThisShot.filter(k=>k!==shotNomination);
      if(off.length)addFoul(Math.max(onValue,...off.map(k=>BALL_VALUES[k]||4)),'指定彩球之外的球落袋');
      if(!foul&&shotNomination&&pottedThisShot.includes(shotNomination)){scoreGain=BALL_VALUES[shotNomination];keepTurn=true;respot(shotNomination);}
      if(remainingReds()>0)phase='red';else{phase='clearance';clearanceIndex=0;} nominatedColor=null;
    }else if(shotPhase==='clearance'){
      const expected=CLEARANCE_ORDER[shotClearanceIndex],off=pottedThisShot.filter(k=>k!==expected);
      if(off.length)addFoul(Math.max(BALL_VALUES[expected],...off.map(k=>BALL_VALUES[k]||4)),`清彩应打${CN_BALL[expected]}`);
      if(!foul&&pottedThisShot.includes(expected)){scoreGain=BALL_VALUES[expected];keepTurn=true;clearanceIndex++;}
    }

    if(foul){
      const non=1-currentPlayer;scores[non]+=foulValue;
      for(const k of new Set(pottedThisShot))if(isColour(k))respot(k);
      if(cuePottedThisShot)beginCueInHand();
      const who=opponentMode==='pve'&&non===1?'电脑':`玩家${non+1}`;showMessage(`${foulReason||'犯规'}：${who} +${foulValue}`,2300);currentPlayer=non;
      if(!suddenDeathBlack){
        if(shotPhase==='red'||shotPhase==='color'){
          if(remainingReds()>0)phase='red';else{phase='clearance';clearanceIndex=0;}nominatedColor=null;
        }else if(shotPhase==='clearance'){phase='clearance';clearanceIndex=shotClearanceIndex;nominatedColor=null;}
      }
    }else{
      scores[currentPlayer]+=scoreGain;
      if(scoreGain>0){const who=opponentMode==='pve'&&currentPlayer===1?'电脑':`玩家${currentPlayer+1}`;showMessage(`${who} +${scoreGain}`);}
      if(!keepTurn&&winner===null)currentPlayer=1-currentPlayer;
      if(shotPhase==='red'&&scoreGain===0){if(remainingReds()>0)phase='red';else{phase='clearance';clearanceIndex=0;}}
      if(shotPhase==='color'&&scoreGain===0){if(remainingReds()>0)phase='red';else{phase='clearance';clearanceIndex=0;}nominatedColor=null;}
    }

    let blackEvent=false;
    if(suddenDeathBlack){if(foul||(!foul&&pottedThisShot.includes('black')))blackEvent=true;}
    else if(shotPhase==='clearance'&&shotClearanceIndex===5){if(foul||(!foul&&pottedThisShot.includes('black')))blackEvent=true;}
    if(blackEvent){if(scores[0]===scores[1]&&!suddenDeathBlack)startRespottedBlack();else decideWinnerFromScores();}
    else if(!suddenDeathBlack&&phase==='clearance'&&clearanceIndex>=CLEARANCE_ORDER.length){if(scores[0]===scores[1])startRespottedBlack();else decideWinnerFromScores();}

    ensureCurrentTargetPresent();shotInProgress=false;firstContact=null;pottedThisShot=[];cuePottedThisShot=false;predictionCache.key='';
    scheduleAI();
  }

  function legalTargetBalls(){
    if(suddenDeathBlack)return balls.filter(b=>b.active&&b.kind==='black');
    if(phase==='red')return balls.filter(b=>b.active&&b.kind==='red');
    if(phase==='color')return balls.filter(b=>b.active&&isColour(b.kind));
    if(phase==='clearance'&&clearanceIndex<CLEARANCE_ORDER.length){const e=CLEARANCE_ORDER[clearanceIndex];return balls.filter(b=>b.active&&b.kind===e);}
    return [];
  }
  function pointSegmentDistance(px,py,ax,ay,bx,by){const abx=bx-ax,aby=by-ay,ab2=abx*abx+aby*aby;if(ab2<1e-9)return Math.hypot(px-ax,py-ay);const t=clamp(((px-ax)*abx+(py-ay)*aby)/ab2,0,1),qx=ax+abx*t,qy=ay+aby*t;return Math.hypot(px-qx,py-qy);}
  function pathClear(ax,ay,bx,by,ignored=new Set(),clearance=BALL_R*2.05){
    for(const b of balls){if(!b.active||ignored.has(b))continue;const d=pointSegmentDistance(b.x,b.y,ax,ay,bx,by);if(d<clearance){if(Math.hypot(b.x-ax,b.y-ay)<clearance||Math.hypot(b.x-bx,b.y-by)<clearance)continue;return false;}}return true;
  }
  function planAIShot(){
    const targets=legalTargetBalls();if(!targets.length)return null;let best=null;
    for(const target of targets)for(const [px,py] of POCKETS){
      const tx=px-target.x,ty=py-target.y,td=Math.hypot(tx,ty);if(td<1)continue;const ux=tx/td,uy=ty/td,gx=target.x-ux*BALL_R*2,gy=target.y-uy*BALL_R*2;
      if(gx<PLAY.x+BALL_R||gx>PLAY.right-BALL_R||gy<PLAY.y+BALL_R||gy>PLAY.bottom-BALL_R)continue;
      if(!pathClear(cueBall.x,cueBall.y,gx,gy,new Set([cueBall,target]))||!pathClear(target.x,target.y,px,py,new Set([cueBall,target]),BALL_R*1.7))continue;
      const cueDist=Math.hypot(gx-cueBall.x,gy-cueBall.y);let score=cueDist+td*.72;if(phase==='color')score-=BALL_VALUES[target.kind]*7;
      if(!best||score<best.score)best={target,aimX:gx,aimY:gy,score,pot:true,distance:cueDist};
    }
    if(best)return best;
    const target=targets.reduce((a,b)=>Math.hypot(a.x-cueBall.x,a.y-cueBall.y)<Math.hypot(b.x-cueBall.x,b.y-cueBall.y)?a:b);
    return {target,aimX:target.x,aimY:target.y,pot:false,distance:Math.hypot(target.x-cueBall.x,target.y-cueBall.y)};
  }
  function takeAIShot(){
    if(cueInHand&&!autoPlaceCueBall())return false;const plan=planAIShot();if(!plan)return false;if(phase==='color')nominatedColor=plan.target.kind;
    let dx=plan.aimX-cueBall.x,dy=plan.aimY-cueBall.y,d=Math.hypot(dx,dy);if(d<1)return false;let nx=dx/d,ny=dy/d;
    const err=(Math.random()*2-1)*.01,ca=Math.cos(err),sa=Math.sin(err);[nx,ny]=[nx*ca-ny*sa,nx*sa+ny*ca];
    const power=plan.pot?clamp(.34+plan.distance/1250,.36,.68):clamp(.30+plan.distance/1350,.34,.58),speed=shotSpeedFromCharge(power);
    cueBall.vx=nx*speed;cueBall.vy=ny*speed;shotInProgress=true;firstContact=null;pottedThisShot=[];cuePottedThisShot=false;predictionCache.key='';showMessage('电脑击球');return true;
  }
  function scheduleAI(){
    if(gameStarted&&!paused&&winner===null&&opponentMode==='pve'&&currentPlayer===1&&allStopped()&&!shotInProgress){aiWaiting=true;aiReadyAt=performance.now()+850;}else aiWaiting=false;
  }

  function simulatePrediction(dirX,dirY,previewCharge){
    const states=balls.map(b=>({kind:b.kind,x:b.x,y:b.y,vx:0,vy:0,active:b.active}));const cueIdx=balls.indexOf(cueBall);if(cueIdx<0||!states[cueIdx].active)return {cue:[],objects:{},firstHit:null};
    const effective=charging?previewCharge:.48,speed=shotSpeedFromCharge(effective);states[cueIdx].vx=dirX*speed;states[cueIdx].vy=dirY*speed;
    const cuePath=[[states[cueIdx].x,states[cueIdx].y]],objects={},baseDt=1/120,maxFrames=Math.floor(7/baseDt);let firstHit=null;
    const simPocket=s=>{for(const [px,py] of POCKETS)if(Math.hypot(s.x-px,s.y-py)<POCKET_R){s.active=false;s.vx=s.vy=0;return true;}return false;};
    const simResolve=(a,b)=>{let dx=b.x-a.x,dy=b.y-a.y,dist=Math.hypot(dx,dy);if(dist===0){dx=.01;dy=0;dist=.01;}if(dist>=BALL_R*2)return false;const nx=dx/dist,ny=dy/dist,over=BALL_R*2-dist;a.x-=nx*over*.5;a.y-=ny*over*.5;b.x+=nx*over*.5;b.y+=ny*over*.5;const rel=(b.vx-a.vx)*nx+(b.vy-a.vy)*ny;if(rel<=0){const imp=-rel;a.vx-=imp*nx;a.vy-=imp*ny;b.vx+=imp*nx;b.vy+=imp*ny;}return true;};
    for(let frame=0;frame<maxFrames;frame++){
      let max=0;for(const s of states)if(s.active)max=Math.max(max,Math.hypot(s.vx,s.vy));if(max<=0)break;const steps=Math.min(16,Math.max(1,Math.ceil(max*baseDt/(BALL_R*.3)))),sub=baseDt/steps;
      for(let z=0;z<steps;z++){
        for(const s of states){if(!s.active)continue;s.x+=s.vx*sub;s.y+=s.vy*sub;if(simPocket(s))continue;if(s.x-BALL_R<PLAY.x){s.x=PLAY.x+BALL_R;s.vx=Math.abs(s.vx)*CUSHION_RESTITUTION;}else if(s.x+BALL_R>PLAY.right){s.x=PLAY.right-BALL_R;s.vx=-Math.abs(s.vx)*CUSHION_RESTITUTION;}if(s.y-BALL_R<PLAY.y){s.y=PLAY.y+BALL_R;s.vy=Math.abs(s.vy)*CUSHION_RESTITUTION;}else if(s.y+BALL_R>PLAY.bottom){s.y=PLAY.bottom-BALL_R;s.vy=-Math.abs(s.vy)*CUSHION_RESTITUTION;}simPocket(s);}
        const ids=states.map((s,i)=>s.active?i:-1).filter(i=>i>=0);
        for(let ii=0;ii<ids.length;ii++)for(let jj=ii+1;jj<ids.length;jj++){
          const i=ids[ii],j=ids[jj],a=states[i],b=states[j],dx=b.x-a.x,dy=b.y-a.y;if(dx*dx+dy*dy<=(BALL_R*2.05)**2){const collided=simResolve(a,b);if(collided&&!firstHit&&(i===cueIdx||j===cueIdx)){const oi=i===cueIdx?j:i;firstHit={index:oi,kind:states[oi].kind,cuePos:[states[cueIdx].x,states[cueIdx].y]};}}
        }
        const decel=.992**(sub*60);for(const s of states){if(!s.active)continue;s.vx*=decel;s.vy*=decel;if(Math.abs(s.vx)<STOP_SPEED)s.vx=0;if(Math.abs(s.vy)<STOP_SPEED)s.vy=0;}
      }
      if(frame%2===0){const c=states[cueIdx];if(c.active)cuePath.push([c.x,c.y]);for(let i=0;i<states.length;i++){if(i===cueIdx||!states[i].active)continue;if(Math.hypot(states[i].vx,states[i].vy)>6)(objects[i]??=[]).push([states[i].x,states[i].y]);}}
      const c=states[cueIdx];if(!c.active||(c.vx===0&&c.vy===0))break;
    }
    return {cue:cuePath,objects,firstHit};
  }
  function getPrediction(nx,ny){
    const sig=balls.map(b=>`${b.kind}:${b.active?1:0}:${b.x.toFixed(1)}:${b.y.toFixed(1)}`).join('|');const key=`${Math.atan2(ny,nx).toFixed(4)}:${(charging?charge:.48).toFixed(3)}:${phase}:${clearanceIndex}:${nominatedColor}:${suddenDeathBlack}:${sig}`;
    if(key!==predictionCache.key){predictionCache={key,value:simulatePrediction(nx,ny,charge)};}return predictionCache.value;
  }
  function dashed(points,color,width=2){if(points.length<2)return;ctx.save();ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash([8,8]);ctx.beginPath();ctx.moveTo(points[0][0],points[0][1]);for(let i=1;i<points.length;i++)ctx.lineTo(points[i][0],points[i][1]);ctx.stroke();ctx.restore();}
  function drawPrediction(nx,ny){
    const pred=getPrediction(nx,ny),cue=pred.cue,fh=pred.firstHit;if(fh&&cue.length){let bestI=0,bestD=Infinity;for(let i=0;i<cue.length;i++){const d=Math.hypot(cue[i][0]-fh.cuePos[0],cue[i][1]-fh.cuePos[1]);if(d<bestD){bestD=d;bestI=i;}}const pts=cue.slice(0,bestI+1);pts.push(fh.cuePos);dashed(pts,'#ebf0f8');}
    else dashed(cue,'#ebf0f8');
    if(!fh)return;ctx.save();ctx.globalAlpha=.5;ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(fh.cuePos[0],fh.cuePos[1],BALL_R,0,Math.PI*2);ctx.fill();ctx.globalAlpha=1;ctx.strokeStyle='#fff';ctx.stroke();ctx.restore();const path=pred.objects[fh.index];if(path&&path.length>1)dashed(path,'#ffd746');
  }

  function drawRoundedRect(x,y,w,h,r,fill,stroke=null,lw=1){ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fillStyle=fill;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=lw;ctx.stroke();}}
  function drawTable(){
    ctx.fillStyle=COLORS.bg;ctx.fillRect(0,0,W,H);drawRoundedRect(TABLE.x,TABLE.y,TABLE.w,TABLE.h,28,COLORS.wood);drawRoundedRect(TABLE.x+9,TABLE.y+9,TABLE.w-18,TABLE.h-18,24,COLORS.wood2);drawRoundedRect(PLAY.x,PLAY.y,PLAY.w,PLAY.h,12,COLORS.cloth);
    ctx.strokeStyle='#dcebdc';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(BAULK_X,PLAY.y);ctx.lineTo(BAULK_X,PLAY.bottom);ctx.stroke();ctx.beginPath();ctx.arc(BAULK_X,CENTER_Y,D_RADIUS,Math.PI/2,Math.PI*1.5);ctx.stroke();
    for(const p of POCKETS){ctx.fillStyle=COLORS.black;ctx.beginPath();ctx.arc(p[0],p[1],POCKET_R,0,Math.PI*2);ctx.fill();}
  }
  function drawBalls(){
    for(const b of balls){if(!b.active)continue;ctx.fillStyle=BALL_COLORS[b.kind];ctx.beginPath();ctx.arc(b.x,b.y,BALL_R,0,Math.PI*2);ctx.fill();if(b.kind!=='black'){ctx.fillStyle='rgba(255,255,255,.9)';ctx.beginPath();ctx.arc(b.x-4,b.y-4,3,0,Math.PI*2);ctx.fill();}ctx.strokeStyle='#000';ctx.lineWidth=1;ctx.stroke();}
  }
  function drawAim(){
    if(!gameStarted||paused||(opponentMode==='pve'&&currentPlayer===1)||winner!==null)return;
    if(cueInHand){const valid=cuePlaceValid(mouse.x,mouse.y);ctx.strokeStyle=valid?'#78ffa0':'#ff5a5a';ctx.lineWidth=2;ctx.beginPath();ctx.arc(mouse.x,mouse.y,BALL_R,0,Math.PI*2);ctx.stroke();ctx.font='19px Microsoft YaHei';ctx.fillStyle=ctx.strokeStyle;ctx.textAlign='center';ctx.fillText('白球在手：点击D区内合法位置放置',W/2,H-68);return;}
    if(shotInProgress||!allStopped()||!cueBall.active)return;let dx=mouse.x-cueBall.x,dy=mouse.y-cueBall.y,d=Math.hypot(dx,dy);if(d<1)return;const nx=dx/d,ny=dy/d;if(gameMode==='practice')drawPrediction(nx,ny);
    const back=95+charge*110,x1=cueBall.x-nx*(BALL_R+10),y1=cueBall.y-ny*(BALL_R+10),x2=cueBall.x-nx*back,y2=cueBall.y-ny*back;ctx.strokeStyle='#bc8748';ctx.lineWidth=7;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();ctx.lineCap='butt';
  }
  function drawUI(){
    ctx.textAlign='center';ctx.fillStyle=COLORS.white;ctx.font='bold 42px Microsoft YaHei';const p2=opponentMode==='pve'?'电脑':'玩家2';ctx.fillText(`玩家1  ${scores[0]}   :   ${scores[1]}  ${p2}`,W/2,56);
    const turnName=opponentMode==='pve'&&currentPlayer===1?'电脑':`玩家${currentPlayer+1}`;ctx.textAlign='left';ctx.fillStyle=COLORS.gold;ctx.font='25px Microsoft YaHei';ctx.fillText(`当前：${turnName}`,120,54);
    ensureCurrentTargetPresent();let on=currentOn(),onTxt='-';if(phase==='color'&&!suddenDeathBlack)onTxt=nominatedColor?`已指定${CN_BALL[nominatedColor]}`:'请指定彩球：2黄 3绿 4棕 5蓝 6粉 7黑';else if(on)onTxt=CN_BALL[on]||on;
    const modeTxt=gameMode==='practice'?'练习模式':'实战模式',versus=opponentMode==='pve'?'PVE':'PVP';ctx.fillStyle=COLORS.white;ctx.font='24px Microsoft YaHei';ctx.fillText(`目标球：${onTxt}    剩余红球：${remainingReds()}    ${modeTxt} / ${versus}`,120,87);
    drawRoundedRect(930,35,220,22,8,'#323232');drawRoundedRect(930,35,220*charge,22,8,'#e6aa37');ctx.font='19px Microsoft YaHei';ctx.fillText('力度',875,53);
    ctx.textAlign='center';ctx.fillStyle='#d7d7d7';ctx.font='19px Microsoft YaHei';const guide=gameMode==='practice'?'练习：白球碰撞前虚线 + 幽灵白球 + 被击球路线':'实战：不显示预计线路';ctx.fillText(`${guide}｜鼠标瞄准｜按住左键蓄力｜松开发杆｜M模式菜单｜R重开`,W/2,H-22);
    if(paused){ctx.fillStyle='rgba(0,0,0,.55)';ctx.fillRect(0,0,W,H);ctx.fillStyle=COLORS.gold;ctx.font='bold 46px Microsoft YaHei';ctx.fillText('已暂停',W/2,H/2-10);ctx.fillStyle=COLORS.white;ctx.font='24px Microsoft YaHei';ctx.fillText('按 ESC 继续',W/2,H/2+36);}
    if(winner!==null){ctx.fillStyle='rgba(0,0,0,.58)';ctx.fillRect(0,0,W,H);ctx.fillStyle=COLORS.gold;ctx.font='bold 46px Microsoft YaHei';const text=opponentMode==='pve'&&winner===1?'电脑获胜！':`玩家${winner+1}获胜！`;ctx.fillText(text,W/2,H/2-40);ctx.fillStyle=COLORS.white;ctx.font='25px Microsoft YaHei';ctx.fillText('按 R 重新开始｜按 M 返回模式菜单',W/2,H/2+20);}
  }
  function draw(){drawTable();drawBalls();drawAim();drawUI();}

  function resizeMouse(e){const r=canvas.getBoundingClientRect();return {x:(e.clientX-r.left)*W/r.width,y:(e.clientY-r.top)*H/r.height};}
  canvas.addEventListener('mousemove',e=>mouse=resizeMouse(e));
  canvas.addEventListener('mousedown',e=>{
    if(e.button!==0||!gameStarted||paused||winner!==null)return;mouse=resizeMouse(e);if(opponentMode==='pve'&&currentPlayer===1)return;
    if(cueInHand){if(placeCueBall(mouse.x,mouse.y))showMessage('白球已放置');else showMessage('白球必须放在D区内且不能碰其他球');return;}
    if(phase==='color'&&nominatedColor===null){showMessage('先按2-7指定彩球');return;}
    if(allStopped()&&cueBall.active){charging=true;chargeStart=performance.now();}
  });
  window.addEventListener('mouseup',e=>{
    if(e.button!==0||!gameStarted||paused||!charging)return;charging=false;if(opponentMode==='pve'&&currentPlayer===1)return;
    if(winner===null&&allStopped()&&cueBall.active){let dx=mouse.x-cueBall.x,dy=mouse.y-cueBall.y,d=Math.hypot(dx,dy);if(d>1&&charge>.03){const speed=shotSpeedFromCharge(charge);cueBall.vx=dx/d*speed;cueBall.vy=dy/d*speed;shotInProgress=true;firstContact=null;pottedThisShot=[];cuePottedThisShot=false;predictionCache.key='';}}charge=0;
  });
  window.addEventListener('keydown',e=>{
    const key=e.key.toLowerCase();if(key==='m'){gameStarted=false;charging=false;charge=0;menu.classList.remove('hidden');return;}
    if(key==='r'&&gameStarted){setupGame();return;}
    if(e.key==='Escape'&&gameStarted){paused=!paused;charging=false;charge=0;return;}
    if(gameStarted&&phase==='color'&&winner===null&&!shotInProgress&&!(opponentMode==='pve'&&currentPlayer===1)){
      const map={'2':'yellow','3':'green','4':'brown','5':'blue','6':'pink','7':'black'},kind=map[e.key];if(kind){const b=colourBall(kind);if(b&&b.active){nominatedColor=kind;showMessage(`已指定${CN_BALL[kind]}`);predictionCache.key='';}}
    }
  });

  document.querySelectorAll('[data-mode]').forEach(btn=>btn.addEventListener('click',()=>{gameMode=btn.dataset.mode;document.querySelectorAll('[data-mode]').forEach(x=>x.classList.toggle('selected',x===btn));}));
  document.querySelectorAll('[data-opponent]').forEach(btn=>btn.addEventListener('click',()=>{opponentMode=btn.dataset.opponent;document.querySelectorAll('[data-opponent]').forEach(x=>x.classList.toggle('selected',x===btn));}));
  startBtn.addEventListener('click',()=>{setupGame();gameStarted=true;menu.classList.add('hidden');showMessage(`${gameMode==='practice'?'练习模式':'实战模式'} / ${opponentMode==='pve'?'PVE':'PVP'}`);scheduleAI();});

  function loop(ts){
    let dt=Math.min((ts-lastTs)/1000,1/30);lastTs=ts;
    if(gameStarted&&!paused){
      if(charging)charge=Math.min(1,(ts-chargeStart)/1000/CHARGE_TIME);
      if(aiWaiting&&ts>=aiReadyAt&&opponentMode==='pve'&&currentPlayer===1&&winner===null&&allStopped()&&!shotInProgress){aiWaiting=false;takeAIShot();}
      if(shotInProgress||!allStopped())updatePhysics(dt);
      if(shotInProgress&&allStopped())finishShot();
      if(!aiWaiting&&opponentMode==='pve'&&currentPlayer===1&&winner===null&&allStopped()&&!shotInProgress)scheduleAI();
    }
    draw();requestAnimationFrame(loop);
  }
  setupGame();gameStarted=false;requestAnimationFrame(loop);
})();
