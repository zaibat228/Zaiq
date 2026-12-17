"""Генерирует фирменные иконки Zaiq из branding/logo.jpg.
Выход: assets/icon.png, assets/icon.ico, assets/tray.png, assets/tray-off.png,
       src/assets/logo-mark.png, src/assets/logo-wordmark.png, src/assets/brand-wallpaper.jpg
Запуск: python tools/make-icons.py   (нужны pillow и numpy)
"""
import os
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
from PIL import Image, ImageFilter, ImageDraw, ImageChops
import numpy as np, math
src=Image.open(os.path.join(ROOT,'branding','logo.jpg')).convert('RGB')
a=np.asarray(src).astype(np.float32)
# background estimate
bg=np.median(a[:80,:80].reshape(-1,3),axis=0)
def extract(box):
    c=a[box[1]:box[3],box[0]:box[2]]
    d=np.clip(c-bg,0,None)
    m=d.max(axis=2)
    alpha=np.clip((m-6)/150.0,0,1)**0.9
    # unpremultiply color toward pure neon green hue
    safe=np.maximum(alpha,1e-3)[...,None]
    col=np.clip(bg+(d/safe),0,255)
    col=np.where(alpha[...,None]>0.02,col,0)
    rgba=np.dstack([col,alpha*255]).astype(np.uint8)
    return Image.fromarray(rgba,'RGBA')
# emblem bbox detection
d=np.clip(a-bg,0,None).max(axis=2)
a[656:,:,:]=bg
d=np.clip(a-bg,0,None).max(axis=2)
ys,xs=np.where(d[:656]>60)
x0,y0,x1,y1=xs.min(),ys.min(),xs.max(),ys.max()
cx,cy=(x0+x1)/2,(y0+y1)/2; side=max(x1-x0,y1-y0)*1.12
box=tuple(int(v) for v in (cx-side/2,cy-side/2,cx+side/2,cy+side/2))
emb=extract(box)
emb_bold=emb.filter(ImageFilter.MaxFilter(5))
a2=np.asarray(src).astype(np.float32)
d2=np.clip(a2-bg,0,None).max(axis=2)
ys2,xs2=np.where(d2[690:860]>60)
wb=(int(xs2.min())-14,int(ys2.min())+690-14,int(xs2.max())+14,int(ys2.max())+690+14)
a_save=a; a=a2; word=extract(wb); a=a_save
A=os.path.join(ROOT,'assets')+os.sep; SA=os.path.join(ROOT,'src','assets')+os.sep
mark=emb.resize((256,256),Image.LANCZOS); mark.save(SA+'logo-mark.png',optimize=True)
word.resize((round(word.width*64/word.height),64),Image.LANCZOS).save(SA+'logo-wordmark.png',optimize=True)
full=extract((0,0,1024,1024)); 
# app icon: rounded square
def app_icon(size, bold=False):
    S=size*4
    im=Image.new('RGBA',(S,S),(0,0,0,0))
    r=int(S*0.22)
    base=Image.new('RGBA',(S,S),(0,0,0,0))
    # gradient fill
    g=np.zeros((S,S,4),np.uint8)
    yy,xx=np.mgrid[0:S,0:S]/S
    top=np.array([16,24,30]);bot=np.array([6,9,13])
    t=(yy*0.8+xx*0.2)[...,None]
    g[...,:3]=(top*(1-t)+bot*t).astype(np.uint8)
    rad=np.exp(-(((xx-0.5)**2+(yy-0.42)**2)/0.09))[...,None]
    g[...,:3]=np.clip(g[...,:3]+rad*np.array([20,70,40]),0,255).astype(np.uint8)
    g[...,3]=255
    grad=Image.fromarray(g,'RGBA')
    mask=Image.new('L',(S,S),0); ImageDraw.Draw(mask).rounded_rectangle((0,0,S-1,S-1),r,fill=255)
    im.paste(grad,(0,0),mask)
    # border
    bd=Image.new('RGBA',(S,S),(0,0,0,0)); ImageDraw.Draw(bd).rounded_rectangle((S*0.01,S*0.01,S*0.99,S*0.99),r,outline=(57,255,136,70),width=max(2,S//90))
    im=Image.alpha_composite(im,bd)
    k=0.88 if bold else 0.80
    e=(emb_bold if bold else emb).resize((int(S*k),int(S*k)),Image.LANCZOS)
    glow=e.filter(ImageFilter.GaussianBlur(S*0.02))
    off=int(S*(1-k)/2)
    im.alpha_composite(glow,(off,off)); im.alpha_composite(e,(off,off))
    return im.resize((size,size),Image.LANCZOS)
icon=app_icon(512); icon.save(A+'icon.png',optimize=True)
sizes=[16,20,24,32,40,48,64,128,256]
ims=[]
for s in sizes:
    if s<=48:
        ims.append(app_icon(s,bold=True))
    else: ims.append(app_icon(s))
ims[-1].save(A+'icon.ico',format='ICO',sizes=[(s,s) for s in sizes],append_images=ims[:-1])
tray=emb_bold.resize((64,64),Image.LANCZOS)
# boost alpha for tray readability
t=np.asarray(tray).astype(np.float32); t[...,3]=np.clip(t[...,3]*1.6,0,255); Image.fromarray(t.astype(np.uint8)).save(A+'tray.png')
# серая версия для состояния «выключено»
g=np.asarray(Image.open(A+'tray.png').convert('RGBA')).astype(np.float32); l=(g[...,0]*0.299+g[...,1]*0.587+g[...,2]*0.114); g[...,0]=g[...,1]=g[...,2]=l; g[...,3]*=0.75; Image.fromarray(g.astype(np.uint8)).save(A+'tray-off.png')
# wallpaper 1600x1000
W,H=1600,1000
yy,xx=np.mgrid[0:H,0:W].astype(np.float32)
bgc=np.zeros((H,W,3),np.float32); bgc[:]=[7,10,15]
def blob(cx,cy,rx,ry,col,k):
    return np.exp(-(((xx-cx)/rx)**2+((yy-cy)/ry)**2))[...,None]*np.array(col)*k
bgc+=blob(1180,430,520,420,[20,90,55],0.55)+blob(250,-80,700,380,[15,60,40],0.35)+blob(1500,980,500,300,[20,40,90],0.30)
# grid
grid=((xx%48<1)|(yy%48<1)).astype(np.float32)[...,None]*np.array([40,90,70])*0.10
fade=np.clip(1-np.sqrt(((xx-1180)/900)**2+((yy-450)/650)**2),0,1)[...,None]
bgc+=grid*fade
wall=Image.fromarray(np.clip(bgc,0,255).astype(np.uint8),'RGB').convert('RGBA')
e=emb.resize((640,640),Image.LANCZOS)
ea=np.asarray(e).astype(np.float32); ea[...,3]*=0.55; e=Image.fromarray(ea.astype(np.uint8))
wall.alpha_composite(e.filter(ImageFilter.GaussianBlur(18)),(860,130))
wall.alpha_composite(e,(860,130))
wall.convert('RGB').save(SA+'brand-wallpaper.jpg',quality=88,optimize=True,progressive=True)
print('icons ok')
