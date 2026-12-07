# 편지 보내기·나의 산타 우체통 흐름 시험
# 실행: python3 tests/send_mailbox_flow.py http://localhost:8787 <공개 전 seed.json> <공개 후 seed.json>
#  - 공개 전 반: 학생2(빈 편지)로 7칸 작성 → 점검표 5개 → 실패 시 내용 보존 → 성공 애니메이션·완료 문구 → 우체통 단계
#  - 공개 후 반: 학생1(승인된 편지)로 부모님 열람 전/후, 답장 도착·읽기 반영
import json, sys, asyncio, re
from playwright.async_api import async_playwright
BASE = sys.argv[1]; pre = json.load(open(sys.argv[2])); post = json.load(open(sys.argv[3]))
DONE = '어린이 산타의 소중한 편지가 산타 우체국에 도착했어요! 12월 25일 00시 00분에 부모님께 마음이 전달돼요. 우리 함께 크리스마스를 기다려요!'
R = []
def ok(c, n): R.append(('PASS' if c else 'FAIL') + '  ' + n)

async def login(pg, seed, idx, key):
    await pg.goto(BASE + '/student/login')
    await pg.fill('#class-code', seed['class_code']); await pg.get_by_role('button', name='확인').click(); await pg.wait_for_timeout(400)
    await pg.select_option('#student-select', index=idx); await pg.fill('#pin', seed[key]['pin'])
    await pg.get_by_role('button', name='입장하기').click(); await pg.wait_for_timeout(1000)

JS_API = """async ([m, p, b]) => { const r = await fetch(p, { method: m, headers: { 'X-Santa': '1', 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; }"""

