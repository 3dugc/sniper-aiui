// 8 x 4 paper poses. The 22-second route divides the crowd's 66-second loop.
// This foreground lane stays between the west railing and the luggage.
export function drawCat(ctx,image,camera,time) {
  const t=time%22;
  const returning=t>=11, age=t%11;
  const distance=Math.min(1,age/4.2);
  const x=500+436*(returning?1-distance:distance)-camera;
  if(x < -70 || x > 1606)return;
  let frame,flip=returning;
  if(age<4.2)frame=Math.floor(distance*72)%12;
  else if(age<6.3)frame=12+Math.min(5,Math.floor((age-4.2)*4));
  else if(age<6.7)frame=18+Math.floor((age-6.3)*10);
  else if(age<9.8)frame=22+Math.floor((age-6.7)*4)%6;
  else if(age<10.2)frame=21-Math.floor((age-9.8)*10);
  else {
    const pivot=Math.floor((age-10.2)*10);
    if(pivot>=4)flip=!flip;
    frame=28+Math.min(pivot,7-pivot);
  }
  const w=image.width/8,h=image.height/4;
  const sx=(frame%8)*w,sy=Math.floor(frame/8)*h;
  ctx.save();
  ctx.translate(x,969);
  if(flip)ctx.scale(-1,1);
  ctx.drawImage(image,sx,sy,w,h,-70,-102.5,140,110);
  ctx.scale(1,-.31);
  ctx.globalAlpha=.16;
  ctx.drawImage(image,sx,sy,w,h,-70,-102.5,140,110);
  ctx.restore();
}
