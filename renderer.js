import { loadBackdrop } from './backdrop.js';

const worldWidth = 1536;
const worldHeight = 1024;
const fields = 4;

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
  const positions = motion.entities.map((entity, order) => ({ground: !!entity.ground, order}));
  const visible = [];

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

  function draw(ctx, width, height, pan, timeSeconds) {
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
    backgrounds.drawBackdrop(ctx, w, h, pan, elapsed);
    visible.length = 0;
    for (let i = 0; i < count; i++) {
      const a = start + i * fields;
      if (track[a + 3] === 0) continue;
      const b = next + i * fields;
      const f = track[b + 3] ? fraction : 0;
      const wx = (track[a] + (track[b] - track[a]) * f) / 4;
      const y = (track[a + 1] + (track[b + 1] - track[a + 1]) * f) / 4;
      const size = (track[a + 2] + (track[b + 2] - track[a + 2]) * f) / 4;
      const depth = Math.max(0, Math.min(1, (y / worldHeight - .55) / .377));
      const x = (wx - pan * worldWidth - worldWidth / 2) * (.78 + .22 * depth) + worldWidth / 2;
      const tex = motion.tiles[track[a + 3] - 1];
      const magnification = size * scale / tex[7];
      const left = x * scale + tex[5] * magnification;
      const spriteWidth = tex[3] * magnification;
      if (left + spriteWidth <= 0 || left >= w) continue;
      const item = positions[i];
      item.y = y;
      item.tex = tex;
      item.x = left;
      item.top = y * scale + tex[6] * magnification;
      item.w = spriteWidth;
      item.h = tex[4] * magnification;
      visible.push(item);
    }
    visible.sort((a,b) => Number(b.ground) - Number(a.ground) || a.y - b.y || a.order - b.order);
    for (const item of visible) {
      const tex = item.tex;
      ctx.drawImage(sheets[tex[0]],tex[1],tex[2],tex[3],tex[4],item.x,item.top,item.w,item.h);
    }
    if (ox || oy) ctx.restore();
  }

  return {draw, release};
}
