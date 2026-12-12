import {drawCat} from './cat.js';
import {createOrigami} from './story.js';

// Ink uses a 480 × 320 viewport. Anchor positions are in the same 1536 × 1024
// coordinate system as the crowd, independent of the PNG resolution.
async function localFile(name) {
  const response = await fetch('/assets/'+name);
  if (response.ok === false) throw Error('街景素材读取失败 '+name);
  return response;
}

const tau = Math.PI*2;
function hand(ctx,cx,cy,from,length,angle,weight,color) {
  const dx=Math.sin(angle), dy=-Math.cos(angle);
  ctx.strokeStyle=color;ctx.lineWidth=weight;
  ctx.beginPath();ctx.moveTo(cx+dx*from,cy+dy*from);
  ctx.lineTo(cx+dx*length,cy+dy*length);ctx.stroke();
}

function paintClock(ctx,x,clock,seconds) {
  const minutes=22*60+8+seconds/60;
  ctx.save();
  ctx.translate(x,clock.y);
  ctx.scale(clock.radius/89,clock.radius/89);
  ctx.lineCap='round';
  hand(ctx,0,0,-4,51,minutes*tau/720,11,'#000800');
  hand(ctx,0,0,-5,72,minutes*tau/60,8,'#000800');
  hand(ctx,0,0,-13,77,(Math.floor(seconds)+21)*tau/60,4,'#004000');
  ctx.fillStyle='#000800';ctx.beginPath();ctx.arc(0,0,10,0,tau);ctx.fill();
  ctx.restore();
}

function ring(ctx,x,y,radius) {
  const k=radius*.27;
  ctx.beginPath();ctx.moveTo(x-radius,y);
  ctx.bezierCurveTo(x-radius,y-k,x+radius,y-k,x+radius,y);
  ctx.bezierCurveTo(x+radius,y+k,x-radius,y+k,x-radius,y);ctx.stroke();
}

function ripple(ctx,x,y,phase,duration,maxRadius) {
  ctx.strokeStyle='#00dc00';
  ctx.lineWidth=2.6;
  const progress=phase/duration;
  ctx.globalAlpha=.49*(1-progress)*Math.min(1,progress*11);
  ring(ctx,x,y,3+maxRadius*progress);
  const echo=(progress-.16)/.84;
  if (echo>0) {
    ctx.globalAlpha=.24*(1-echo)*Math.min(1,echo*9);
    ring(ctx,x,y,3+maxRadius*.76*echo);
  }
}

// Two scales of gusts are shared by drifting steam, drops and foreground leaves.
function breeze(t) {
  return Math.sin(.83*t)*.62+Math.sin(1.91*t+.4)*.28+Math.sin(3.6*t)*.1;
}

function paintSteam(ctx,scene,camera,time,wind) {
  const x=scene.steam.x-camera;
  if (x < -32 || x > scene.width+136) return;
  const y=scene.steam.y;
  ctx.strokeStyle='#00ee00';
  ctx.lineCap='round';
  for (let i=0;i<3;i++) {
    const age=(time+i*1.15)%8.4;
    if (age>3.35) continue;
    const p=age/3.35;
    const startX=x-(89-38*wind)*p*p+7*p*Math.sin(9*p+i);
    const startY=y-84*p-4+6*p*Math.sin(time*2+i);
    const size=.34+1.2*p;
    ctx.lineWidth=2.7+3.4*p;
    ctx.globalAlpha=.54*Math.sin(Math.PI*p)*(1-.35*p);
    ctx.beginPath();
    ctx.moveTo(startX+10*size,startY+9*size);
    ctx.bezierCurveTo(startX+20*size,startY-7*size,startX-1*size,startY-15*size,startX-8*size,startY-5*size);
    ctx.bezierCurveTo(startX-13*size,startY+2*size,startX-23*size,startY-2*size,startX-25*size,startY-10*size);
    ctx.stroke();
  }
}

