// The outward walk leads to a little hunt. The return walk ends with a nap.
// Poses 0-31 are the regular gait, 32-45 the hunt, 46-47 the firefly.
function smooth(x) {
  x=Math.max(0,Math.min(1,x));
  return x*x*(3-2*x);
}

function light(ctx,image,x,t,w,h) {
  const approach=smooth((t-5.88)/2.23);
  const escape=smooth((t-8.09)/1.82);
  const dx=x+231-99*approach+171*escape+22*Math.sin(6.3*(t-8.15));
  const y=921+44*approach-180*escape+13*Math.sin(10*(t-8.15))-27*Math.sin(escape*Math.PI);
  const wing=6+(Math.floor(t*14)%2), glow=.91+.18*Math.sin(t*10);
  const size=100*glow;
  ctx.globalAlpha=smooth((t-5.89)/.66)*smooth((10.13-t)/.62);
  ctx.drawImage(image,wing*w,5*h,w,h,dx-size*.5,y-size*.4,size,size*.8);
  ctx.globalAlpha=1;
}

function splash(ctx,x,t) {
  // The hit point stays fixed on the stones when the cat recoils.
  ctx.strokeStyle='#00ed00';
  ctx.lineWidth=3.4;
  for(let i=0;i<2;i++){
    const u=(t-i*.145)/.94;
    if(u<=0||u>=1)continue;
    const r=5+(i?47:72)*Math.sqrt(u),k=r*.19;
    ctx.globalAlpha=(i?.61:.94)*(1-u);
    ctx.beginPath();ctx.moveTo(x-r,969);
    ctx.bezierCurveTo(x-r,969-k,x+r,969-k,x+r,969);
    ctx.bezierCurveTo(x+r,969+k,x-r,969+k,x-r,969);
    ctx.stroke();
  }
  if(t<.54){
    ctx.fillStyle='#00fc00';
    for(let i=0;i<5;i++){
      const u=t/(.36+.042*i);
      if(u>=1)continue;
      ctx.globalAlpha=1-u*u;
      const h=6+4*(1-u),dx=(i%2?-1:1)*(13+12*i)*u;
      ctx.fillRect(x+dx-2,965-4*u*(1-u)*(39+23*Math.cos(i*1.92)),5.4,h);
    }
  }
  ctx.globalAlpha=1;
}

export function drawCat(ctx,image,camera,time) {
  const t=time%22, returning=t>=11, age=t%11;
  // Four planted strides leave room beside the painter's sketchbook. Keep
  // the same world distance per footfall even on a slower approach.
  const strides=4, distance=Math.min(1,age/4.2);
  const x=500+strides*(436/6)*(returning?1-distance:distance)-camera;
  if(x>1611 || x<(t>=5.89&&t<10.13?-390:-75))return;
  const w=image.width/8,h=image.height/6;
  let frame,flip=returning,advance=0,lift=0;
  if(age<4.2)frame=Math.floor(distance*strides*12)%12;
  else if(!returning&&t>=5.9&&t<10.2) {
    if(t<6.31)frame=32+Math.min(2,Math.floor((t-5.9)*9));
    else if(t<6.82)frame=34;
    else if(t<7.66)frame=35+Math.min(2,Math.floor((t-6.82)*5));
    else if(t<8.16){
      const u=Math.max(0,(t-7.70)/.46);
      advance=92*u;
      lift=4*u*(1-u)*52;
      frame=u<.17?38:u<.77?39:40;
    } else if(t<9.06) {
      advance=92;
      frame=t<8.27?41:t<8.39?42:t<8.56?43:t<8.94?44:35;
    } else if(t<9.50) {
      const u=(t-9.06)/.44;
      advance=92*(1-u);
      lift=4*u*(1-u)*31;
      frame=u<.84?45:38;
    } else frame=t<9.61?36:t<9.71?35:t<9.98?44:34;
  } else if(age<6.3)frame=12+Math.min(5,Math.floor((age-4.2)*4));
  else if(age<6.7)frame=18+Math.min(3,Math.floor((age-6.3)*10));
  else if(age<9.8)frame=22+Math.floor((age-6.7)*4)%6;
  else if(age<10.2)frame=21-Math.min(3,Math.floor((age-9.8)*10));
  else {
    const pivot=Math.min(7,Math.floor((age-10.2)*10));
    if(pivot>=4)flip=!flip;
    frame=28+Math.min(pivot,7-pivot);
  }
  ctx.save();
  const sx=(frame%8)*w,sy=Math.floor(frame/8)*h;
  if(t>8.16&&t<9.25)splash(ctx,x+135,t-8.16);
  if(t>5.89&&t<10.13)light(ctx,image,x,t,w,h);
  if(x+advance>=-75){
    ctx.translate(x+advance,969);
    if(flip)ctx.scale(-1,1);
    ctx.drawImage(image,sx,sy,w,h,-75,-107.5-lift,150,120);
    ctx.scale(1,-.31);
    ctx.globalAlpha=.16-.0016*lift;
    ctx.drawImage(image,sx,sy,w,h,-75,-107.5-lift,150,120);
  }
  ctx.restore();
}
