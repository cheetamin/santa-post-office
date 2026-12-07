# 만족도 조사(학생·학부모·교사) · 수정 요청 · 전체 관리자 화면 흐름 시험
# 실행: python3 tests/survey_admin_flow.py http://localhost:8787 <공개 전 seed.json> <공개 후 seed.json> [관리자 비밀번호]
import json, sys, asyncio, re
from playwright.async_api import async_playwright
BASE = sys.argv[1]; pre = json.load(open(sys.argv[2])); post = json.load(open(sys.argv[3])); ADMIN = sys.argv[4] if len(sys.argv) > 4 else 'local-admin-password'
JS = """async ([m,p,b]) => { const r = await fetch(p,{method:m,headers:{'X-Santa':'1','Content-Type':'application/json'},body:b?JSON.stringify(b):undefined}); return {s:r.status,j:await r.json().catch(()=>null)}; }"""
FULL = {'recipient': '사랑하는 엄마께', 'greeting': '엄마, 안녕하세요?', 'body': '감기에 걸렸을 때 밤새 이마를 짚어 주셔서 고마웠어요.', 'closing': '늘 건강하세요.', 'written_date': '2026년 12월 7일', 'sender': '지호 올림', 'ps': ''}
R = []
def ok(c, n): R.append(('PASS' if c else 'FAIL') + '  ' + n)

async def answer_survey(pg):
    dlg = pg.get_by_role('dialog')
    for g in range(3):
        await dlg.locator('.sv-row').nth(g).locator('.sv-opt').first.click()
    await dlg.locator('#sv-comment').fill('정말 좋았어요!')
    await dlg.get_by_role('button', name='보내기').click()

