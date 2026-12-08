// 서버 API 호출 도우미 + 서버 시각 보정
// 화면의 카운트다운은 서버 시각 오프셋으로 보정하지만, 편지를 열 수 있는지는 항상 서버가 판단합니다.

export class ApiError extends Error {
  constructor(status, data) {
    super((data && data.message) || '요청을 처리하지 못했어요.');
    this.status = status;
    this.code = data && data.error;
    this.data = data || {};
  }
}

let offset = 0; // serverNow - clientNow (ms)
export const serverNow = () => Date.now() + offset;

function noteServerTime(res, sentAt) {
  const h = res.headers.get('X-Server-Time');
  if (!h) return;
  const rtt = Date.now() - sentAt;
  if (rtt > 4000) return; // 너무 느린 응답은 보정에 쓰지 않음
  offset = Number(h) + rtt / 2 - Date.now();
}

export async function api(method, path, body, { retries = 0 } = {}) {
  const opts = { method, headers: { 'X-Santa': '1' }, credentials: 'same-origin', cache: 'no-store' };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let attempt = 0;
  for (;;) {
    const sentAt = Date.now();
    let res;
    try {
      res = await fetch(path, opts);
    } catch (e) {
      if (attempt < retries) { attempt++; await sleep(600 * 2 ** attempt); continue; }
      throw new ApiError(0, { error: 'network', message: '인터넷 연결을 확인해 주세요.' });
    }
    noteServerTime(res, sentAt);
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (res.ok) return data;
    if (res.status >= 500 && attempt < retries) { attempt++; await sleep(600 * 2 ** attempt); continue; }
    throw new ApiError(res.status, data || { error: 'http_' + res.status, message: '요청을 처리하지 못했어요.' });
  }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function syncTime() {
  try { await api('GET', '/api/time'); } catch { /* 오프라인이면 기기 시각 사용 (표시용) */ }
}

/** 파일을 그대로(원시 본문) 올립니다. 배경음악 업로드용. */
export async function apiUpload(method, path, file) {
  const res = await fetch(path, {
    method, credentials: 'same-origin', cache: 'no-store', body: file,
    headers: { 'X-Santa': '1', 'Content-Type': file.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name || '') },
  });
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (res.ok) return data;
  throw new ApiError(res.status, data || { error: 'http_' + res.status, message: '파일을 올리지 못했어요.' });
}