function rain(ctx,scene,offset,time) {
  for (const e of scene.eaves) {
    const x=e.x-offset;
    if (x < -32 || x>scene.width+32) continue;
    const phase=(time+e.offset)%e.interval;
    if(phase>=1.76)continue;
    // Sample the wind at release so that the ripple stays put after impact.
    const drift=13*breeze(time-phase);
    if (phase<.61) {
      const p=phase/.61,y=e.top+(e.ground-e.top)*p**1.65;
      const dx=x+drift*p*p;
      ctx.globalAlpha=.68*Math.min(1,p*9);ctx.strokeStyle='#00ee00';ctx.lineWidth=2.4;
      ctx.beginPath();ctx.moveTo(dx-drift*p*.1,y-6-12*p);ctx.lineTo(dx,y);ctx.stroke();
    } else if (phase<1.76) {
      const age=phase-.61;
      if (age<.17) {
        ctx.globalAlpha=.66*(1-age/.17);
        ctx.fillStyle='#00f600';
        const u=age/.17,dy=e.ground-42*u*(1-u);
        ctx.fillRect(x+drift-14*u-2,dy,4,3);
        ctx.fillRect(x+drift+16*u,dy+1,3,3);
      }
      ripple(ctx,x+drift,e.ground,age,1.15,29);
    }
  }
  for (const p of scene.puddles) {
    const x=p.x-offset;
    if (x < -42 || x>scene.width+42) continue;
    const phase=(time+p.offset)%p.interval;
    if (phase<1.55) ripple(ctx,x,p.y,phase,1.55,41);
  }
}

// One atlas serves the entire scene. Its source rectangles scale for film exports.
function drawStars(ctx,scene,fx,k,skyX,time) {
  for(let i=0;i<scene.stars.length;i++){
    const star=scene.stars[i],x=star[0]-skyX;
    if(x< -24 || x>scene.width+24) continue;
    const a=(time*.23+i*.39)%1;
    if(a>.4)continue;
    const light=Math.sin(a*Math.PI/.4),size=17+32*light;
    ctx.globalAlpha=.82*light;
    ctx.drawImage(fx,104*k,0,64*k,64*k,x-size/2,star[1]-size/2,size,size);
  }
}

function lanternLight(ctx,scene,fx,k,offset,time,event) {
  for(let i=0;i<scene.lanterns.length;i++){
    const lamp=scene.lanterns[i],x=lamp.x-offset;
    if(x< -76 || x>scene.width+76)continue;
    const phase=time*(1.15+.09*i)+2.4*i;
    const cue=event ? 1-Math.min(1,Math.abs(event.age-1.38-(event.side===1?i:5-i)*.32)/.52) : 0;
    const breath=Math.min(1.7,.52+.30*Math.sin(phase)+.17*Math.sin(phase*2.4+.9)+1.3*cue);
    ctx.globalAlpha=.15+.46*breath;
    ctx.drawImage(fx,0,0,96*k,96*k,x-60,lamp.y-60,120,120);
    const spread=77+19*Math.sin(phase+.6);
    ctx.globalAlpha=Math.min(1,.43+.5*breath);
    ctx.drawImage(fx,102*k,72*k,122*k,54*k,
      x-spread*.5+5*Math.sin(phase),lamp.wetY-18,spread,67+9*Math.sin(phase*1.9));
  }
}

function leaves(ctx,fx,k,camera,t,wind) {
  // A breeze occasionally dislodges a leaf on each side of the platform.
  for(let i=0;i<5;i++){
    const age=(t+3.65*i)%(13.7+1.6*i);
    if(age>8)continue;
    const p=age/8,side=i%2===0?1:-1;
    const x=(side>0 ? 115+68*i : 2975-61*i)-camera*1.04+
      side*(265*p+81*Math.sin(9*p+i*.8))+28*wind;
    if(x< -26||x>1562)continue;
    const y=88+p*751-23*Math.cos(18*p+i);
    const size=27+4*i;
    ctx.save();ctx.globalAlpha=.83*Math.min(1,p*7,(1-p)*6);
    ctx.translate(x,y);ctx.rotate(side*(.88*Math.cos(9*p+i)+.42)+wind*.5);
    const height=size*(.12+.44*Math.abs(Math.cos(p*12+i)));
    ctx.drawImage(fx,169*k,12*k,73*k,40*k,-size/2,-height/2,size,height);
    ctx.restore();
  }
}

function swifts(ctx,scene,track,fx,k,camera,time) {
  const age=(time+26)%30;
  if(age>=15)return;
  const {fps,count}=scene.flight;
  const sample=age*fps,tick=Math.floor(sample),u=sample-tick;
  for(let i=0;i<count;i++){
    const a=(tick*count+i)*2,b=a+count*2;
    const x=(track[a]+(track[b]-track[a])*u)/8-camera*.51;
    if(x< -26 || x>scene.width+26)continue;
    const y=(track[a+1]+(track[b+1]-track[a+1])*u)/8;
    const beat=age*(2.7+.13*i)+i*.39;
    const flap=(beat%3.2)<1.65 ? Math.round(1-Math.cos(beat*tau)) : 1;
    const size=48-4*i;
    ctx.globalAlpha=.85-.09*i;
    ctx.drawImage(fx,flap*32*k,96*k,32*k,32*k,x-size/2,y-size/2,size,size);
  }
}

