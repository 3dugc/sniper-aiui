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

function paintSteam(ctx,scene,camera,time) {
  const x=scene.steam.x-camera;
  if (x < -32 || x > scene.width+136) return;
  const y=scene.steam.y;
  ctx.strokeStyle='#00ee00';
  ctx.lineCap='round';
  for (let i=0;i<3;i++) {
    const age=(time+i*1.15)%8.4;
    if (age>3.35) continue;
    const p=age/3.35;
    const startX=x-96*p*p;
    const startY=y-81*p-4;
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

function paintLanterns(ctx,scene,offset,time) {
  ctx.fillStyle='#00ff00';
  ctx.strokeStyle='#00db00';
  ctx.lineCap='round';
  for (let i=0;i<scene.lanterns.length;i++) {
    const lantern=scene.lanterns[i];
    const x=lantern.x-offset, wetX=lantern.wetX-offset;
    if (Math.max(x,wetX)<-48 || Math.min(x,wetX)>scene.width+48) continue;
    const phase=time*(1.15+.09*i)+2.4*i;
    const breath=.52+.30*Math.sin(phase)+.17*Math.sin(phase*2.4+.9);
    ctx.globalAlpha=.11+.37*breath;
    const y=lantern.y;
    ctx.beginPath();
    ctx.moveTo(x-4.3,y-5);
    ctx.lineTo(x+4.3,y-5);
    ctx.lineTo(x+2.4,y+9);
    ctx.lineTo(x-2.4,y+9);
    ctx.closePath();
    ctx.fill();
    // Short, offset streaks read as broken reflections on wet stone.
    ctx.lineWidth=2.2;
    for (let row=0;row<3;row++) {
      const wave=Math.sin(phase*1.8-1.65*row);
      const halfWidth=10+4*row+5*wave;
      const streakX=wetX+5*Math.sin(phase-1.7*row);
      const streakY=lantern.wetY+16*row;
      ctx.globalAlpha=(.12+.24*breath)*(1-.23*row);
      ctx.beginPath();
      ctx.moveTo(streakX-halfWidth,streakY);
      ctx.lineTo(streakX+halfWidth,streakY);
      ctx.stroke();
    }
  }
}

function rain(ctx,scene,offset,time) {
  for (const e of scene.eaves) {
    const x=e.x-offset;
    if (x < -32 || x>scene.width+32) continue;
    const phase=(time+e.offset)%e.interval;
    if (phase<.61) {
      const p=phase/.61,y=e.top+(e.ground-e.top)*p**1.65;
      ctx.globalAlpha=.68*Math.min(1,p*9);ctx.strokeStyle='#00ee00';ctx.lineWidth=2.4;
      ctx.beginPath();ctx.moveTo(x-1.6,y-6-12*p);ctx.lineTo(x,y);ctx.stroke();
    } else if (phase<1.76) {
      const age=phase-.61;
      if (age<.17) {
        ctx.globalAlpha=.66*(1-age/.17);
        ctx.fillStyle='#00f600';
        ctx.fillRect(x-2,e.ground-2,4,3);
      }
      ripple(ctx,x,e.ground,age,1.15,29);
    }
  }
  for (const p of scene.puddles) {
    const x=p.x-offset;
    if (x < -42 || x>scene.width+42) continue;
    const phase=(time+p.offset)%p.interval;
    if (phase<1.55) ripple(ctx,x,p.y,phase,1.55,41);
  }
}

export async function loadBackdrop() {
  const scene=await (await localFile('bg-scene.json')).json();
  const images=[];
  try {
    for (const layer of scene.layers) images.push(await createImageBitmap(await (await localFile(layer.name)).blob()));
  } catch(error) {
    for (const image of images) image.close?.();
    throw error;
  }
  function drawBackdrop(ctx,w,h,pan=0,elapsed=0) {
    const width=scene.width,height=scene.height;
    const camera=Math.max(0,Math.min(1,pan))*width;
    const offset=camera*scene.stationRate;
    ctx.fillStyle='#000000';
    ctx.fillRect(0,0,w,h);
    for (let i=0;i<images.length;i++) {
      const layer=scene.layers[i],image=images[i];
      // Steam sits on the track side of the cutout arches.
      if (layer.name==='bg-station.png') {
        ctx.save();
        ctx.scale(w/width,h/height);
        paintSteam(ctx,scene,offset,elapsed);
        ctx.restore();
      }
      const crop=image.width/(1+layer.rate);
      const sx=(image.width-crop)*camera/width;
      ctx.drawImage(image,sx,0,crop,image.height,
        0,layer.top*h/height,w,layer.height*h/height);
    }
    ctx.save();ctx.scale(w/width,h/height);
    const clock=scene.clock,clockX=clock.x-offset;
    if (clockX>=-clock.radius && clockX<=width+clock.radius) paintClock(ctx,clockX,clock,elapsed);
    paintLanterns(ctx,scene,offset,elapsed);
    rain(ctx,scene,offset,elapsed);
    ctx.restore();
  }
  return {
    drawBackdrop,
    releaseBackdrop() {
      for (const image of images) image.close?.();
      images.length=0;
    }
  };
}
