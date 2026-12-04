import { mkdir, readFile, writeFile } from 'node:fs/promises';

const reference = await readFile(new URL('../../design/app7x.html', import.meta.url), 'utf8');
const style = reference.match(/<style>([\s\S]*?)<\/style>/);
const layout = reference.match(/<body>([\s\S]*?)<script>/);
if (!style || !layout) throw new Error('Design aprovado incompleto.');
await writeFile(new URL('../src/approved.css', import.meta.url), style[1], 'utf8');
await writeFile(new URL('../src/approved-markup.html', import.meta.url), layout[1], 'utf8');

// Move only the approved CSS and drawing routines into the bundle.
const brain = await readFile(new URL('../../design/brain-demo.html', import.meta.url), 'utf8');
const brainStyle = brain.match(/<style>([\s\S]*?)<\/style>/);
const canvas = brain.match(/(const cv=\$\('cv'\),[\s\S]*?)(?=\nframe\(\);)/);
if (!brainStyle || !canvas) throw new Error('Design aprovado do Cérebro incompleto.');
const scoped = brainStyle[1]
  .replace(':root{', ':scope{')
  .replace('html,body{', ':scope{')
  .replace('#app{', '.brain-grid{');
await writeFile(new URL('../src/approved-brain.css', import.meta.url), '@scope (.brain-view){\n' + scoped + '\n}', 'utf8');
const drawing = canvas[1]
  .replace("const cv=$('cv'),", 'const cv=canvas,')
  .replace("addEventListener('resize',build);build();", 'const resize=new ResizeObserver(build);resize.observe(cv);build();')
  .replaceAll('Math.min((W-360)*.62,H*.66)', 'Math.max(32,Math.min(Math.max((W-360)*.62,W*.25),H*.66))')
  .replaceAll('CY-S*.48+t*S*.96', 'CY+(t-.5)*Math.max(176,S*.96)')
  .replace('s.x=170+', 's.x=Math.min(170,W*.3)+')
  .replace('x:W-150-', 'x:W-Math.min(150,W*.28)-')
  .replace('cx.shadowBlur=6+s.a*16;', 'cx.shadowBlur=off?0:6+s.a*16;')
  .replace('function frame(){T+=1/60;', 'function frame(now){if(now+.7<nextFrame){handle=requestAnimationFrame(frame);return}nextFrame=Math.max(nextFrame,now-1000/60)+1000/60;T+=1/60;')
  .replace('requestAnimationFrame(frame)}', 'handle=requestAnimationFrame(frame)}');
await writeFile(new URL('../src/approved-canvas.js', import.meta.url), `
import { FILTERS, SOURCES } from './brain-state';
export function startBrain(canvas) {
  const NAME = Object.fromEntries(FILTERS.map(x => [x.key,x.label]));
  const COL = Object.fromEntries(FILTERS.map(x => [x.key,x.color]));
  const SRC = SOURCES.map(x => x.label), SCOL = SOURCES.map(x => x.color);
  const rnd = (a,b) => a + Math.random() * (b-a);
  let handle, nextFrame = performance.now(), MODE = {src: []};
  ${drawing}
  handle = requestAnimationFrame(frame);
  return {
    reset(sourceIds, color) {
      MODE = {src: sourceIds};
      mood = color;
      F = FT = LK = LKT = glow = 0;
      parts = []; pulses = [];
      nodes.forEach(n => { n.e = 0; });
      srcs.forEach(s => { s.a = 0; });
    },
    step(sourceId, fraction) {
      FT = .12 + .5 * fraction;
      if (MODE.src.includes(sourceId) && nodes.length && srcs[sourceId]) shoot(srcs[sourceId]);
    },
    complete(category, entered) {
      const gate = gates.find(g => g.k === category);
      if (gate && nodes.length) exitTo(gate);
      FT = entered ? 1 : 0;
      LKT = entered ? 1 : 0;
      if (entered) glow = 1.4;
    },
    dispose() { resize.disconnect(); cancelAnimationFrame(handle); }
  };
}`, 'utf8');

const room = await readFile(new URL('../../windows/backend/match-room.html', import.meta.url), 'utf8');
const code = room.match(/<script>([\s\S]*?)<\/script>/);
const roomStyle = room.match(/<style>([\s\S]*?)<\/style>/);
if (!code || !roomStyle) throw new Error('Sala de partida inválida.');
const roomPort = new URL('../public/room/', import.meta.url);
await mkdir(roomPort, { recursive: true });
await writeFile(new URL('index.html', roomPort), room
  .replace(roomStyle[0], '<link rel="stylesheet" href="./room.css">')
  .replace(code[0], '<script src="./room.js"></script>'), 'utf8');
await writeFile(new URL('room.css', roomPort), roomStyle[1], 'utf8');
const bridge = `
const roomTransport = {
  addEventListener(kind, handle) {
    if (kind !== 'message') return;
    window.addEventListener('message', event => {
      if (event.source === window.parent && event.data?.channel === 'sevenx-room') handle(event.data);
    });
  },
  postMessage(kind) {
    if (kind === 'room-ready' || kind === 'consult-lives')
      window.parent.postMessage({ channel: 'sevenx-room', kind }, '*');
  },
};
`;
await writeFile(new URL('room.js', roomPort), bridge + code[1].replaceAll('window.chrome.webview','roomTransport'), 'utf8');