async def steps(pg):
    return await pg.eval_on_selector_all('.mb-step', "els => els.map(e => e.className.replace('mb-step ', ''))")

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 1440, 'height': 900}); pg = await ctx.new_page()
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await login(pg, pre, 2, 'student2')
        me = (await pg.evaluate(JS_API, ['GET', '/api/student/me', None]))['j']
        patch = {'recipient': '사랑하는 엄마께', 'greeting': '엄마, 안녕하세요?', 'body': '감기에 걸렸을 때 밤새 이마를 짚어 주셔서 고마웠어요.',
                 'closing': '늘 건강하세요.', 'written_date': '2026년 12월 7일', 'sender': '지호 올림', 'ps': ''}
        r = await pg.evaluate(JS_API, ['PUT', '/api/student/letter', {'version': me['letter']['version'], 'patch': patch}])
        ok(r['s'] == 200, '편지 7칸 저장')

        await pg.goto(BASE + '/student/send'); await pg.wait_for_timeout(900)
        cbs = pg.locator('.sd-cb')
        ok(await cbs.count() == 5, '자기 점검표 5개')
        ok(all([not await cbs.nth(i).is_checked() for i in range(5)]), '처음에는 모두 선택 안 됨')
        send = pg.get_by_role('button', name=re.compile('편지 보내기$'))
        ok(await send.is_disabled(), '점검 전 보내기 버튼 비활성')
        for i in range(4): await pg.locator('.sd-row').nth(i).click()
        ok(await send.is_disabled(), '4개만 확인하면 여전히 비활성')
        await pg.locator('.sd-row').nth(4).click()
        ok(await send.is_enabled(), '5개 모두 확인하면 활성')
        ok(await pg.locator('.nav-item.on, .pn-item.on').get_attribute('aria-label') == '편지 보내기', '현재 메뉴(편지 보내기) 강조')
        ok(await pg.locator('.sd-env .envelope').count() == 1, '고른 봉투 표시')

        # 서버 저장 실패 → 완료 문구 없음, 내용 그대로
        await pg.route('**/api/student/letter/submit', lambda route: route.fulfill(status=503, content_type='application/json', body='{"error":"x","message":"잠시 연결이 불안정해요."}'))
        await send.click(); await pg.wait_for_timeout(7500)
        ok(await pg.get_by_text('편지를 아직 보내지 못했어요').is_visible(), '저장 실패 안내 표시')
        ok(await pg.get_by_text(DONE).count() == 0, '실패 시 완료 문구를 보여 주지 않음')
        me2 = (await pg.evaluate(JS_API, ['GET', '/api/student/me', None]))['j']
        ok(me2['letter']['status'] == 'draft' and me2['letter']['body'] == patch['body'], '실패해도 편지 내용 그대로(초안 유지)')
        await pg.get_by_role('button', name='닫기').click(); await pg.wait_for_timeout(300)
        await pg.unroute('**/api/student/letter/submit')
        ok(await send.is_enabled(), '닫으면 점검 상태 유지·다시 보낼 수 있음')

        # 성공 + 중복 클릭 방지
        n_submit = []
        pg.on('request', lambda rq: n_submit.append(1) if rq.url.endswith('/api/student/letter/submit') else None)
        await send.click(); await send.click(force=True, no_wait_after=True, timeout=500) if await send.is_visible() else None
        await pg.wait_for_selector('.sf.s1', timeout=3000); ok(True, '① 편지지 등장')
        await pg.wait_for_selector('.sf.s2', timeout=4000); ok(await pg.locator('.sf-letter .letter').count() == 1, '② 편지지가 접혀 봉투로')
        await pg.wait_for_selector('.sf.s3', timeout=4000); ok(True, '③ 봉투 닫힘·밀랍 도장')
        await pg.wait_for_selector('.sf.s4', timeout=6000); ok(True, '④ 우체통으로 (저장 확인 뒤)')
        await pg.wait_for_selector('.sf.s5', timeout=4000); ok(await pg.locator('.sf-sp').count() >= 10, '⑤ 별·눈송이 반짝임')
        await pg.wait_for_selector('.sf.s6', timeout=4000)
        ok(await pg.get_by_text(DONE).is_visible(), '⑥ 제출 완료 문구(정확한 문장)')
        ok(len(n_submit) == 1, f'중복 제출 없음 (요청 {len(n_submit)}회)')
        await pg.get_by_role('button', name='나의 산타 우체통으로 가기').click(); await pg.wait_for_timeout(1200)
        ok('/student/mailbox' in pg.url, '완료 후 나의 산타 우체통으로 이동')
        st = await steps(pg)
        ok(st[:3] == ['done', 'done', 'now'] and st[3] == 'todo' and st[4] == 'todo', f'배달 단계(작성·제출 완료, 보관 진행) {st}')
        t1 = await pg.inner_text('.mb-cd-row'); await pg.wait_for_timeout(1300); t2 = await pg.inner_text('.mb-cd-row')
        ok(t1 != t2 and 'D-' in t1, '카운트다운 매초 갱신')
        cd = await pg.evaluate("[...document.querySelectorAll('.mb-tile')].map(t=>+t.textContent)")
        ok(len(cd) == 4 and cd[1] < 24 and cd[2] < 60 and cd[3] < 60, f'카운트다운 숫자(일·시·분·초) {cd}')
        await pg.reload(); await pg.wait_for_timeout(1200)
        ok(await steps(pg) == st, '새로고침 후 배달 현황 유지')

        # 공개 후 반: 부모님 열람·답장
        ctx2 = await b.new_context(viewport={'width': 1440, 'height': 900}); sp = await ctx2.new_page()
        sp.on('pageerror', lambda e: errs.append(str(e)))
        await login(sp, post, 1, 'student1')
        await sp.goto(BASE + '/student/mailbox'); await sp.wait_for_timeout(1200)
        ok(await sp.get_by_text('메리 크리스마스! 어린이 산타의 소중한 마음이 도착하는 날이에요!').first.is_visible(), '크리스마스 메시지(카운트다운 대신)')
        st = await steps(sp)
        ok(st[3] == 'now', f'크리스마스가 되어도 부모님 열람은 자동 완료되지 않음 {st}')
        ok(await sp.locator('.mb-celebrate img').count() > 0, '크리스마스 축하 효과')
        # 부모님이 실제로 편지를 열고 답장
        pp = await (await b.new_context()).new_page()
        tok = post['parent_link_student1'].split('#')[1]
        await pp.goto(BASE + '/parent'); await pp.wait_for_timeout(500)
        r1 = await pp.evaluate(JS_API, ['POST', '/api/parent/session', {'token': tok}])
        r2 = await pp.evaluate(JS_API, ['GET', '/api/parent/letter', None])
        r3 = await pp.evaluate(JS_API, ['POST', '/api/parent/reply', {'recipient': '사랑하는 하윤이에게', 'body': '네 편지 덕분에 행복한 크리스마스야. 고마워!', 'sender': '엄마가'}])
        ok(r1['s'] == 200 and r2['s'] == 200 and r3['s'] == 200, f'부모님 편지 열기·답장 ({r1["s"]},{r2["s"]},{r3["s"]})')
        await sp.reload(); await sp.wait_for_timeout(1300)
        st = await steps(sp)
        ok(st == ['done'] * 5, f'열람 완료·답장 도착 반영 {st}')
        ok(await sp.locator('.mb-box.has-reply .mb-newmail').count() == 1, '새 답장: 우체통 반짝임·작은 편지')
        await sp.get_by_role('button', name='부모님 답장 읽기', exact=True).click(); await sp.wait_for_timeout(600)
        ok(await sp.get_by_role('dialog').get_by_text('네 편지 덕분에 행복한 크리스마스야').is_visible(), '부모님 답장 읽기(크리스마스 편지지)')
        await sp.get_by_role('dialog').get_by_role('button', name='닫기').click(); await sp.wait_for_timeout(1300)
        ok(await sp.locator('.mb-box.has-reply').count() == 0, '읽은 뒤에는 새 편지 표시가 사라짐')
        # 다른 학생은 답장을 볼 수 없음
        op = await (await b.new_context()).new_page()
        await login(op, post, 2, 'student2')
        r4 = await op.evaluate(JS_API, ['GET', '/api/student/reply', None])
        ok(r4['s'] == 200 and r4['j']['reply'] is None, '다른 학생에게는 답장이 보이지 않음')
        ok(not errs, f'페이지 오류 없음 {errs[:2]}')
        await b.close()
    print('\n'.join(R)); print(f"{sum(x.startswith('PASS') for x in R)}/{len(R)} 통과")
asyncio.run(main())
