import { mkdir, readFile, writeFile } from 'node:fs/promises';

const reference = await readFile(new URL('../../design/app7x.html', import.meta.url), 'utf8');
const style = reference.match(/<style>([\s\S]*?)<\/style>/);
const layout = reference.match(/<body>([\s\S]*?)<script>/);
const canvas = reference.match(/(const cv=document.getElementById\('brain'\),[\s\S]*?)(?=\/\* pulso ambiente:)/);
if (!style || !layout || !canvas) throw new Error('Design aprovado incompleto.');
await writeFile(new URL('../src/approved.css', import.meta.url), style[1], 'utf8');
await writeFile(new URL('../src/approved-markup.html', import.meta.url), layout[1], 'utf8');

// Use the approved drawing routines only. The demo data and dashboard script never enter the bundle.
const drawing = canvas[1]
  .replace("const cv=document.getElementById('brain'),", "const cv=canvas,")
  .replace("addEventListener('resize',()=>{sizeB();sizeM()});", "")
  .replace(/const GATES=GL\.map[^\n]*\n/, '')
  .replace('requestAnimationFrame(frame);const dt', 'handle=requestAnimationFrame(frame);const dt')
  .replace('if(!brainOn()){mini(now);return}', 'if(!canvas.isConnected)return;')
  .replace('const s=ST||{steps:[],none:true}', 'const s=reading.current');
await writeFile(new URL('../src/approved-canvas.js', import.meta.url), `
export function startBrain(canvas, reading) {
  const brand = new Image();
  brand.src = '/brand.png';
  const IMG = { '7X': brand };
  let handle, busy = false, flash = 0, stT = performance.now();
  ${drawing}
  const resize = new ResizeObserver(sizeB);
  resize.observe(canvas);
  handle = requestAnimationFrame(frame);
  return () => { resize.disconnect(); cancelAnimationFrame(handle); };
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
