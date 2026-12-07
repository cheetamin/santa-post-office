# 선생님 관리실 입구: [내 학급 관리] / [새 학급 만들기] (학교 검색 → 학급 이름 → 학급 코드 → 비밀번호)
# 실행: python3 tests/teacher_entry_flow.py http://localhost:8787
# 학교 검색(나이스)은 외부 서버라 시험에서는 응답을 흉내 냅니다.
import json, sys, asyncio, random, string
from playwright.async_api import async_playwright
BASE = sys.argv[1]
CODE = 'T' + ''.join(random.choice(string.ascii_uppercase + string.digits) for _ in range(5))
FAKE = {'schools': [{'name': '행복초등학교', 'code': '9990001', 'region': 'S10', 'region_name': '경남', 'kind': '초등학교', 'address': '경상남도 예시시 행복로'},
                    {'name': '행복중앙초등학교', 'code': '9990002', 'region': 'S10', 'region_name': '경남', 'kind': '초등학교', 'address': '경상남도 예시시 중앙로'}]}
R = []
def ok(c, n): R.append(('PASS' if c else 'FAIL') + '  ' + n)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); errs = []
        for W, H, tag in [(1440, 900, 'pc'), (390, 844, 'm')]:
            pg = await (await b.new_context(viewport={'width': W, 'height': H})).new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.route('**/api/schools?*', lambda route: route.fulfill(status=200, content_type='application/json', body=json.dumps(FAKE)))
            await pg.goto(BASE + '/teacher'); await pg.wait_for_selector('.tl-tabs', timeout=15000)
            ok(await pg.get_by_role('tab', name='내 학급 관리').get_attribute('aria-selected') == 'true' and await pg.get_by_role('tab', name='새 학급 만들기').is_visible(), f'{tag}: 두 탭 (내 학급 관리 / 새 학급 만들기)')
            ok(await pg.get_by_label('아이디').count() == 0 or not await pg.get_by_label('아이디').is_visible(), f'{tag}: 아이디·가입 코드 입력 없음')
            await pg.get_by_role('tab', name='새 학급 만들기').click(); await pg.wait_for_timeout(300)
            await pg.screenshot(path=f'/tmp/te_create_{tag}.png', full_page=True)
            if tag == 'm': continue
            await pg.select_option('#nc-region', 'S10'); await pg.fill('#nc-q', '행복'); await pg.get_by_role('button', name='검색', exact=True).click(); await pg.wait_for_timeout(500)
            ok(await pg.locator('.sp-item').count() == 2, 'pc: 학교 검색 결과 목록')
            await pg.locator('.sp-item').first.click(); await pg.wait_for_timeout(200)
            ok('행복초등학교' in await pg.inner_text('.sp-chosen'), 'pc: 학교 선택 표시')
            await pg.fill('#nc-name', '4학년 1반 햇살반'); await pg.fill('#nc-code', CODE.lower())
            ok(await pg.input_value('#nc-code') == CODE, 'pc: 학급 코드 대문자 자동 변환')
            await pg.fill('#nc-pass', '1234'); await pg.fill('#nc-pass2', '1243')
            await pg.get_by_role('button', name='학급 만들기').click(); await pg.wait_for_timeout(400)
            ok(await pg.get_by_text('비밀번호가 서로 달라요').is_visible(), 'pc: 비밀번호 확인 불일치 안내')
            await pg.fill('#nc-pass2', '1234'); await pg.get_by_role('button', name='학급 만들기').click(); await pg.wait_for_timeout(1500)
            ok(await pg.locator('.tl-bigcode').inner_text() == CODE, 'pc: 학급 만들기 완료 → 학급 코드 안내')
            await pg.screenshot(path='/tmp/te_done.png')
            await pg.get_by_role('button', name='관리실로 가기').click(); await pg.wait_for_timeout(1500)
            ok(await pg.get_by_text('학생 명단').first.is_visible() and '4학년 1반 햇살반' in await pg.inner_text('#class-sel'), 'pc: 관리실 입장 (새 학급, 학생 관리)')
            me = await pg.evaluate("async () => (await (await fetch('/api/teacher/me')).json())")
            ok(me['teacher']['school'] == '행복초등학교' and me['teacher']['region_name'] == '경남', 'pc: 학교·지역 저장')
            await pg.get_by_role('button', name='로그아웃').click(); await pg.wait_for_timeout(900)
            await pg.goto(BASE + '/teacher'); await pg.wait_for_selector('.tl-tabs', timeout=15000)
            await pg.fill('#tl-code', CODE); await pg.fill('#tl-pass', '0000'); await pg.get_by_role('button', name='관리실 들어가기').click(); await pg.wait_for_timeout(700)
            ok(await pg.get_by_text('학급 코드 또는 선생님 비밀번호가 맞지 않아요.').is_visible(), 'pc: 틀린 비밀번호 거부')
            await pg.fill('#tl-pass', '1234'); await pg.get_by_role('button', name='관리실 들어가기').click(); await pg.wait_for_timeout(1500)
            ok('4학년 1반 햇살반' in await pg.inner_text('#class-sel'), 'pc: [내 학급 관리] 학급 코드 + 비밀번호로 입장')
        # 학교 검색이 안 될 때 직접 입력
        pg = await (await b.new_context(viewport={'width': 1440, 'height': 900})).new_page()
        await pg.route('**/api/schools?*', lambda route: route.fulfill(status=503, content_type='application/json', body=json.dumps({'error': 'school_search_unavailable', 'message': '지금은 학교 검색을 쓸 수 없어요. 학교 이름을 직접 입력해 주세요.'})))
        await pg.goto(BASE + '/teacher'); await pg.wait_for_selector('.tl-tabs', timeout=15000)
        await pg.get_by_role('tab', name='새 학급 만들기').click()
        await pg.fill('#nc-q', '행복'); await pg.get_by_role('button', name='검색', exact=True).click(); await pg.wait_for_timeout(500)
        ok(await pg.locator('#nc-manual').is_visible(), '학교 검색이 안 되면 직접 입력 칸')
        await pg.fill('#nc-manual', '예시초등학교'); await pg.fill('#nc-name', '직접 입력 반'); await pg.fill('#nc-pass', 'abcd'); await pg.fill('#nc-pass2', 'abcd')
        await pg.get_by_role('button', name='학급 만들기').click(); await pg.wait_for_timeout(1500)
        ok(await pg.locator('.tl-bigcode').count() == 1, '직접 입력한 학교로 학급 만들기')
        ok(not errs, f'페이지 오류 없음 {errs[:2]}')
        await b.close()
    print('\n'.join(R)); print(f"{sum(x.startswith('PASS') for x in R)}/{len(R)} 통과")
asyncio.run(main())