// The two paper cranes open a path through the night sky. The whales share
// one small atlas. A calf follows the same swell, one beat behind its mother.
function moonTide(ctx,whales,fx,k,skyX,age) {
  const t=age-5.6;
  if(t<=0 || t>=9)return;
  const sw=whales.width/5, sh=whales.height/4;
  const origin=1404-skyX;
  const emerge=Math.min(t*.85,1);
  const light=emerge*emerge*(3-2*emerge)*Math.min(1,(9-t)*.72);
  const swim=t*.93;
  const x=origin-139*t+27*Math.sin(swim);
  const y=106+34*Math.sin(swim+.6);
  if(x>1820||x< -605)return;
  ctx.save();
  // Sparkles remain in world space and dim as the tail moves away.
  for(let i=1;i<=7;i++){
    const lag=(i*.17+t*.55)%1.22;
    const px=x+148*emerge+lag*173;
    if(px<0||px>1536)continue;
    const py=y+28*Math.sin(i*5.64+t*2)-lag*29;
    const size=i%3?18:29;
    ctx.globalAlpha=.8*light*Math.sin(lag*2.575);
    ctx.drawImage(fx,104*k,0,64*k,64*k,px-size/2,py-size/2,size,size);
  }
  for(let i=1;i>=0;i--){
    const q=t-i*1.45;
    if(q<=0)continue;
    const sx=i?x+226+17*Math.sin(swim*1.45):x;
    const sy=i?y+48+23*Math.sin(swim-1.1):y;
    const zoom=Math.min(1,q*.64),dive=1-Math.min(1,Math.max(0,q-6.4)*.38);
    const w=(i?163:398)*(.12+.88*zoom*zoom*(3-2*zoom))*dive;
    if(w<2||sx< -w*.5||sx>1536+w*.5)continue;
    const f=Math.floor(q*(i?15.5:11.8))%20;
    ctx.save();
    ctx.translate(sx,sy);
    ctx.rotate(-.21*Math.cos(swim+.6)+.04*Math.sin(q*4));
    ctx.globalAlpha=light*(i?.76*Math.min(1,q*1.8):1);
    ctx.drawImage(whales,f%5*sw,Math.floor(f/5)*sh,sw,sh,-w*.5,-w*.25,w,w*.5);
    ctx.restore();
  }
  ctx.restore();
}

function passengers(ctx,scene,fx,k,offset,t,shift) {
  for(let i=0;i<scene.cars.length;i++){
    const car=scene.cars[i],first=car[0][0],last=car[car.length-1][1];
    if(last<offset || first>offset+scene.width)continue;
    const age=(t+8.4*i+1.4)%(15+2*i);
    if(age>8.8)continue;
    const p=age/8.8;
    const x=first-31+(last-first+31)*(i===1?1-p:p);
    const head=517+1.3*Math.cos(age*10.6);
    ctx.globalAlpha=.80;
    for(let j=0;j<car.length;j++){
      const l=Math.max(x,car[j][0],scene.rail.x-shift,offset);
      const r=Math.min(x+31,car[j][1],scene.rail.x+scene.rail.width-shift,offset+scene.width);
      if(r-l<.5)continue;
      ctx.drawImage(fx,(227+(l-x)*26/31)*k,93*k,(r-l)*26/31*k,31*k,
        l-offset,head,r-l,553-head);
    }
  }
}

// A short local departs first. The second service brakes to a stop as the
// gate opens at 25 s and leaves once the last tickets have been checked.
export function trainPosition(seconds,width) {
  const t=seconds%66;
  if(t<5 || t>=65 || (t>=25 && t<43))return 0;
  if(t<14)return -width*((t-5)/9)**2;
  if(t<17)return width;
  if(t<25)return width*((25-t)/8)**2;
  if(t<51)return -width*((t-43)/8)**2;
  if(t<57)return width;
  return width*((65-t)/8)**2;
}

// Reveal only the uncovered track. The shore is further away than the ferry,
// which in turn moves more slowly across the field of view than the pillars.
function harbor(ctx,scene,bay,offset,t,shift) {
  const rail=scene.rail;
  const start=rail.x+(shift<0?rail.width+shift:0);
  const end=rail.x+(shift<0?rail.width:shift);
  const left=Math.max(0,start-offset),right=Math.min(scene.width,end-offset);
  if(right-left<1)return;
  const k=bay.width/1728, u=left+.53*offset-445;
  ctx.globalAlpha=.81;
  ctx.drawImage(bay,u*k,0,(right-left)*k,144*k,left,435,right-left,144);
  const x=837+(t%66)*26-offset*.78;
  const l=Math.max(left,x),r=Math.min(right,x+209);
  if(r-l<1)return;
  ctx.globalAlpha=.94;
  ctx.drawImage(bay,(l-x)*k/.95,151*k,(r-l)*k/.95,82*k,l,495+1.7*Math.sin(t*2.4),r-l,77.9);
}

