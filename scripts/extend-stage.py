# 무대 그림을 아주 넓은 화면(2.4:1)까지 채우도록 양옆을 같은 장면으로 이어 그립니다.
# 가장자리 줄의 색을 이어 바탕을 만들고, 에셋 팩의 트리·덤불·랜턴·선물을 얹습니다.
import numpy as np, random
from PIL import Image, ImageFilter, ImageDraw
SRC='/home/claude/bgsrc/'; A='/home/claude/santa-post-office/public/assets/'; OUT=A+'stage/'
def asset(p, h):
    im=Image.open(A+p).convert('RGBA'); s=h/im.height
    return im.resize((max(1,int(im.width*s)),int(h)),Image.LANCZOS)

CUR=['']
STOPS={
 'entry':[(0,(28,36,92)),(.3,(62,64,138)),(.52,(170,160,210)),(.66,(236,234,248)),(1,(250,250,255))],
 'letterbox':[(0,(30,46,140)),(.5,(70,92,186)),(.8,(196,202,238)),(.9,(240,242,252)),(1,(250,250,255))],
 'giftbox':[(0,(96,50,26)),(.45,(150,86,48)),(.93,(132,72,38)),(.932,(120,62,32)),(1,(100,52,28))],
 'reply':[(0,(100,52,28)),(.45,(158,90,50)),(.855,(140,78,42)),(.857,(128,68,36)),(1,(105,56,30))],
}
def side_base(im, pad, left, kind, floor):
    W0,H=im.size; a=np.asarray(im).astype(float)
    stops=STOPS[CUR[0]]
    ys=np.arange(H)/H
    row=np.stack([np.interp(ys,[p for p,_ in stops],[c[i] for _,c in stops]) for i in range(3)],1)
    base=np.repeat(row[:,None,:],pad,1)
    xs=np.arange(pad)
    if kind=='indoor':
        fy=floor
        plank=np.where((xs%96)<4,0.78,1.0)*(1+0.04*np.sin(xs/13))
        wall=base[:fy]*plank[None,:,None]
        base[:fy]=wall
        fl=base[fy:]; yy=np.arange(H-fy)
        base[fy:]=fl*np.where((yy%34)<3,0.8,1.0)[:,None,None]
    rng=np.random.default_rng(1); base+=rng.normal(0,2.2,base.shape)
    # 이음매: 뒤집은 가장자리를 흐리게 해서 섞기
    k=min(pad,130)
    mir=a[:, :k][:, ::-1] if left else a[:, -k:][:, ::-1]
    mir=np.asarray(Image.fromarray(mir.astype('uint8')).filter(ImageFilter.GaussianBlur(14))).astype(float)
    t=(np.linspace(0,1,k)**2.2)[None,:,None]            # 0 → 1 (이음매)
    if left: base[:, pad-k:]=base[:, pad-k:]*(1-t)+mir*t
    else:    tt=t[:, ::-1]; base[:, :k]=base[:, :k]*(1-tt)+mir*tt
    return base

def build(src, dst, kind, ground, stars_top=0, floor=None, seed=1):
    CUR[0]=dst
    im=Image.open(SRC+src+'.png').convert('RGB'); W0,H=im.size
    pad=int(round((2.4*H-W0)/2))
    canvas=np.zeros((H,W0+2*pad,3))
    canvas[:, :pad]=side_base(im,pad,True,kind,floor or H); canvas[:, pad+W0:]=side_base(im,pad,False,kind,floor or H)
    canvas[:, pad:pad+W0]=np.asarray(im)
    out=Image.fromarray(np.clip(canvas,0,255).astype('uint8')).convert('RGBA')
    r=random.Random(seed); d=ImageDraw.Draw(out)
    S=H/952  # 크기 기준
    regions=[(0,pad-70),(pad+W0+70,W0+2*pad)]
    if stars_top:
        for x0,x1 in regions:
            for _ in range(int((x1-x0)/9)):
                x=r.randrange(x0,x1); y=r.randrange(10,stars_top); rad=r.choice([1.2,1.6,2,2.6])
                d.ellipse((x-rad,y-rad,x+rad,y+rad),fill=(255,248,220,r.randrange(150,255)))
    def put(p,h,x,y_bottom):
        a=asset(p,h); out.alpha_composite(a,(int(x-a.width/2),int(y_bottom-a.height)))
    for x0,x1 in regions:
        if x1-x0<40: continue
        if kind=='outdoor':
            x=x0+r.randrange(30,90)
            while x<x1-20:
                h=r.uniform(230,330)*S; put('decorations/tree.png',h,x,ground+r.uniform(-10,25)*S); x+=r.uniform(120,190)*S
            for _ in range(max(2,int((x1-x0)/130))):
                put('decorations/snow_bush.png',r.uniform(70,110)*S,r.uniform(x0,x1),ground+r.uniform(40,90)*S)
            put('decorations/street_lamp.png',230*S,(x0+x1)/2+r.uniform(-60,60),ground+30*S)
            put('decorations/snow_foreground.png',140*S,(x0+x1)/2,H+4)
        else:
            # 실내: 위쪽 전구 줄 + 랜턴 + 바닥 선물
            for x in range(x0+20,x1,46):
                y=38*S+10*np.sin(x/60)
                d.ellipse((x-6,y-6,x+6,y+6),fill=(255,214,107,255)); d.ellipse((x-12,y-12,x+12,y+12),outline=(255,214,107,90),width=4)
            d.line([(x0,30*S),(x1,30*S)],fill=(47,90,51,255),width=int(10*S))
            put('decorations/lantern.png',150*S,(x0+x1)/2,330*S)
            put('decorations/wreath.png',150*S,(x0+x1)/2+r.uniform(-30,30),560*S)
            fy=(floor or H-40)+40*S
            put('decorations/gift_red.png',120*S,x0+(x1-x0)*0.3,fy); put('decorations/gift_green.png',105*S,x0+(x1-x0)*0.62,fy+6)
            put('decorations/candles.png',90*S,x0+(x1-x0)*0.85,fy+4)
    # 이음매가 보이지 않게, 확장 영역 전체를 살짝 흐리게(원본 제외)
    o=np.asarray(out.convert('RGB')).astype(float); soft=np.asarray(out.convert('RGB').filter(ImageFilter.GaussianBlur(1.2))).astype(float)
    m=np.ones(o.shape[:2]); m[:, pad:pad+W0]=0; m=m[...,None]
    o=o*(1-m)+soft*m
    Image.fromarray(np.clip(o,0,255).astype('uint8')).save(OUT+dst+'.jpg',quality=86,optimize=True,progressive=True)
    print(dst, W0, H, pad, (W0+2*pad, H))

build('s_entry','entry','outdoor',ground=720,stars_top=380)
build('s_letter','letterbox','outdoor',ground=1000,stars_top=650,seed=2)
build('s_wait','giftbox','indoor',ground=0,floor=1012,seed=3)
build('s_reply','reply','indoor',ground=0,floor=930,seed=4)
