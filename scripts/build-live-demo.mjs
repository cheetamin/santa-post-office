// 관리실 「화면 예시」 빌드: public/demo/ 에 예시 전용 페이지를 만듭니다.
// 실행: node scripts/build-live-demo.mjs (서버 코드나 마이그레이션을 바꾼 뒤 다시 실행해 주세요)
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
const out = 'public/demo';
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'migrations'), { recursive: true });
for (const f of fs.readdirSync('migrations').filter((x) => x.endsWith('.sql'))) fs.copyFileSync(path.join('migrations', f), path.join(out, 'migrations', f));
fs.copyFileSync('demo/live-shim.js', path.join(out, 'example.js'));
fs.copyFileSync('demo/live-demo.css', path.join(out, 'example.css'));
fs.copyFileSync('demo/vendor/sql-asm.js', path.join(out, 'sql-asm.js'));
fs.writeFileSync(path.join(out, 'flag.js'), 'window.SANTA_DEMO = true;\n');
await build({ entryPoints: ['src/worker.js'], bundle: true, format: 'esm', outfile: path.join(out, 'server.js'), platform: 'browser', target: 'es2022', minify: true, legalComments: 'none' });
let html = fs.readFileSync('public/index.html', 'utf8');
html = html
  .replace('<title>우리 반 비밀 산타 우체국</title>', '<title>화면 예시 · 우리 반 비밀 산타 우체국</title>\n  <link rel="stylesheet" href="/demo/example.css">\n  <script src="/demo/flag.js"></script>\n  <script src="/demo/sql-asm.js"></script>')
  .replace('<script type="module" src="/js/app.js"></script>', '<script type="module" src="/demo/example.js"></script>\n  <script type="module" src="/js/app.js"></script>');
fs.writeFileSync(path.join(out, 'index.html'), html);
console.log('example built:', fs.readdirSync(out));
