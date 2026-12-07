# 가족 비밀번호 입장·잠긴 버튼·편지 저장(PNG) 화면 시험
# 실행: python3 tests/family_pin_flow.py http://localhost:8787 <공개 전 seed.json> <공개 후 seed.json>
import json, asyncio
from playwright.async_api import async_playwright
import sys; BASE=sys.argv[1]; pre=json.load(open(sys.argv[2])); post=json.load(open(sys.argv[3]))
JS="""async ([m,p,b]) => { const r = await fetch(p,{method:m,headers:{'X-Santa':'1','Content-Type':'application/json'},body:b?JSON.stringify(b):undefined}); return {s:r.status,j:await r.json().catch(()=>null)}; }"""
R=[]
def ok(c,n): R.append(('PASS' if c else 'FAIL')+'  '+n)
async def famPins(b, seed):
    t=await (await b.new_context()).new_page(); await t.goto(BASE+'/teacher')
    await t.evaluate(JS,['POST','/api/teacher/login',seed['teacher']])
    me=(await t.evaluate(JS,['GET','/api/teacher/me',None]))['j']
    cid=[c for c in me['classes'] if c['code']==seed['class_code']][0]['id']
    d=(await t.evaluate(JS,['GET','/api/teacher/classes/'+cid,None]))['j']
    return t, cid, {s['number']:s['family_pin'] for s in d['students']}
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); errs=[]
        # 공개 전: 입장 폼
        t, cid, pins = await famPins(b, pre)
        for W,H,tag in [(1440,900,'pc'),(390,844,'m')]:
            pg=await (await b.new_context(viewport={'width':W,'height':H})).new_page(); pg.on('pageerror',lambda e: errs.append(str(e)))
            await pg.goto(BASE+'/parent'); await pg.wait_for_timeout(900)
            await pg.screenshot(path=f'/tmp/fam_entry_{tag}.png', full_page=True)
            await pg.fill('#fam-code', pre['class_code'].lower()); await pg.fill('#fam-num','1'); await pg.fill('#fam-pin', pins[1])
            await pg.get_by_role('button', name='선물함 열기').click(); await pg.wait_for_timeout(1500)
            ok(await pg.get_by_text('지금은 아직 편지를 열 수 없어요.').count()>0, f'{tag}: 가족 비밀번호 입장 → 선물함(대기)')
            btn=pg.get_by_role('button', name='아직 열 수 없는 편지예요!')
            fit=await btn.evaluate("b => { const s=b.querySelector('span'); return s.scrollWidth <= s.clientWidth+1 && b.scrollWidth <= b.clientWidth+1; }")
            ok(fit, f'{tag}: 잠긴 버튼 글자가 버튼 안에 들어감')
            await pg.screenshot(path=f'/tmp/fam_wait_{tag}.png')
        # 교사 화면 배달 탭
        tv=await (await b.new_context(viewport={'width':1440,'height':900})).new_page(); tv.on('pageerror',lambda e: errs.append(str(e)))
        await tv.goto(BASE+'/teacher'); await tv.evaluate(JS,['POST','/api/teacher/login',pre['teacher']]); await tv.goto(BASE+'/teacher'); await tv.wait_for_timeout(1200)
        await tv.screenshot(path='/tmp/fam_t0.png')
        # 공개 후: 편지 저장·인쇄
        t2, cid2, pins2 = await famPins(b, post)
        pg=await (await b.new_context(viewport={'width':1440,'height':900}, accept_downloads=True)).new_page(); pg.on('pageerror',lambda e: errs.append(str(e)))
        await pg.goto(BASE+'/parent'); await pg.wait_for_timeout(700)
        await pg.fill('#fam-code', post['class_code']); await pg.fill('#fam-num','1'); await pg.fill('#fam-pin', pins2[1])
        await pg.get_by_role('button', name='선물함 열기').click(); await pg.wait_for_timeout(1500)
        r=await pg.evaluate(JS,['GET','/api/parent/letter',None]); ok(r['s']==200, '공개 후 가족 비밀번호 입장으로 편지 열람')
        await pg.goto(BASE+'/parent/letter'); await pg.wait_for_timeout(1300)
        await pg.get_by_role('button', name='편지 저장·인쇄').click(); await pg.wait_for_timeout(600)
        # 편지를 읽은 뒤 다른 행동을 하려 하면 학부모 만족도 조사가 먼저 떠요
        if await pg.get_by_text('학부모님 만족도 조사').count():
            ok(True, '저장 전 학부모 만족도 조사')
            for g in range(3): await pg.get_by_role('dialog').locator('.sv-row').nth(g).locator('.sv-opt').first.click()
            await pg.get_by_role('dialog').get_by_role('button', name='보내기').click(); await pg.wait_for_timeout(900)
        ok(await pg.get_by_role('dialog').is_visible(), '편지 저장·인쇄 버튼 → 저장 창')
        await pg.screenshot(path='/tmp/fam_save.png')
        async with pg.expect_download(timeout=10000) as dl:
            await pg.get_by_role('button', name='이미지로 저장 (PNG)').click()
        d=await dl.value; await d.save_as('/tmp/letter.png'); ok(d.suggested_filename.endswith('.png'), f'PNG 내려받기 {d.suggested_filename}')
        ok(not errs, f'페이지 오류 없음 {errs[:2]}')
        await b.close()
    print('\n'.join(R))
asyncio.run(main())
