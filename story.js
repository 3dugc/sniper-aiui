// Only head direction and time are used. A visit must settle before a cue can
// start, and a new view must be visited before the same actor can perform again.
export class StationStory {
  constructor() {
    this.event = {actor:'', age:0, side:0};
    this.reset();
  }
  reset() {
    this.at = -1;
    this.last = -1;
    this.west = -Infinity;
    this.east = -Infinity;
    this.lastPan = NaN;
    this.canStart = true;
    this.event.actor = '';
    this.visited = 0;
    this.event.moonrise = false;
  }
  sample(pan,time) {
    if(time < this.last)this.reset();
    if(this.last<0 || time-this.last>.45 || Math.abs(pan-this.anchor)>.034) {
      this.anchor=pan;
      this.at=time;
    }
    this.last=time;
    const moved=Math.abs(pan-this.lastPan);
    if(moved>.18 || (moved>.10 && (pan<=.5)!==(this.lastPan<=.5)))this.canStart=true;
    const evt=this.event;
    if(evt.actor) {
      evt.age=time-this.begin;
      if(evt.age<(evt.moonrise?14.8:7.3))return evt;
      evt.actor='';
      this.at=time;
    }
    if(!this.canStart || time-this.at<1.75)return null;
    // Each actor stays in their own part of the platform, well clear of the gate.
    const west=pan<=.5;
    if(time-(west?this.west:this.east)<24)return null;
    // Avoid interrupting the stationer's dispatch gesture on the train cycle.
    const t=time%66;
    if(west && ((t>14.4 && t<31)||(t>40 && t<47)))return null;
    if(!west && t>15.3 && t<20.6)return null;
    evt.actor=west?'conductor':'courier';
    evt.side=west?1:-1;
    evt.age=0;
    this.visited|=west?1:2;
    evt.moonrise=this.visited===3;
    if(evt.moonrise)this.visited=0;
    if(west)this.west=time;
    else this.east=time;
    this.begin=time;
    this.lastPan=pan;
    this.canStart=false;
    return evt;
  }
}

const clamp=x=>Math.max(0,Math.min(1,x));
const smooth=x=>(x=clamp(x),x*x*(3-2*x));
function cubic(a,b,c,d,u) {
  const v=1-u;
  return (a*v*v+3*b*u*v+3*c*u*u)*v+d*u*u*u;
}

// The plane of the bird moves gradually from the actor's depth to that of
// the moon. Turning the head never pins the effect to the screen.
function flight(out,bx,by,side,age,end) {
  const p=clamp((age-1)/4.8), y0=by-20;
  if(p<.49) {
    const q=p/.49;
    out.x=cubic(bx,bx+side*205,bx+side*305,bx+side*179,q);
    out.y=cubic(y0,y0-73,334,266,q);
    out.dir=side*(1-smooth((q-.62)*6)*2);
  } else {
    const q=(p-.49)/.51;
    out.x=cubic(bx+side*179,bx+side*48,end-side*258,end,q);
    out.y=cubic(266,195,57,93,q);
    const dx= -side*131*(1-q)**2+2*(1-q)*q*(end-side*306-bx)+q*q*side*258;
    out.dir=Math.max(-1,Math.min(1,dx/62));
  }
  out.p=p;
  out.size=(66+68*Math.sin(p*Math.PI))*(1-smooth((p-.79)/.22));
}