async def teacher_page(b, seed, W=1440, H=900):
    t = await (await b.new_context(viewport={'width': W, 'height': H})).new_page()
    await t.goto(BASE + '/teacher'); await t.evaluate(JS, ['POST', '/api/teacher/login', seed['teacher']])
    me = (await t.evaluate(JS, ['GET', '/api/teacher/me', None]))['j']
    cid = [c for c in me['classes'] if c['code'] == seed['class_code']][0]['id']
    return t, cid

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); errs = []
        # ---- 학생: 편지 쓰기 → [다음(편지 꾸미기)] → 설문 → 꾸미기
        pg = await (await b.new_context(viewport={'width': 1440, 'height': 900})).new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(BASE + '/student/login')
        await pg.fill('#class-code', pre['class_code']); await pg.get_by_role('button', name='확인').click(); await pg.wait_for_timeout(400)
        await pg.select_option('#student-select', index=2); await pg.fill('#pin', pre['student2']['pin'])
        await pg.get_by_role('button', name='입장하기').click(); await pg.wait_for_timeout(1000)
        me = (await pg.evaluate(JS, ['GET', '/api/student/me', None]))['j']
        await pg.evaluate(JS, ['PUT', '/api/student/letter', {'version': me['letter']['version'], 'patch': FULL}])
        await pg.goto(BASE + '/student/write'); await pg.wait_for_timeout(900)
        await pg.get_by_role('button', name=re.compile('다음\\(편지 꾸미기\\)')).click(); await pg.wait_for_timeout(600)
        ok(await pg.get_by_role('dialog').get_by_text('어린이 산타 만족도 조사').is_visible(), '학생: 편지 쓰기 후 꾸미기 전에 만족도 조사')
        await pg.get_by_role('dialog').get_by_role('button', name='보내기').click(); await pg.wait_for_timeout(300)
        ok(await pg.get_by_text('모든 문항에 답해 주세요.').is_visible(), '학생: 문항을 다 고르지 않으면 안내')
        await answer_survey(pg); await pg.wait_for_timeout(1200)
        ok('/student/decorate' in pg.url, '학생: 설문 후 편지 꾸미기로 이동')
        me = (await pg.evaluate(JS, ['GET', '/api/student/me', None]))['j']
        ok(me['survey'] and len(me['survey']['answers']) == 3, '학생: 설문 결과 서버 저장')
        await pg.goto(BASE + '/student/write'); await pg.wait_for_timeout(800)
        await pg.get_by_role('button', name=re.compile('다음\\(편지 꾸미기\\)')).click(); await pg.wait_for_timeout(900)
        ok('/student/decorate' in pg.url and await pg.get_by_role('dialog').count() == 0, '학생: 이미 응답하면 다시 묻지 않음')
        # 승인 없이 제출
        await pg.goto(BASE + '/student/send'); await pg.wait_for_timeout(800)
        for i in range(5): await pg.locator('.sd-row').nth(i).click()
        await pg.get_by_role('button', name='편지 보내기', exact=True).click()
        await pg.wait_for_selector('.sf.s6', timeout=12000); ok(True, '학생: 승인 없이 편지 제출 완료')

        # ---- 교사: 3통 이상 제출되면 설문 / 수정 요청 / 직접 고치기
        t, cid = await teacher_page(b, pre)
        d = (await t.evaluate(JS, ['GET', f'/api/teacher/classes/{cid}', None]))['j']
        for n in (3, 4):  # 학생 2명 더 제출 → 총 4통
            sid = [s for s in d['students'] if s['number'] == n][0]['id']
            pin = (await t.evaluate(JS, ['POST', f'/api/teacher/classes/{cid}/pins', {'student_id': sid}]))['j']['pins'][0]['pin']
            sp = await (await b.new_context()).new_page(); await sp.goto(BASE + '/student/login')
            await sp.evaluate(JS, ['POST', '/api/student/login', {'code': pre['class_code'], 'student_id': sid, 'pin': pin}])
            m2 = (await sp.evaluate(JS, ['GET', '/api/student/me', None]))['j']
            v = (await sp.evaluate(JS, ['PUT', '/api/student/letter', {'version': m2['letter']['version'], 'patch': FULL}]))['j']['version']
            await sp.evaluate(JS, ['POST', '/api/student/letter/submit', {'version': v}])
        tv = await (await b.new_context(viewport={'width': 1440, 'height': 900})).new_page(); tv.on('pageerror', lambda e: errs.append(str(e)))
        await tv.goto(BASE + '/teacher'); await tv.evaluate(JS, ['POST', '/api/teacher/login', pre['teacher']])
        await tv.goto(BASE + '/teacher'); await tv.wait_for_timeout(600)
        sel = tv.locator('#class-sel')
        if await sel.count(): await sel.select_option(cid); await tv.wait_for_timeout(1500)
        tm = (await tv.evaluate(JS, ['GET', '/api/teacher/me', None]))['j']
        if not tm['feedback_done']:
            ok(await tv.get_by_role('dialog').get_by_text('선생님 만족도 조사').is_visible(), '교사: 학생 편지 3통 이상 제출되면 만족도 조사')
            await answer_survey(tv); await tv.wait_for_timeout(800)
        tm = (await tv.evaluate(JS, ['GET', '/api/teacher/me', None]))['j']
        ok(tm['feedback_done'], '교사: 설문 결과 저장')
        await tv.get_by_role('button', name='편지 검토').first.click(); await tv.wait_for_timeout(900)
        await tv.locator('.review-list button', has_text='박지호').click(); await tv.wait_for_timeout(900)
        await tv.fill('#fb', '셋째 줄 맞춤법을 확인해 보세요.')
        await tv.get_by_role('button', name='학생에게 수정 요청').click(); await tv.wait_for_timeout(300)
        await tv.get_by_role('dialog').get_by_role('button', name='수정 요청 보내기').click(); await tv.wait_for_timeout(1200)
        me = (await pg.evaluate(JS, ['GET', '/api/student/me', None]))['j']
        ok(me['letter']['status'] == 'revision' and '맞춤법' in me['letter']['teacher_feedback'], '교사 화면에서 학생에게 수정 요청')
        await pg.goto(BASE + '/student/write'); await pg.wait_for_timeout(900)
        ok(await pg.get_by_text('셋째 줄 맞춤법을 확인해 보세요.').first.is_visible(), '학생 화면에 선생님 수정 요청 표시')
        el = pg.locator('#f-closing'); await el.fill(''); await el.type('늘 건강하세요!', delay=5); await pg.wait_for_timeout(1500)
        await pg.goto(BASE + '/student/send'); await pg.wait_for_timeout(800)
        for i in range(5): await pg.locator('.sd-row').nth(i).click()
        await pg.get_by_role('button', name='편지 보내기', exact=True).click()
        await pg.wait_for_selector('.sf.s6', timeout=12000)
        me = (await pg.evaluate(JS, ['GET', '/api/student/me', None]))['j']
        ok(me['letter']['status'] == 'submitted' and me['letter']['closing'] == '늘 건강하세요!', '학생이 고쳐서 다시 제출')

        # ---- 학부모: 편지를 읽은 뒤 [답장 쓰기]를 누르면 만족도 조사
        t2, cid2 = await teacher_page(b, post)
        d2 = (await t2.evaluate(JS, ['GET', f'/api/teacher/classes/{cid2}', None]))['j']
        fam = [s for s in d2['students'] if s['number'] == 1][0]['family_pin']
        pp = await (await b.new_context(viewport={'width': 1440, 'height': 900})).new_page(); pp.on('pageerror', lambda e: errs.append(str(e)))
        await pp.goto(BASE + '/parent'); await pp.wait_for_timeout(600)
        await pp.fill('#fam-code', post['class_code']); await pp.fill('#fam-num', '1'); await pp.fill('#fam-pin', fam)
        await pp.get_by_role('button', name='선물함 열기').click(); await pp.wait_for_timeout(1200)
        await pp.goto(BASE + '/parent/letter'); await pp.wait_for_timeout(1200)
        await pp.get_by_role('button', name='답장 쓰기').click(); await pp.wait_for_timeout(700)
        ok(await pp.get_by_role('dialog').get_by_text('학부모님 만족도 조사').is_visible(), '학부모: 편지 확인 후 답장하려 하면 만족도 조사')
        await answer_survey(pp); await pp.wait_for_timeout(1300)
        ok('/parent/reply' in pp.url, '학부모: 설문 후 답장 쓰기로 이동')
        st = (await pp.evaluate(JS, ['GET', '/api/parent/status', None]))['j']
        ok(st['feedback_done'], '학부모: 설문 결과 저장')

        # ---- 전체 관리자
        ad = await (await b.new_context(viewport={'width': 1440, 'height': 900})).new_page(); ad.on('pageerror', lambda e: errs.append(str(e)))
        await ad.goto(BASE + '/admin'); await ad.wait_for_timeout(800)
        ok(await ad.get_by_label('관리자 비밀번호').is_visible(), '관리자: 로그인 화면')
        await ad.fill('#a-pw', 'wrong'); await ad.get_by_role('button', name='관리자 화면 열기').click(); await ad.wait_for_timeout(600)
        ok(await ad.get_by_text('관리자 비밀번호가 맞지 않아요.').is_visible(), '관리자: 틀린 비밀번호 거부')
        await ad.fill('#a-pw', ADMIN); await ad.get_by_role('button', name='관리자 화면 열기').click(); await ad.wait_for_timeout(1200)
        ok(await ad.get_by_text('전체 현황', exact=True).first.is_visible(), '관리자: 전체 현황')
        await ad.screenshot(path='/tmp/adm_summary.png', full_page=True)
        await ad.get_by_role('button', name='학교·학급 정보').click(); await ad.wait_for_timeout(700)
        ok(await ad.get_by_text(pre['class_code']).first.is_visible(), '관리자: 학교·학급 정보에 학급 표시')
        await ad.screenshot(path='/tmp/adm_classes.png', full_page=True)
        for role, label in [('student', '학생 만족도'), ('parent', '학부모 만족도'), ('teacher', '교사 만족도')]:
            await ad.get_by_role('button', name=label, exact=True).click(); await ad.wait_for_timeout(600)
            ok(await ad.get_by_text('정말 좋았어요!').first.is_visible(), f'관리자: {label} 결과와 의견')
        await ad.screenshot(path='/tmp/adm_teacher.png', full_page=True)
        ok(not errs, f'페이지 오류 없음 {errs[:2]}')
        await b.close()
    print('\n'.join(R)); print(f"{sum(x.startswith('PASS') for x in R)}/{len(R)} 통과")
asyncio.run(main())
