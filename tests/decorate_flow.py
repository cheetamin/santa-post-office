# 편지 꾸미기 흐름 테스트: 편지지·봉투·우표 선택, 스티커 붙이기·끌기·크기·삭제, 초기화(글 유지), 새로고침 유지
import json, sys, asyncio
from playwright.async_api import async_playwright
BASE=sys.argv[1]; s1=json.load(open(sys.argv[2]))
R=[]
def ok(c,n): R.append(('PASS' if c else 'FAIL')+'  '+n)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':1440,'height':900}, reduced_motion='reduce'); pg=await ctx.new_page()
        errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
        await pg.goto(BASE+'/student/login')
        await pg.fill('#class-code', s1['class_code']); await pg.get_by_role('button', name='확인').click(); await pg.wait_for_timeout(400)
        await pg.select_option('#student-select', index=2); await pg.fill('#pin', s1['student2']['pin'])
        await pg.get_by_role('button', name='입장하기').click(); await pg.wait_for_timeout(1200)
        await pg.goto(BASE+'/student/decorate'); await pg.wait_for_timeout(1000)
        body_before = await pg.inner_text('.dc-letter .l-body') if await pg.locator('.dc-letter .l-body').count() else ''
        await pg.get_by_role('radio', name='겨울밤 마을').click()
        await pg.get_by_role('radio', name='항공 우편 봉투').click()
        await pg.get_by_role('radio', name='루돌프 우표').click()
        ok(await pg.locator('.dc-letter .letter.paper-village').count()==1, '편지지 선택 → 미리보기 즉시 반영')
        ok(await pg.get_by_role('radio', name='항공 우편 봉투').get_attribute('aria-checked')=='true', '봉투 선택 표시(금빛 테두리·체크)')
        await pg.get_by_role('button', name='진저브레드 쿠키 스티커 붙이기').click()
        await pg.get_by_role('button', name='별 스티커 붙이기').click()
        ok(await pg.locator('.dc-letter .sticker').count()==2, '스티커 2개 붙이기')
        st=pg.locator('.dc-letter .sticker').nth(0); bb=await st.bounding_box(); lay=await pg.locator('.dc-letter .sticker-layer').bounding_box()
        await pg.mouse.move(bb['x']+bb['width']/2, bb['y']+bb['height']/2); await pg.mouse.down()
        tx=lay['x']+lay['width']*0.9; ty=lay['y']+lay['height']*0.5
        await pg.mouse.move(tx, ty, steps=8); await pg.mouse.up(); await pg.wait_for_timeout(300)
        bb2=await pg.locator('.dc-letter .sticker').nth(0).bounding_box()
        ok(abs((bb2['x']+bb2['width']/2)-tx)<6 and abs((bb2['y']+bb2['height']/2)-ty)<6, '마우스로 스티커 끌어 옮기기')
        w1=bb2['width']; await pg.get_by_role('button', name='스티커 크게').click(); await pg.get_by_role('button', name='스티커 크게').click()
        w2=(await pg.locator('.dc-letter .sticker').nth(0).bounding_box())['width']
        ok(w2>w1*1.2, f'스티커 크기 키우기 ({int(w1)}→{int(w2)}px)')
        await pg.locator('.dc-letter .sticker').nth(1).click(); await pg.get_by_role('button', name='고른 스티커 지우기').click()
        ok(await pg.locator('.dc-letter .sticker').count()==1, '스티커 개별 삭제')
        await pg.wait_for_timeout(1500); await pg.reload(); await pg.wait_for_timeout(1300)
        ok(await pg.locator('.dc-letter .letter.paper-village').count()==1 and await pg.locator('.dc-letter .sticker').count()==1, '새로고침 후 편지지·스티커 유지')
        sb=await pg.locator('.dc-letter .sticker').bounding_box()
        ok(abs((sb['x']+sb['width']/2)-tx)<8, '새로고침 후 스티커 위치 유지')
        await pg.get_by_role('button', name='꾸미기 초기화').click(); await pg.get_by_role('dialog').get_by_role('button', name='초기화').click(); await pg.wait_for_timeout(1500)
        await pg.reload(); await pg.wait_for_timeout(1200)
        body_after = await pg.inner_text('.dc-letter .l-body') if await pg.locator('.dc-letter .l-body').count() else ''
        ok(await pg.locator('.dc-letter .sticker').count()==0 and await pg.locator('.paper-classic').count()==1 and body_after==body_before and body_after!='', '꾸미기 초기화 → 편지 내용은 그대로')
        ok(not errs, '페이지 오류 없음 '+str(errs))
        await b.close()
    print('\n'.join(R))
asyncio.run(main())
