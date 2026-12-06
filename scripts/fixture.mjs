import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { setTimeout } from 'node:timers/promises';
import { build } from 'esbuild';
import { png } from './png.mjs';

export async function fixture(port = 0) {
  const mock = await build({ entryPoints: ['test/mock.ts'], bundle: true, write: false, format: 'esm' });
  const blue = png(240, 180, (x, y) => x % 28 < 4 || y % 28 < 4 ? [133, 175, 219, 255] : [73, 121, 178, 255]);
  const green = png(180, 240, (x, y) => x % 28 < 4 || y % 28 < 4 ? [185, 216, 158, 255] : [104, 156, 101, 255]);
  const astronaut = await readFile('test/assets/astronaut.png');
  const runner = await readFile('test/assets/runner.jpg');
  let mutable = png(astronaut.readUInt32BE(16), astronaut.readUInt32BE(20), () => [73, 121, 178, 255]);
  const routes = new Map([
    ['/', ['text/html', await readFile('test/fixture.html')]],
    ['/mobile', ['text/html', await readFile('test/mobile-fixture.html')]],
    ['/mobile.js', ['text/javascript', `
      document.querySelector('#append-runner').onclick = () => {
        const image = new Image(); image.alt = 'Runner added dynamically'; image.src = '/runner.jpg?added=1';
        const target = document.querySelector('#added'); target.append(image); image.scrollIntoView();
      };`]],
    ['/mock', ['text/html', await readFile('test/mock.html')]],
    ['/mock.js', ['text/javascript', mock.outputFiles[0].text]],
    ['/fixture.js', ['text/javascript', `
      document.querySelector('#replace').onclick = () => { document.querySelector('#static').src = '/green.png'; };
      document.querySelector('#append').onclick = () => {
        const image = new Image(154, 96); image.id = 'appended'; image.alt = 'Appended pattern'; image.src = '/blue.png';
        document.querySelector('#added').append(image);
      };`]],
    ...['/blue.png', '/duplicate.png', '/slow.png'].map((url) => [url, ['image/png', blue]]),
    ['/green.png', ['image/png', green]],
    ['/astronaut.png', ['image/png', astronaut]],
    ...['/runner.jpg', '/slow-runner.jpg'].map((url) => [url, ['image/jpeg', runner]]),
    ['/shape.svg', ['image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" width="154" height="96"><rect width="154" height="96" fill="#aac6de"/></svg>']],
  ]);
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://127.0.0.1').pathname;
    if (path === '/mutable.png') {
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }).end(mutable);
      return;
    }
    const route = routes.get(path);
    if (!route) { res.writeHead(404).end(); return; }
    if (path === '/slow.png' || path === '/slow-runner.jpg') await setTimeout(800);
    res.writeHead(200, { 'Content-Type': route[0], 'Cache-Control': 'max-age=60' }).end(route[1]);
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  return { server, url: `http://127.0.0.1:${server.address().port}`, changeImage: () => { mutable = astronaut; } };
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  console.log(`PureView fixture at ${(await fixture(4173)).url}`);
}
