#!/usr/bin/env python3
"""Build transparent PNG masters and a PixiJS v8 WebP atlas for Equipment UI."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
import json, math

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "assets/ui/equipment-inventory"
PNG = OUT / "png"
PNG.mkdir(parents=True, exist_ok=True)
WINE=(37,19,56,255); PURPLE=(77,39,104,255); GOLD=(245,202,132,255)
PALE=(255,230,190,255); PINK=(231,143,208,255); VIOLET=(172,105,255,255)

def ornate_frame(size, radius=24, state="normal", fill=True, edge_mid_ornaments=True):
    w,h=size
    im=Image.new("RGBA",(w,h),(0,0,0,0)); d=ImageDraw.Draw(im)
    if state=="hover": edge=(255,226,150,255); glow=(255,116,236,95); inner=(112,57,145,230)
    elif state=="active": edge=(255,238,190,255); glow=(255,92,226,140); inner=(135,62,169,245)
    elif state=="disabled": edge=(128,119,132,255); glow=(0,0,0,0); inner=(48,42,57,230)
    else: edge=GOLD; glow=(255,173,231,60); inner=(69,34,91,235)
    if fill:
        d.rounded_rectangle((4,4,w-5,h-5),radius=radius,fill=inner,outline=edge,width=5)
        d.rounded_rectangle((11,11,w-12,h-12),radius=max(4,radius-8),outline=(255,225,178,170),width=2)
    else:
        d.rounded_rectangle((4,4,w-5,h-5),radius=radius,outline=edge,width=5)
        d.rounded_rectangle((11,11,w-12,h-12),radius=max(4,radius-8),outline=(255,225,178,170),width=2)
    if state!="disabled":
        for x in (18,w-19):
            for y in (18,h-19):
                d.ellipse((x-7,y-7,x+7,y+7),fill=PALE,outline=edge,width=2)
                d.ellipse((x-3,y-3,x+3,y+3),fill=VIOLET)
        if edge_mid_ornaments:
            d.arc((w//2-22,0,w//2+22,42),180,360,fill=edge,width=3)
            d.arc((w//2-22,h-42,w//2+22,h),0,180,fill=edge,width=3)
    return im

def gem(d,cx,cy,r,color=VIOLET):
    d.polygon([(cx,cy-r),(cx+r//2,cy-r//3),(cx+r//2,cy+r//3),(cx,cy+r),(cx-r//2,cy+r//3),(cx-r//2,cy-r//3)],fill=color,outline=PALE)
    d.line((cx,cy-r,cx,cy+r),fill=(255,255,255,180),width=2)
    d.line((cx-r//2,cy-r//3,cx+r//2,cy-r//3),fill=PALE,width=2)

def icon_base():
    im=Image.new("RGBA",(256,256),(0,0,0,0)); d=ImageDraw.Draw(im)
    d.ellipse((18,18,238,238),fill=(36,18,54,220),outline=GOLD,width=7)
    d.ellipse((29,29,227,227),outline=(255,224,178,190),width=2)
    return im,d

def draw_icon(key):
    im,d=icon_base()
    if key=="head":
        d.polygon([(60,164),(75,91),(110,126),(128,48),(151,126),(184,91),(196,164)],fill=(105,55,139,255),outline=GOLD)
        d.line([(60,164),(196,164)],fill=PALE,width=9); gem(d,128,112,34)
        d.arc((47,150,209,213),0,180,fill=GOLD,width=8)
    elif key=="necklace":
        d.arc((54,34,202,208),5,175,fill=GOLD,width=8); d.arc((66,46,190,194),5,175,fill=PALE,width=3)
        gem(d,128,174,45); d.ellipse((113,30,143,60),fill=GOLD,outline=PALE,width=3)
    elif key=="clothing":
        d.polygon([(88,52),(112,35),(144,35),(168,52),(207,205),(49,205)],fill=(80,40,115,255),outline=GOLD)
        d.line([(112,38),(128,95),(144,38)],fill=PALE,width=5); d.line([(128,95),(128,205)],fill=GOLD,width=4)
        for y in (110,145,180): gem(d,128,y,15,PINK)
    elif key=="ring":
        d.ellipse((53,83,203,205),outline=GOLD,width=18); d.ellipse((65,95,191,193),outline=PALE,width=3)
        gem(d,128,83,43); d.ellipse((116,68,140,92),fill=PINK)
    elif key=="earrings":
        for x in (91,165):
            d.arc((x-25,40,x+25,95),180,360,fill=GOLD,width=8)
            d.line((x,85,x,115),fill=PALE,width=4); gem(d,x,157,35)
    elif key=="relic":
        d.ellipse((57,52,199,194),fill=(74,40,103,255),outline=GOLD,width=9)
        d.ellipse((69,64,187,182),outline=PALE,width=3)
        d.line((128,80,128,126,158,145),fill=PALE,width=7)
        d.ellipse((119,117,137,135),fill=PINK,outline=GOLD,width=3)
        gem(d,128,43,20)
    return im

def make_element(key, color):
    im=Image.new("RGBA",(128,128),(0,0,0,0)); d=ImageDraw.Draw(im)
    d.ellipse((5,5,123,123),fill=(35,19,53,245),outline=GOLD,width=5)
    d.ellipse((13,13,115,115),outline=PALE,width=2)
    cx=cy=64
    if key=="fire":
        d.polygon([(64,20),(91,61),(84,91),(64,108),(39,88),(38,59)],fill=color,outline=PALE)
        d.polygon([(64,51),(76,73),(64,92),(53,74)],fill=(255,238,190,255))
    elif key=="water":
        d.polygon([(64,18),(96,65),(88,93),(64,110),(40,93),(32,65)],fill=color,outline=PALE)
        d.ellipse((49,56,79,88),fill=(210,245,255,220))
    elif key=="wind":
        for off in (0,22,44): d.arc((28,26+off,103,94+off),190,350,fill=color,width=9)
    elif key=="thunder":
        d.polygon([(72,18),(42,69),(62,69),(52,111),(91,55),(70,55)],fill=color,outline=PALE)
    elif key=="light":
        for a in range(0,360,45):
            x=64+int(39*math.cos(math.radians(a))); y=64+int(39*math.sin(math.radians(a)))
            d.line((64,64,x,y),fill=color,width=8)
        d.ellipse((47,47,81,81),fill=(255,247,205,255))
    else:
        d.arc((25,25,103,103),45,315,fill=color,width=14); d.ellipse((64,25,105,66),fill=(35,19,53,255))
        for x,y in ((42,48),(88,88),(49,94)): d.ellipse((x-4,y-4,x+4,y+4),fill=PALE)
    return im

sprites={}
# Canonical six slots, 256px transparent masters.
for key in ("head","necklace","clothing","ring","earrings","relic"):
    im=draw_icon(key); path=PNG/f"slot-{key}.png"; im.save(path); sprites[f"slot-{key}"]=im

# Panel and slot frames with explicit production insets.
nine={
 "panel-main":((512,384),64),
 "panel-sub":((384,256),48),
 "card-stat":((320,128),32),
 "slot-equipped":((192,192),32),
 "slot-empty":((192,192),32),
 "slot-selected":((192,192),36),
 "slot-locked":((192,192),28)
}
for key,(size,inset) in nine.items():
    # NineSlice edge midpoints must remain straight and continuous; center ornaments
    # belong on fixed-size decorative overlays, never in stretchable edge bands.
    im=ornate_frame(size, radius=28 if "panel" in key else 20, fill=True, edge_mid_ornaments=False)
    if key=="slot-empty":
        d=ImageDraw.Draw(im); d.ellipse((size[0]//2-20,size[1]//2-20,size[0]//2+20,size[1]//2+20),outline=(205,173,225,150),width=4)
    if key=="slot-selected":
        d=ImageDraw.Draw(im); d.rounded_rectangle((8,8,size[0]-9,size[1]-9),radius=21,outline=PINK,width=4)
    sprites[key]=im; im.save(PNG/f"{key}.png")

# Buttons: artwork only; labels remain HTML/Pixi Text.
for name in ("enhance","equip-all","unequip-all","manage"):
    for state in ("normal","hover","active","disabled"):
        im=ornate_frame((384,112),radius=38,state=state,fill=True)
        sprites[f"{name}--{state}"]=im
        im.save(PNG/f"button-{name}--{state}.png")

# Rarity badges 1-5: no numbers or text baked in.
for n in range(1,6):
    im=Image.new("RGBA",(256,96),(0,0,0,0)); d=ImageDraw.Draw(im)
    for i in range(n):
        x=30+i*49
        pts=[]
        for j in range(10):
            a=-math.pi/2+j*math.pi/5; r=25 if j%2==0 else 11
            pts.append((x+int(math.cos(a)*r),48+int(math.sin(a)*r)))
        d.polygon(pts,fill=(255,204,73,255),outline=PALE)
    sprites[f"rarity-star-{n}"]=im; im.save(PNG/f"rarity-star-{n}.png")

# Element markers and independent lock/unlock overlays.
for key,col in {"fire":(244,77,74,255),"water":(68,169,255,255),"wind":(87,210,143,255),"thunder":(186,116,255,255),"light":(255,213,104,255),"dark":(151,95,210,255)}.items():
    im=make_element(key,col); sprites[f"element-{key}"]=im; im.save(PNG/f"element-{key}.png")
for key,opened in (("lock",False),("unlock",True)):
    im=Image.new("RGBA",(128,128),(0,0,0,0)); d=ImageDraw.Draw(im)
    d.rounded_rectangle((26,53,102,112),radius=12,fill=(45,25,62,245),outline=GOLD,width=5)
    d.arc((39,18,89,83),180,360,fill=PALE,width=9)
    if opened: d.line((87,48,103,35),fill=PINK,width=8)
    else: d.ellipse((60,72,68,80),fill=PALE)
    sprites[key]=im; im.save(PNG/f"{key}.png")

# Pixel-level NineSlice edge-midpoint guard: the stretchable center of each
# edge must not contain protruding ornament pixels outside the 4px outer frame.
for key in nine:
    im = sprites[key]
    w, h = im.size
    px = im.load()
    cx, cy = w // 2, h // 2
    checks = {
        "top midpoint protrusion": [(x, y) for x in range(cx-24, cx+25) for y in range(0, 4)],
        "bottom midpoint protrusion": [(x, y) for x in range(cx-24, cx+25) for y in range(h-4, h)],
        "left midpoint protrusion": [(x, y) for x in range(0, 4) for y in range(cy-24, cy+25)],
        "right midpoint protrusion": [(x, y) for x in range(w-4, w) for y in range(cy-24, cy+25)],
    }
    for edge, coords in checks.items():
        if any(px[x, y][3] != 0 for x, y in coords):
            raise RuntimeError(f"NineSlice pixel guard failed: {key} / {edge}")

# Pack all sprites to a transparent 2048² WebP atlas using shelf packing.
atlas=Image.new("RGBA",(2048,2048),(0,0,0,0)); frames={}; x=y=row_h=0; pad=4
for key,im in sprites.items():
    w,h=im.size
    if x+w+pad>2048: x=0; y+=row_h+pad; row_h=0
    if y+h+pad>2048: raise RuntimeError("Atlas overflow: "+key)
    atlas.alpha_composite(im,(x,y))
    frames[key]={"frame":{"x":x,"y":y,"w":w,"h":h},"rotated":False,"trimmed":False,
                 "spriteSourceSize":{"x":0,"y":0,"w":w,"h":h},"sourceSize":{"w":w,"h":h}}
    x+=w+pad; row_h=max(row_h,h)
atlas.save(OUT/"equipment-ui-atlas.webp","WEBP",quality=92,method=6)
(OUT/"equipment-ui-atlas.json").write_text(json.dumps({
 "frames":frames,
 "meta":{"image":"equipment-ui-atlas.webp","format":"RGBA8888","size":{"w":2048,"h":2048},
         "scale":"1","related_multi_packs":[]}
},ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
print(f"generated {len(sprites)} sprites; atlas={OUT/'equipment-ui-atlas.webp'}")