function express(ctx,scene,train,bay,fx,k,offset,t) {
  const rail=scene.rail,shift=trainPosition(t,rail.width);
  if(shift)harbor(ctx,scene,bay,offset,t,shift);
  const start=rail.x+Math.max(shift,0),end=rail.x+rail.width+Math.min(shift,0);
  const left=Math.max(start,offset),right=Math.min(end,offset+scene.width);
  if(right-left<1)return;
  const scroll=offset-shift, texel=train.width/rail.width;
  const sx=Math.max(0,(left-rail.x-shift)*texel);
  ctx.globalAlpha=1;
  ctx.drawImage(train,sx,0,Math.min(train.width-sx,(right-left)*texel),train.height,
    left-offset,rail.y,right-left,rail.height);
  passengers(ctx,scene,fx,k,scroll,t,shift);
  const head=944-scroll, fade=Math.min(1,Math.max(0,(944+shift-rail.x)/58));
  if(head>=-130 && head<scene.width+130 && fade>0){
    if(scene.steam.x+shift>rail.x+65)paintSteam(ctx,scene,scroll,t,breeze(t));
    ctx.globalAlpha=fade*(.65+.08*Math.sin(t*3));
    ctx.drawImage(fx,0,0,96*k,96*k,head-64,467,128,128);
    ctx.globalAlpha=.93*fade;
    ctx.drawImage(fx,104*k,0,64*k,64*k,head-18,512,36,36);
  }
}

export async function loadBackdrop() {
  const scene=await (await localFile('bg-scene.json')).json();
  const poses=await (await localFile('gestures.json')).json();
  const reactions=await (await localFile('reactions.json')).json();
  const flight=new Int16Array(await (await localFile('swifts.bin')).arrayBuffer());
  if(flight.length!==scene.flight.count*scene.flight.frames*2)throw Error('飞鸟轨迹不完整');
  const images=[];
  try {
    for(const file of [scene.layers[0].name,scene.layers[1].name,scene.fx,'cat.png',
      'express.png','gestures.png','crane.png','bay.png','reactions.png','whale.png']){
      images.push(await createImageBitmap(await (await localFile(file)).blob()));
    }
  } catch(error) {
    for (const image of images) image.close?.();
    throw error;
  }
  const [sky,station,fx,cat,train,cast,crane,bay,onlookers,whales]=images,k=fx.width/256;
  const origami=createOrigami(poses,cast,crane,fx,reactions,onlookers);
  const {width,height,clock}=scene;
  const skyLayer=scene.layers[0],skyCrop=sky.width/(1+skyLayer.rate);
  const stationCrop=station.width/(1+scene.stationRate);
  function drawBackdrop(ctx,w,h,pan=0,elapsed=0,event=null) {
    const camera=Math.max(0,Math.min(1,pan))*width;
    const offset=camera*scene.stationRate;
    ctx.fillStyle='#000000';ctx.fillRect(0,0,w,h);
    ctx.save();ctx.scale(w/width,h/height);
    ctx.drawImage(sky,(sky.width-skyCrop)*camera/width,0,skyCrop,sky.height,
      0,0,width,skyLayer.height);
    drawStars(ctx,scene,fx,k,camera*skyLayer.rate,elapsed);
    swifts(ctx,scene,flight,fx,k,camera,elapsed);
    if(event&&event.moonrise)moonTide(ctx,whales,fx,k,camera*skyLayer.rate,event.age);
    express(ctx,scene,train,bay,fx,k,offset,elapsed);
    ctx.globalAlpha=1;
    ctx.drawImage(station,(station.width-stationCrop)*camera/width,0,stationCrop,station.height,
      0,0,width,height);
    const clockX=clock.x-offset;
    if(clockX>=-clock.radius && clockX<=width+clock.radius) paintClock(ctx,clockX,clock,elapsed);
    lanternLight(ctx,scene,fx,k,offset,elapsed,event);
    rain(ctx,scene,offset,elapsed);
    ctx.restore();
  }
  function foreground(ctx,scale,pan,t,event,body) {
    ctx.save();ctx.scale(scale,scale);
    drawCat(ctx,cat,width*pan,t);
    if(event)origami.paper(ctx,event,body,pan);
    leaves(ctx,fx,k,width*pan,t,breeze(t));
    ctx.restore();
  }
  return {
    drawBackdrop,foreground,origami,
    releaseBackdrop() {
      for(const image of images)image.close?.();
      images.length=0;
    }
  };
}
