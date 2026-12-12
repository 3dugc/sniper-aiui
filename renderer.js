import { loadBackdrop } from './backdrop.js';

const worldWidth = 1536;
const worldHeight = 1024;
const fields = 4;
const byDepth = (a,b) => b.ground-a.ground || a.y-b.y || a.order-b.order;

async function asset(name) {
  const response = await fetch('/assets/' + name);
  if (response.ok === false) throw new Error('站台素材读取失败 ' + name);
  return response;
}

export async function loadStreet() {
  const motion = await (await asset('motion.json')).json();
  const buffer = await (await asset('motion-track.bin')).arrayBuffer();
  const track = new Uint16Array(buffer);
  const count = motion.entities.length;
  if (track.length !== count * motion.count * fields) throw new Error('站台走位数据不完整');
  const backgrounds = await loadBackdrop();
  const sheets = [];
  const positions = motion.entities.map((entity, order) => ({
    ground:entity.ground ? 1 : 0, actor:!!entity.id, order,
    reaction:backgrounds.origami.roles[entity.id]
  }));
  const visible = [];
  const leads = {
    conductor:positions[motion.entities.findIndex(e=>e.id==='conductor')],
    courier:positions[motion.entities.findIndex(e=>e.id==='courier')]
  };
  const body = {};

  function release() {
    for (const image of sheets) image.close?.();
    sheets.length = 0;
    backgrounds.releaseBackdrop();
  }

  try {
    for (const file of motion.pages) {
      const response = await asset(file);
      sheets.push(await createImageBitmap(await response.blob()));
    }
  } catch (error) {
    release();
    throw error;
  }

  function draw(ctx, width, height, pan, timeSeconds, event=null) {
    if (!sheets.length || width <= 0 || height <= 0) return;
    const scale = Math.min(width / worldWidth, height / worldHeight);
    const w = worldWidth * scale, h = worldHeight * scale;
    const ox = (width - w) / 2, oy = (height - h) / 2;
    pan = Math.max(0, Math.min(1, pan || 0));
    const elapsed = Math.max(0, timeSeconds || 0);
    const t = elapsed % motion.cycle;
    const sample = t * motion.fps;
    const tick = Math.min(motion.count - 1, Math.floor(sample));
    const fraction = sample - tick;
    const start = tick * count * fields;
    const next = ((tick + 1) % motion.count) * count * fields;
    if (ox || oy) {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, width, height);
      ctx.save();
      ctx.translate(ox, oy);
    }
    backgrounds.drawBackdrop(ctx, w, h, pan, elapsed, event);
    const camera=pan*w;
    let shown=0;
    for (let i = 0; i < count; i++) {
      const a=start+i*fields, id=track[a+3];
      if (!id) continue;
      const item=positions[i];
      // Most actors hold their pose across many display frames. Cache the
      // endpoints at 30 Hz, but continue moving the camera at display rate.
      if (item.sample!==tick) {
        const b=next+i*fields, to=track[b+3] ? b : a;
        item.sample=tick;
        item.wx=track[a]; item.wy=track[a+1]; item.size=track[a+2];
        item.dx=track[to]-item.wx;
        item.dy=track[to+1]-item.wy;
        item.ds=track[to+2]-item.size;
        item.moving=item.dx || item.dy || item.ds;
      }
      if (item.moving || item.id!==id || item.scale!==scale ||
          item.lastX!==item.wx || item.lastY!==item.wy || item.lastSize!==item.size) {
        const x=item.wx+fraction*item.dx;
        const y=item.wy+fraction*item.dy;
        const size=item.size+fraction*item.ds;
        const depth=Math.max(0, Math.min(1, (y / (worldHeight*4) - .55) / .377));
        const tex=motion.tiles[id-1];
        const magnification=size*scale/(4*tex[7]);
        item.factor=.78+.22*depth;
        item.left=(x*.25-worldWidth*.5)*item.factor*scale+w*.5+tex[5]*magnification;
        item.w=tex[3]*magnification;
        item.h=tex[4]*magnification;
        item.top=y*.25*scale+tex[6]*magnification;
        item.y=y;
        item.scale=scale;
        item.id=id;
        item.tex=tex;
        item.lastX=x;item.lastY=y;item.lastSize=size;
      }
      const left=item.left-camera*item.factor;
      if (left+item.w<=0 || left>=w) continue;
      item.x=left;
      visible[shown++]=item;
    }
    visible.length=shown;
    visible.sort(byDepth);
    const lead=event && event.age<6.97 && leads[event.actor];
    if(lead){
      body.center=(lead.lastX*.25-worldWidth*(pan+.5))*lead.factor+worldWidth*.5;
      body.foot=lead.y*.25;
      body.size=lead.lastSize*.25;
    }
    // Only the near, wet flagstones mirror passengers. Keep the reflections
    // below the shoes and behind the entire crowd in a single flipped pass.
    ctx.save();
    ctx.scale(1,-1);
    ctx.globalAlpha=.135;
    for (let i=shown-1;i>=0;i--) {
      const item=visible[i];
      if (item.ground || item.y < 4*775) break;
      if (!item.actor) continue;
      const tex=item.tex, foot=item.top+item.h;
      const rh=Math.min(item.h*.34,h-foot);
      if (rh>0) ctx.drawImage(sheets[tex[0]],tex[1],tex[2],tex[3],tex[4],
        item.x,-foot-rh,item.w,rh);
    }
    ctx.restore();
    const acting=event && event.age<backgrounds.origami.actingUntil;
    for (let i=0;i<shown;i++) {
      const item=visible[i],tex=item.tex;
      if (acting && item===lead && backgrounds.origami.pose(ctx,body,event,scale))continue;
      if (acting && item.reaction && backgrounds.origami.reaction(ctx,item,event,elapsed,scale))continue;
      ctx.drawImage(sheets[tex[0]],tex[1],tex[2],tex[3],tex[4],item.x,item.top,item.w,item.h);
    }
    backgrounds.foreground(ctx,scale,pan,elapsed,lead?event:null,body);
    if (ox || oy) ctx.restore();
  }

  return {draw, release};
}