export function createOrigami(poses,cast,crane,fx,reactions,onlookers) {
  const k=cast.width/poses.width, cw=crane.width/4,ch=crane.height/3, glowScale=fx.width/256;
  const detail=onlookers.width/reactions.width;
  const tip={},trail={};
  function star(ctx,x,y,size,light) {
    if(x < -size || x>1536+size || size<1 || light<=.002)return;
    ctx.globalAlpha=light;
    ctx.drawImage(fx,104*glowScale,0,64*glowScale,64*glowScale,x-size/2,y-size/2,size,size);
  }
  function paper(ctx,event,body,pan) {
    const {age,side,actor}=event;
    if(age<.24 || age>6.97)return;
    const frames=poses[actor], step=Math.min(poses.fps,Math.round(age*poses.fps));
    const hand=frames[step], size=body.size/hand.units;
    const x=body.center+hand.hand[0]*size+side*14*smooth((age-.52)/.48);
    const y=body.foot+hand.hand[1]*size;
    const target=1394-pan*1536*.42;
    ctx.save();
    if(age<1) {
      tip.x=x;tip.y=y-20;tip.size=63*smooth((age-.24)/.45);tip.dir=side;tip.p=0;
    } else if(age<5.8) {
      flight(tip,x,y,side,age,target);
      for(let i=5;i>=1;i--){
        const past=age-i*.086;
        if(past<=1)continue;
        flight(trail,x,y,side,past,target);
        star(ctx,trail.x,trail.y+Math.sin(age*5+i)*8,23-2.3*i,(6-i)*.145);
      }
    }
    if(age>5.24){
      const p=clamp((age-5.24)/1.7);
      for(let i=0;i<7;i++){
        const a=6.283185*i/7+.37;
        const r=(35+95*(1-(1-p)**3))*(i%2?.7:1);
        star(ctx,target+Math.cos(a)*r,93+Math.sin(a)*r*.61,(i%2?26:40)*(1-.56*p),.9*Math.sin(p*Math.PI));
      }
    }
    if(age<5.8 && tip.x>-120 && tip.x<1656 && tip.size>1){
      const phase=(Math.max(0,age-.58)*1.53+.42*Math.sin(tip.p*6));
      const frame=Math.floor(phase*12)%12;
      const w=tip.size*1.26, h=w*ch/cw;
      ctx.globalAlpha=.33;
      ctx.drawImage(fx,0,0,96*glowScale,96*glowScale,tip.x-w*.67,tip.y-w*.67,1.34*w,1.34*w);
      ctx.globalAlpha=1;
      ctx.translate(tip.x,tip.y);
      ctx.scale((tip.dir<0?-1:1)*(.45+.55*Math.abs(tip.dir)),1);
      ctx.rotate(-.19+.17*Math.sin(tip.p*8));
      ctx.drawImage(crane,frame%4*cw,Math.floor(frame/4)*ch,cw,ch,-w/2,-h/2,w,h);
    }
    ctx.restore();
  }
  function pose(ctx,body,evt,scale) {
    const clip=poses[evt.actor], i=Math.round(evt.age*poses.fps);
    if(i>=clip.length)return false;
    const f=clip[i], src=f.rect;
    const unit=body.size*scale/f.units;
    const x=body.center*scale-f.foot[0]*unit,y=body.foot*scale-f.foot[1]*unit;
    const w=src[2]*unit,h=src[3]*unit;
    ctx.drawImage(cast,src[0]*k,src[1]*k,src[2]*k,src[3]*k,x,y,w,h);
    return true;
  }
  function reaction(ctx,item,evt,time,scale) {
    const role=item.reaction;
    if(role.side!==evt.side)return false;
    const i=Math.round((evt.age-role.delay)*reactions.fps);
    if(i<0 || i>=role.frames.length || !role.tiles.includes(item.id))return false;
    // An entire glance must fit between handoffs. The pose is anchored to
    // the original shoes, including the tiny shifts from body weight.
    const at=(time-evt.age+role.delay+66)%66;
    for(let j=0;j<role.starts.length;j++){
      const interval=role.starts[j];
      if(at<interval[0] || at>interval[1])continue;
      const f=role.frames[i],src=f.rect;
      const unit=item.lastSize*.25*scale/f.units;
      const x=item.x-item.tex[5]*(item.w/item.tex[3])-f.foot[0]*unit;
      const y=item.y*.25*scale-f.foot[1]*unit;
      ctx.drawImage(onlookers,src[0]*detail,src[1]*detail,src[2]*detail,src[3]*detail,
        x,y,src[2]*unit,src[3]*unit);
      return true;
    }
    return false;
  }
  let actingUntil=Math.max(poses.conductor.length,poses.courier.length)/poses.fps;
  for(const id in reactions.actors){
    const role=reactions.actors[id];
    actingUntil=Math.max(actingUntil,role.delay+role.frames.length/reactions.fps);
  }
  return {pose,paper,reaction,roles:reactions.actors,actingUntil};
}
