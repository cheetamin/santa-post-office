// 아주 작은 라우터. 기본은 실제 주소(/student 등)를 쓰고, 미리보기 데모에서는 #/student 형태를 씁니다.
import { h } from './ui.js';

const useHash = !!window.SANTA_DEMO;
let routes = {};
let renderFn = null;

export function currentPath() {
  if (useHash) return (location.hash.replace(/^#/, '').split('?')[0] || '/').replace(/\/+$/, '') || '/';
  return location.pathname.replace(/\/+$/, '') || '/';
}
export function href(path) { return useHash ? `#${path}` : path; }

export function go(path, { replace = false } = {}) {
  if (useHash) {
    if (replace) history.replaceState(null, '', `#${path}`); else history.pushState(null, '', `#${path}`);
    // pushState 는 hashchange 를 일으키지 않으므로 직접 그립니다.
  } else if (replace) history.replaceState(null, '', path);
  else history.pushState(null, '', path);
  render();
}

export function link(path, attrs, ...children) {
  return h('a', { href: href(path), ...attrs, onclick: (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
    e.preventDefault(); go(path);
  } }, ...children);
}

export function setRoutes(r, fn) { routes = r; renderFn = fn; }
export function render() {
  const p = currentPath();
  const handler = routes[p] || routes['*'];
  renderFn(handler, p);
}
// 해시 모드에서는 popstate 와 hashchange 가 함께 일어나므로 하나만 듣습니다.
if (useHash) window.addEventListener('hashchange', render);
else window.addEventListener('popstate', render);
