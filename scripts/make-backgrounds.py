# 새 배경(빈 판이 있는 장면)에서 빈 간판·카드·버튼 자리를 주변 풍경 색으로 메워
# 실제 HTML 화면을 올릴 배경판을 만듭니다. (push-pull 채우기 + 별/나무결 질감)
import numpy as np, random
from PIL import Image, ImageDraw, ImageFilter
SRC='/home/claude/bgsrc/'; OUT='/home/claude/santa-post-office/public/assets/backgrounds/'

def holes_mask(size, shapes):
    m=Image.new('L',size,0); d=ImageDraw.Draw(m)
    for s in shapes: d.rounded_rectangle(s,radius=26,fill=255)
    return m

def pushpull(img, mask):
    """mask=1 인 곳을 주변 색으로 부드럽게 채움"""
    a=img.astype(np.float64); w=(1-mask).astype(np.float64)
    pyr=[(a*w[...,None], w)]
    while min(pyr[-1][1].shape)>2:
        c,ww=pyr[-1]; h,wd=ww.shape; h2,w2=h//2*2,wd//2*2
        c=c[:h2,:w2]; ww=ww[:h2,:w2]
        c2=c.reshape(h2//2,2,w2//2,2,3).sum((1,3)); ww2=ww.reshape(h2//2,2,w2//2,2).sum((1,3))
        pyr.append((c2,ww2))
    c,ww=pyr[-1]; cur=c/np.maximum(ww,1e-9)[...,None]
    for c,ww in reversed(pyr[:-1]):
        h,wd=ww.shape
        up=np.array(Image.fromarray(np.clip(cur,0,255).astype(np.uint8)).resize((wd,h),Image.BILINEAR)).astype(np.float64)
        known=np.clip(ww,0,1)[...,None]
        cur=np.where(ww[...,None]>0, c/np.maximum(ww,1e-9)[...,None], up)
        cur=cur*known+up*(1-known) if False else cur
    return cur

def sample(im,x,y,r=6):
    a=np.asarray(im).astype(np.float64); return a[y-r:y+r,x-r:x+r].reshape(-1,3).mean(0)
def build(name, shapes, out, stars_below=None, wood=False, seed=1, grad=None, hills=None):
    im=Image.open(SRC+name+'.png').convert('RGB')
    m=holes_mask(im.size, shapes)
    hard=(np.asarray(m)>0).astype(np.float64)
    if grad:  # [(y, (x,y) 또는 (r,g,b))] 세로 그라데이션
        H0,W0=hard.shape; ys=np.arange(H0)
        cols=[sample(im,*c) if len(c)==2 else np.array(c,float) for _,c in grad]
        filled=np.zeros((H0,W0,3))
        for ch in range(3): filled[:,:,ch]=np.interp(ys,[g[0] for g in grad],[c[ch] for c in cols])[:,None]
    else:
        filled=pushpull(np.asarray(im), hard)
        filled=np.asarray(Image.fromarray(np.clip(filled,0,255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(14))).astype(np.float64)
    if hills:  # 부드러운 눈 언덕 (y0, 위색, 아래색)
        y0,ct,cb=hills; H0,W0=hard.shape; xs=np.arange(W0); yy=np.arange(H0)[:,None]
        for dy,amp,k in [(-50,22,0.92),(0,30,1.0)]:
            hz=y0+dy+amp*(np.sin(xs/190+dy)*.6+np.sin(xs/83+1)*.3+np.sin(xs/41)*.1)
            t=np.clip((yy-hz[None,:])/(H0-hz[None,:]+1),0,1)[...,None]
            col=np.array(ct)*(1-t)+np.array(cb)*t
            mm=np.clip((yy-hz[None,:])/3,0,1)[...,None]
            filled=filled*(1-mm)+col*k*mm
    H,W=hard.shape; rng=np.random.default_rng(seed)
    if wood:
        xs=np.arange(W)
        plank=(xs%92<3)*-0.16+(xs%92>=3)*(xs%92<6)*0.05
        filled=filled*(1+plank[None,:,None])
        filled+=rng.normal(0,4,(H,W,1))
    if stars_below is not None:
        r=random.Random(seed)
        lum=filled.mean(2)
        st=Image.new('L',(W,H),0); d=ImageDraw.Draw(st)
        for _ in range(260):
            x=r.randrange(W); y=r.randrange(int(stars_below))
            if hard[y,x] and lum[y,x]<150:
                rad=r.choice([1.2,1.5,2,2.5,3.2]); d.ellipse((x-rad,y-rad,x+rad,y+rad),fill=r.randrange(150,255))
        st=np.asarray(st.filter(ImageFilter.GaussianBlur(0.8))).astype(np.float64)[...,None]/255
        filled=filled*(1-st)+np.array([255,248,222])*st
    soft=np.asarray(m.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(16))).astype(np.float64)/255
    outa=np.asarray(im).astype(np.float64)*(1-soft[...,None])+filled*soft[...,None]
    Image.fromarray(np.clip(outa,0,255).astype(np.uint8)).save(OUT+out,quality=86,optimize=True,progressive=True)
    print(out)

build('n_village',[(500,25,1165,375),(275,432,1258,772),(520,765,1000,900)],'scene_village.jpg',stars_below=400,
      grad=[(0,(470,60)),(250,(480,330)),(400,(1000,415)),(560,(236,232,248)),(1086,(248,246,253))],hills=(520,(232,228,246),(250,248,254)))
build('n_interior',[(5,58,338,238),(422,100,1104,226),(15,248,290,668),(226,214,1150,858),(1150,252,1412,592),(1150,592,1284,858),(345,830,1115,930)],'scene_interior.jpg',wood=True)
build('n_giftbox',[(4,8,350,182),(410,40,1050,210),(215,135,1312,358),(132,325,1302,1012)],'scene_giftbox.jpg',stars_below=560,seed=3,
      grad=[(0,(34,52,128)),(300,(58,88,168)),(600,(120,140,205)),(800,(214,218,240)),(1000,(240,240,248)),(1012,(150,86,46)),(1086,(118,62,32))],hills=(760,(224,226,244),(246,246,252)))
build('n_tree',[(385,0,1070,198),(1068,50,1436,172),(4,205,352,676),(305,152,1205,668),(372,662,1192,1052)],'scene_tree.jpg',stars_below=720,seed=4,
      grad=[(0,(30,44,140)),(380,(62,82,175)),(700,(150,155,220)),(860,(225,224,244)),(1086,(246,246,252))],hills=(880,(226,226,244),(248,248,253)))
