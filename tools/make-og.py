# Regenerate og.jpg (link-preview image) from the Taoyuan preset cache: python3 tools/make-og.py
# Needs Pillow, numpy and Noto Sans CJK / Archivo Black fonts.
from PIL import Image, ImageDraw, ImageFont
import numpy as np
base='cache/taoyuan/'
a=Image.open(base+'a.png').convert('RGB'); b=Image.open(base+'b.png').convert('RGB')
n=a.width
cls=np.frombuffer(open(base+'cls.bin','rb').read(),np.uint8).reshape(n,n)
cols={1:(239,68,68),2:(250,204,21),3:(34,197,94),4:(59,130,246),5:(217,70,239)}
B=np.array(b).copy()
for k,c in cols.items(): B[cls==k]=c
S=540
a=a.resize((S,S),Image.LANCZOS); b2=Image.fromarray(B).resize((S,S),Image.NEAREST)
comp=a.copy(); comp.paste(b2.crop((S//2,0,S,S)),(S//2,0))
W,H=1200,630
im=Image.new('RGB',(W,H),'#E9EEEA'); d=ImageDraw.Draw(im)
x0=W-S-45; y0=(H-S)//2
mask=Image.new('L',(S,S),0); ImageDraw.Draw(mask).rounded_rectangle((0,0,S,S),18,fill=255)
im.paste(comp,(x0,y0),mask)
d.line((x0+S//2,y0,x0+S//2,y0+S),fill='white',width=4)
cx,cy=x0+S//2,y0+S//2; d.ellipse((cx-16,cy-16,cx+16,cy+16),fill='white')
N='/usr/share/fonts/opentype/noto/NotoSansCJK-%s.ttc'
f=lambda w,s: ImageFont.truetype(N%w,s,index=3)
ink=(24,40,44)
for t,x in [('2018',x0+14),('2025',x0+S-84)]:
    d.rounded_rectangle((x,y0+14,x+70,y0+50),8,fill=ink); d.text((x+10,y0+14),t,font=f('Bold',22),fill='white')
d.text((60,150),'Earth Diff',font=ImageFont.truetype('/usr/share/fonts/truetype/google-fonts/ofl/archivoblack/ArchivoBlack-Regular.ttf',76),fill=ink)
d.text((62,262),'台灣地表變化偵測',font=f('Bold',44),fill=ink)
for i,t in enumerate(['用 Sentinel-2 衛星影像','比對同一塊土地的兩個時間點']):
    d.text((62,340+i*40),t,font=f('Regular',26),fill=(60,80,84))
sm=f('Medium',22); x=62; y=470
for k,t in [(1,'新開發'),(2,'植被減少'),(3,'植被增加'),(4,'水體')]:
    d.rounded_rectangle((x,y+8,x+18,y+26),4,fill=cols[k]); d.text((x+26,y),t,font=sm,fill=ink)
    x+=26+d.textlength(t,font=sm)+26
im.save('og.jpg',quality=86,optimize=True)
