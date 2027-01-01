from math import *
HOT,INK,PAPER='#FF4A32','#111216','#F4F1EA'
CUT=radians(-52)
# --- a line made of straights and arcs, sampled with its normals, so that grooves can run beside it
def seg(p,q):return [] if hypot(q[0]-p[0],q[1]-p[1])<.01 else [(*p,atan2(q[1]-p[1],q[0]-p[0])),(*q,atan2(q[1]-p[1],q[0]-p[0]))]
def arc(cx,cy,r,a,b):
    n=max(2,int(abs(b-a)/radians(3)));s=1 if b>a else -1
    return [(cx+r*cos(t),cy+r*sin(t),t+s*pi/2) for t in (a+(b-a)*i/n for i in range(n+1))]
def poly(pts,rs):
    out=[];cur=pts[0]
    for i in range(1,len(pts)-1):
        p,q,z=pts[i-1],pts[i],pts[i+1];r=rs[i-1];d1=atan2(q[1]-p[1],q[0]-p[0]);d2=atan2(z[1]-q[1],z[0]-q[0]);t=(d2-d1+pi)%(2*pi)-pi;s=1 if t>0 else -1
        if not r:out+=seg(cur,q)+[(*q,d1+t/2,1/cos(t/2))]+seg(q,q);cur=q;continue
        L=r*tan(abs(t)/2)
        a=(q[0]-L*cos(d1),q[1]-L*sin(d1));out+=seg(cur,a);cx,cy=a[0]-s*r*sin(d1),a[1]+s*r*cos(d1);A=d1-s*pi/2;out+=arc(cx,cy,r,A,A+t);cur=(q[0]+L*cos(d2),q[1]+L*sin(d2))
    return out+seg(cur,pts[-1])
def off(path,d):
    out=[];m=[i for i,p in enumerate(path) if len(p)==4]
    for i,p in enumerate(path):
        if any(i==j-1 or i==j+1 for j in m) and hypot(p[0]-path[min(m,key=lambda j:abs(j-i))][0],p[1]-path[min(m,key=lambda j:abs(j-i))][1])<.01:continue # the mitred corner stands for both ends
        k=p[3] if len(p)==4 else 1;out.append((p[0]-d*k*sin(p[2]),p[1]+d*k*cos(p[2])))
    return out
def dd(p,close=False):return 'M'+' L'.join(f'{x:.2f} {y:.2f}' for x,y in p)+('Z' if close else '')
LINES=((-9,14),(3.5,5),(12.5,5))  # one strong line and two grooves
def groove(path,c,side=1):return ''.join(f'<path d="{dd(off(path,side*o))}" fill="none" stroke="{c}" stroke-width="{w}"/>' for o,w in LINES)
def word(fg,hot=HOT):
    o=[];x=0
    def put(w,b,gap=17):
        nonlocal x;o.append(f'<g transform="translate({x:.1f} 0)">{b}</g>');x+=w+gap
    put(114,groove(poly([(16,140),(16,16),(98,16),(98,88),(30.5,88)],(26,36,36)),fg))
    A=poly([(16,140),(16,16),(110,16),(110,140)],(46,46))
    put(126,groove(A,fg)+f'<path d="M36 92 H90" stroke="{fg}" stroke-width="5"/><rect x="60" y="75" width="17" height="34" rx="3.5" fill="{hot}"/>')
    five=poly([(106,16),(16,16),(16,62),(98,62),(98,124),(0,124)],(0,0,31,31))
    put(114,groove(five,fg,-1)); put(114,groove(five,hot,-1))
    put(48,groove(poly([(0,16),(32,16),(32,140)],(0,)),fg))
    h=.1;put(140,''.join(f'<path d="{dd([(70+r*cos(t),70+r*sin(t)) for t in (CUT+h+(2*pi-2*h)*i/160 for i in range(161))])}" fill="none" stroke="{fg}" stroke-width="{w}"/>' for r,w in ((63,14),(50.5,5),(41.5,5)))+f'<circle cx="70" cy="70" r="12" fill="{hot}"/>')
    r=22;c1=(16+r,16+r);c2=(c1[0]+54,124-r);D=(c2[0]-c1[0],c2[1]-c1[1]);t=atan2(D[1],D[0])+asin(2*r/hypot(*D))
    n=seg((16,140),(16,c1[1]))+arc(*c1,r,pi,t-pi/2+2*pi)+arc(*c2,r,t+pi/2,0)+seg((c2[0]+r,c2[1]),(c2[0]+r,0))
    put(c2[0]+r+16,groove(n,fg))
    return ''.join(o),x-17
# --- the mark: the 55 out of the name, two songs side by side, the next one in red
FIVE=poly([(106,16),(16,16),(16,62),(98,62),(98,124),(0,124)],(0,0,31,31))
def mark(fg,hot=HOT,solid=False,gap=17):  # 240 x 240, the 55 in the middle of it. `solid`: without grooves, for icons too small to show them
    b=lambda c:f'<path d="{dd(off(FIVE,1))}" fill="none" stroke="{c}" stroke-width="30"/>' if solid else groove(FIVE,c,-1)
    w=114*2+gap;k=240/w
    return f'<g transform="translate(0 {120-70*k:.2f}) scale({k:.4f})">{b(fg)}<g transform="translate({114+gap} 0)">{b(hot)}</g></g>'
def svg(w,h,b):return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">{b}</svg>'
W=ceil(word(PAPER)[1])
def save(n,w,h,b):open(f'logo/{n}.svg','w').write(svg(w,h,b))
for n,c in (('on-dark',PAPER),('on-light',INK)):save('symbol-'+n,240,240,mark(c));save('name-'+n,W,140,word(c)[0])
def tile(solid,k):return f'<rect x="100" y="100" width="824" height="824" rx="186" fill="{INK}"/><g transform="translate({512-120*k:.1f} {512-120*k:.1f}) scale({k})">{mark(PAPER,solid=solid,gap=17 if not solid else 20)}</g>'
big,small=tile(False,2.62),tile(True,2.9);save('icon',1024,1024,big);save('icon-small',1024,1024,small)
icon=lambda x,y,s:f'<g transform="translate({x} {y}) scale({s/1024})">{big if s>70 else small}</g>'
save('preview',1600,1140,f'<rect width="1600" height="1140" fill="{INK}"/><g transform="translate(608 40) scale(1.6)">{mark(PAPER)}</g><g transform="translate({800-W*.75:.0f} 525) scale(1.5)">{word(PAPER)[0]}</g><rect y="800" width="1600" height="340" fill="{PAPER}"/><g transform="translate(80 920) scale(.8)">{word(INK)[0]}</g>'+icon(870,830,280)+icon(1160,900,140)+icon(1315,938,64)+icon(1395,954,32)+icon(1445,962,16))
