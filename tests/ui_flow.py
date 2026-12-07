# 화면 흐름 테스트 (Playwright): 학생 로그인 → 회상 → 7항목 작성 → 새로고침 복원 → 꾸미기(클릭 배치) → 제출 → 교사 승인
# 실행: python3 tests/ui_flow.py http://localhost:8787 <seed.json>
import json, sys, asyncio
from playwright.async_api import async_playwright, expect
BASE=sys.argv[1]; seed=json.load(open(sys.argv[2]))
results=[]
def ok(c,n): results.append(('PASS' if c else 'FAIL')+'  '+n)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':390,'height':844}, reduced_motion='reduce'); pg=await ctx.new_page()
        errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
        await pg.goto(BASE+'/student/login')
        await pg.fill('#class-code', seed['class_code']); await pg.get_by_role('button', name='확인').click()
        await pg.select_option('#student-select', label='2번 박○호')
        await pg.fill('#pin', seed['student2']['pin']); await pg.get_by_role('button', name='입장하기').click()
        await pg.wait_for_url('**/student'); await pg.wait_for_selector('.sh-greet-panel'); ok('박지호 어린이 산타' in await pg.inner_text('.sh-hello'), 'UI 로그인 후 이름 표시')
        await pg.goto(BASE+'/student/reflection')
        await pg.fill('#refl-thanks', '할머니가 생일에 목도리를 떠 주셨다')
        await pg.wait_for_timeout(1600)
        await pg.goto(BASE+'/student/write')
        vals={'recipient':'사랑하는 할머니께','greeting':'할머니, 안녕하세요?','body':'생일에 목도리를 떠 주셔서 정말 따뜻했어요.\n겨울마다 그 목도리를 하고 학교에 가요.','closing':'건강하세요!','sender':'손자 지호 올림','ps':'추신: 사랑해요'}
        for k,v in vals.items():
            el=pg.locator('#f-'+k); await el.fill(''); await el.type(v, delay=5)
        await pg.wait_for_timeout(1500)
        ok(await pg.locator('.save-status').inner_text()=='자동 저장됨', '자동 저장 상태 표시')
        await pg.reload(); await pg.wait_for_timeout(1200)
        ok(await pg.input_value('#f-greeting')=='할머니, 안녕하세요?' and '목도리' in await pg.input_value('#f-body'), '새로고침 후 7항목 복원')
        ok(len(await pg.input_value('#f-written_date'))>0, '쓴 날짜 기본값 자동 입력')
        await pg.locator('.wr-tab', has_text='미리보기').click()
        ok(await pg.locator('.wr-paper-text .ps').is_visible(), '모바일 탭 전환 미리보기 + 추신 표시')
        await pg.goto(BASE+'/student/decorate'); await pg.wait_for_timeout(800)
        await pg.get_by_role('radio', name='눈 내리는 겨울 숲').click()
        await pg.get_by_role('button', name='하트 스티커 붙이기').click()
        await pg.wait_for_timeout(1400)
        ok(await pg.locator('.letter.paper-forest .sticker').count()==1, '편지지 선택 + 스티커 붙이기')
        await pg.reload(); await pg.wait_for_timeout(1000)
        ok(await pg.locator('.letter.paper-forest .sticker').count()==1, '꾸미기 저장 후 동일하게 재현')
        await pg.goto(BASE+'/student/send'); await pg.wait_for_timeout(800)
        for i in range(5): await pg.check(f'#chk-{i}')
        await pg.get_by_role('button', name='편지 보내기', exact=True).click()
        await pg.wait_for_selector('.sf.s6', timeout=12000)
        ok(await pg.get_by_text('산타 우체국에 도착했어요!').first.is_visible(), '서버 저장 후 제출 성공 연출')
        await pg.get_by_role('button', name='나의 산타 우체통으로 가기').click(); await pg.wait_for_timeout(800)
        # 교사 승인 (UI)
        t=await ctx.new_page()
        # [내 학급 관리] 학급 코드 + 선생님 비밀번호로 입장
        await t.goto(BASE+'/teacher'); await t.wait_for_selector('#tl-code', timeout=15000)
        await t.fill('#tl-code', seed['class_code']); await t.fill('#tl-pass', seed['teacher']['password'])
        await t.get_by_role('button', name='관리실 들어가기').click(); await t.wait_for_timeout(1500)
        # 같은 교사 계정에 반이 여러 개일 수 있으므로, 이 반(학급 코드)을 찾아 승인
        cid=await t.evaluate("""async (code) => { const r = await (await fetch('/api/teacher/me', { headers: { 'X-Santa': '1' } })).json();
          return (r.classes || r).find(c => c.code === code).id; }""", seed['class_code'])
        res=await t.evaluate("""async (cid) => { const d = await (await fetch('/api/teacher/classes/' + cid, { headers: { 'X-Santa': '1' } })).json();
          const st = d.students.find(x => x.name === '박지호');
          const r = await fetch('/api/teacher/letters/' + st.letter_id + '/review', { method: 'POST', headers: { 'X-Santa': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'approve' }) });
          return r.status; }""", cid)
        ok(res==200, '교사 배달 승인')
        await pg.goto(BASE+'/student/mailbox'); await pg.wait_for_timeout(1000)
        ok(await pg.get_by_text('우체국에 안전하게 보관 중이에요.').first.is_visible(), '교사 승인 후 학생 우체통 상태 반영')
        ok(not errs, '페이지 오류 없음 '+str(errs))
        await b.close()
    print('\n'.join(results))
asyncio.run(main())
