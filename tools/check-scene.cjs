// node tools/check-scene.cjs [unpacked .aix directory]
// Render real pixels with the same renderer. No browser, network or device.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {createHash}=require('node:crypto');
const {loadImage,createCanvas}=require('@napi-rs/canvas');
const root=path.resolve(process.argv[2]||path.join(__dirname,'..'));
const read=name=>fs.readFileSync(path.join(root,'assets',name));
const moduleAt=file=>import(pathToFileURL(path.join(root,file)).href);
const motion=JSON.parse(read('motion.json'));
const open=new Map();
let decoded=0,fail='';
global.fetch=async url=>{
  const name=path.basename(url);
  assert.equal(url,'/assets/'+name);
  if(fail===name)return new Response(null,{status:404});
  const res=new Response(read(name)),blob=res.blob.bind(res);
  res.blob=async()=>Object.assign(await blob(),{name});
  return res;
};
global.createImageBitmap=async blob=>{
  const img=await loadImage(Buffer.from(await blob.arrayBuffer()));
  decoded+=img.width*img.height*4;
  open.set(img,blob.name);
  img.close=()=>assert(open.delete(img),'Double release of '+blob.name);
  return img;
};
function checkMotion(){
  const bytes=read('motion-track.bin'),stride=motion.entities.length*8;
  assert.equal(bytes.length,stride*motion.count);
  assert.equal(motion.cycle,66);
  assert.equal(motion.count,motion.fps*motion.cycle);
  const track=['circle-pin','violinist','raincoat','porter','schoolmaster','weaver',
    'umbrella-mender','gardener','theatergoer','full-cap'];
  let maxStep=0;
  for(const id of track){
    const i=motion.entities.findIndex(actor=>actor.id===id);
    assert(i>=0);
    const home=i*8;
    assert.equal(bytes.readBigUInt64LE(home),bytes.readBigUInt64LE(home+bytes.length-stride),'Loop seam '+id);
    for(let a=home;a<bytes.length-stride;a+=stride){
      const b=a+stride;
      if(!bytes.readUInt16LE(a+6)||!bytes.readUInt16LE(b+6))continue;
      const delta=k=>(bytes.readUInt16LE(a+k)-bytes.readUInt16LE(b+k))/4;
      const step=Math.hypot(delta(0),delta(2));
      assert(step<11,'Position discontinuity '+id);
      if(!step)assert.equal(delta(4),0,'Standing scale changed '+id);
      maxStep=Math.max(step,maxStep);
    }
  }
  return Number(maxStep.toFixed(3));
}
async function main(){
  const {StationStory}=await moduleAt('story.js'),{loadStreet}=await moduleAt('renderer.js');
  const {trainPosition}=await moduleAt('backdrop.js');
  const maxStep=checkMotion();
  for(const t of [0,5,25,42,65,66])assert.equal(Math.abs(trainPosition(t,1)),0);
  for(const t of [14,16,51,54])assert.equal(Math.abs(trainPosition(t,1)),1);
  // Walking past either end should never fire a cue. Both orders of the
  // two visits work, including one swipe across the centre of the scene.
  for(const [a,b] of [[.805,.245],[.445,.585],[.05,.35],[.98,.70]]){
    const story=new StationStory(),events=[];
    for(let i=0;i<180;i++)assert.equal(story.sample(i/180,i/30),null);
    for(let i=0;i<1200;i++){
      const cue=story.sample(i<300?a:b,i/30);
      if(cue&&cue.age===0)events.push(cue.moonrise);
    }
    assert.deepEqual(events,[false,(a<=.5)!==(b<=.5)]);
  }
  const stage=await loadStreet(),story=new StationStory(),images=decoded;
  const canvas=createCanvas(480,320),ctx=canvas.getContext('2d');
  const hash=createHash('sha256'),paint=ctx.drawImage.bind(ctx);
  const seen={'whale.png':new Set(),'crane.png':new Set(),'cat.png':new Set(),
    'gestures.png':new Set(),'reactions.png':new Set()};
  let whales=0,pair=false;
  ctx.drawImage=(img,sx,sy,sw,sh,...dst)=>{
    const name=open.get(img);
    assert(name&&sx>=0&&sy>=0&&sw>0&&sh>0&&sx+sw<=img.width+1e-5&&sy+sh<=img.height+1e-5,
      'Out of bounds '+name);
    assert(dst.every(Number.isFinite)&&dst[2]>0&&dst[3]>0);
    if(name==='whale.png')whales++;
    if(seen[name])seen[name].add(sx+','+sy);
    paint(img,sx,sy,sw,sh,...dst);
  };
  try{
    for(let i=0;i<motion.count;i++){
      const t=i/motion.fps;
      const ease=x=>{const u=Math.min(1,Math.max(0,x));return u*u*(3-2*u)};
      // Follow the whales back west, and stay there through the cat's
      // return walk and nap before checking the full platform sweep.
      const pan=.245+.56*ease((t-9)/3.5)-.805*ease((t-22)/10)
        +ease((t-44)/10)-.755*ease((t-55)/11);
      const evt=story.sample(pan,t);
      whales=0;
      stage.draw(ctx,480,320,pan,t,evt);
      if(whales){assert(evt?.moonrise && evt.age>=5.6 && whales<=2);pair||=whales===2}
      const pixels=canvas.data();
      const packed=new Uint32Array(pixels.buffer,pixels.byteOffset,pixels.byteLength/4);
      let channels=0;
      for(let j=0;j<packed.length;j++)channels|=packed[j];
      assert(!(channels&0xff00ff) && (channels&0xff00),'Invalid color or empty frame '+i);
      hash.update(pixels);
      assert(ctx.getTransform().isIdentity&&ctx.globalAlpha===1);
    }
    assert(pair,'No paired crossing');
    const poses=Object.fromEntries(Object.keys(seen).map(key=>[key,seen[key].size]));
    assert.equal(poses['whale.png'],20);
    assert.equal(poses['crane.png'],12);
    assert.equal(poses['cat.png'],48);
    assert.equal(poses['gestures.png'],58);
    assert.equal(poses['reactions.png'],32);
    console.log(JSON.stringify({frames:motion.count,decodedBytes:images,maxStep,poses,hash:hash.digest('hex')}));
  }finally{stage.release()}
  assert.equal(open.size,0);
  for(fail of ['whale.png',motion.pages[2]]){
    await assert.rejects(loadStreet(),/素材读取失败/);
    assert.equal(open.size,0,'Bitmap leak after '+fail);
  }
}
main().catch(e=>{console.error(e);process.exitCode=1});
