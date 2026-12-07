# 넓은 화면 흐름 테스트: 첫 화면(하나로 이어진 배경) → 학생 입장 → 보호자 편지 열기 → 답장
import json, sys, asyncio
from playwright.async_api import async_playwright
BASE=sys.argv[1]; s1=json.load(open(sys.argv[2])); s2=json.load(open(sys.argv[3]))
R=[]
def ok(c,n): R.append(('PASS' if c else 'FAIL')+'  '+n)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); errs=[]
        for (w,h) in [(1917,860),(1440,900),(390,844)]:
            ctx=await b.new_context(viewport={'width':w,'height':h}, reduced_motion='reduce'); pg=await ctx.new_page()
            pg.on('pageerror',lambda e: errs.append(str(e)))
            await pg.goto(BASE+'/'); await pg.wait_for_timeout(800)
            bb=await pg.locator('main.v2').bounding_box()
            ok(bb['width']>=w-1 and bb['height']>=h-1, f'{w}x{h}: 배경 한 장이 화면을 꽉 채움')
            sw=await pg.evaluate('document.documentElement.scrollWidth')
            ok(sw<=w, f'{w}x{h}: 가로 넘침 없음')
            await ctx.close()
        ctx=await b.new_context(viewport={'width':1917,'height':860}, reduced_motion='reduce'); pg=await ctx.new_page()
        pg.on('pageerror',lambda e: errs.append(str(e)))
        await pg.goto(BASE+'/'); await pg.wait_for_timeout(600)
        await pg.get_by_role('button', name='어린이 산타 — 학생 입장').click(); await pg.wait_for_timeout(600)
        await pg.fill('#class-code', s1['class_code']); await pg.get_by_role('button', name='확인').click(); await pg.wait_for_timeout(500)
        await pg.select_option('#student-select', index=1); await pg.fill('#pin', s1['student1']['pin'])
        await pg.get_by_role('button', name='입장하기').click(); await pg.wait_for_timeout(1500)
        ok('/student' in pg.url and await pg.locator('.sh-greet-panel').count()==1, '카드 그림 버튼 → 학생 로그인')
        await pg.goto(BASE+'/parent#'+s2['parent_link_student1'].split('#')[1]); await pg.wait_for_timeout(1200)
        await pg.get_by_role('button', name='편지 열어 보기').click(); await pg.wait_for_timeout(1800)
        ok('/parent/letter' in pg.url and '감기' in await pg.inner_text('article.letter'), '선물함 → 편지 열기')
        await pg.get_by_role('button', name='답장 쓰기').click(); await pg.wait_for_timeout(700)
        # 편지를 읽은 뒤 답장하려 하면 학부모 만족도 조사가 먼저 떠요
        if await pg.get_by_role('dialog').count():
            ok(await pg.get_by_role('dialog').get_by_text('학부모님 만족도 조사').is_visible(), '답장 전 학부모 만족도 조사')
            for g in range(3): await pg.get_by_role('dialog').locator('.sv-row').nth(g).locator('.sv-opt').first.click()
            await pg.get_by_role('dialog').get_by_role('button', name='보내기').click()
        await pg.wait_for_timeout(1000)
        await pg.fill('#r-body', '하윤아 고마워!')
        await pg.get_by_role('button', name='답장 보내기').click(); await pg.wait_for_timeout(400)
        await pg.get_by_role('dialog').get_by_role('button', name='보내기').click(); await pg.wait_for_timeout(1200)
        ok(await pg.get_by_text('답장을 보냈어요!').count()>0, '답장 보내기')
        ok(not errs, '페이지 오류 없음 '+str(errs))
        await b.close()
    print('\n'.join(R))
asyncio.run(main())
