// 미리보기 데모 빌드: public/ 을 복사하고 절대 경로를 상대 경로로 바꾼 뒤, 서버 코드를 브라우저용으로 묶습니다.
// 실행: node scripts/build-demo.mjs  → demo-dist/
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
const out = 'demo-dist';
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync('public', out, { recursive: true });
fs.rmSync(path.join(out, '_headers'), { force: true });
fs.mkdirSync(path.join(out, 'migrations'), { recursive: true });
fs.copyFileSync('migrations/0001_init.sql', path.join(out, 'migrations/0001_init.sql'));
fs.copyFileSync('migrations/0002_family_pin.sql', path.join(out, 'migrations/0002_family_pin.sql'));
fs.copyFileSync('migrations/0003_feedback_admin.sql', path.join(out, 'migrations/0003_feedback_admin.sql'));
fs.copyFileSync('migrations/0004_school_region.sql', path.join(out, 'migrations/0004_school_region.sql'));
// 미리보기에서는 외부 라이브러리·글꼴을 공개 CDN(고정 버전)에서 불러옵니다.
fs.rmSync(path.join(out, 'vendor'), { recursive: true, force: true });
fs.rmSync(path.join(out, 'fonts'), { recursive: true, force: true });
fs.rmSync(path.join(out, 'robots.txt'), { force: true });
fs.copyFileSync('demo/shim.js', path.join(out, 'demo-shim.js'));
fs.copyFileSync('demo/demo.css', path.join(out, 'css/demo.css'));
await build({ entryPoints: ['src/worker.js'], bundle: true, format: 'esm', outfile: path.join(out, 'server.js'), platform: 'browser', target: 'es2022' });
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
for (const f of walk(out)) {
  if (!/\.(js|css|html)$/.test(f) || f.endsWith('server.js')) continue;
  let s = fs.readFileSync(f, 'utf8');
  s = s.replace("@import url('../fonts/fonts.css');", '');
  s = s.replace("from '../vendor/qrcode.mjs'", "from 'https://cdn.jsdelivr.net/npm/qrcode-generator@2.0.4/dist/qrcode.mjs'");
  const prefix = f.includes(`${path.sep}css${path.sep}`) ? '../' : './';
  s = s.replace(/(['"(`])\/(assets|css|js|fonts|vendor)\//g, `$1${prefix}$2/`);
  fs.writeFileSync(f, s);
}
let html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
html = html
  .replace('<title>우리 반 비밀 산타 우체국</title>', '<title>우리 반 비밀 산타 우체국 (미리보기)</title>\n  <link rel="stylesheet" href="./css/demo.css">\n  <script>window.SANTA_DEMO = true;</script>\n  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Gowun+Dodum&family=Jua&display=swap">\n  <script src="https://cdn.jsdelivr.net/npm/sql.js@1.10.3/dist/sql-asm-memory-growth.js"></script>')
  .replace('<script type="module" src="./js/app.js"></script>', '<script type="module" src="./demo-shim.js"></script>\n  <script type="module" src="./js/app.js"></script>');
fs.writeFileSync(path.join(out, 'index.html'), html);
console.log('demo built:', walk(out).length, 'files');
