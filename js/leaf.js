// The picture behind the app: a mala of wooden beads lying on a lotus leaf, on water, on cloth or under the
// stars, and glass that bends what is under it. The ground is painted once (and again when the light or the
// choice changes); after that a frame is that picture plus a few small quads. Nothing is drawn while nothing moves.

const VERT = `#version 300 es
in vec2 a; out vec2 p; uniform vec2 R; uniform float store;
void main(){ p=vec2(a.x*.5+.5,.5-a.y*(store>.5?-.5:.5))*R; gl_Position=vec4(a,0.,1.); }`;

const COMMON = `#version 300 es
precision highp float;
#define TAU 6.2831853
float h1(float n){return fract(sin(n*127.1)*43758.5453);}
float h2(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*ns(p);p=p*2.03+17.;a*=.5;}return s;}
`;

// ---------- the lotus, seen from above: 16 petals, each as open as its number says ----------
const LOTUS = `
vec4 lotus(vec2 q, float R, float open[16], vec2 L, float px, float shade){
  vec4 o=vec4(0.); float rr=length(q)/R; if(rr>1.25) return o;
  float sh=1.-smoothstep(.25,1.12,length(q-L*-.10*R)/R); o=vec4(0.,.03,.02,.42*sh*sh*shade);
  for(int k=0;k<16;k++){
    int i=k<8?k*2+1:(k-8)*2; bool inner=k>=8; float v=open[i];
    float an=float(i)/16.*TAU-TAU*.25; vec2 d=vec2(cos(an),sin(an)), t=vec2(-d.y,d.x);
    float len=R*(inner?.80:1.)*mix(.50,1.,v), l=dot(q,d)/len, w=dot(q,t)/len;
    if(l<-.02||l>1.03) continue;
    float prof=(inner?.27:.25)*pow(max(0.,sin(3.14159*pow(clamp(l,0.,1.),.78))),.72)*(1.-.12*l);
    float e=(prof-abs(w))*len, a=smoothstep(-.6*px,.7*px,e); if(a<=0.) continue;
    float s=w/max(prof,.001);
    vec3 base=mix(vec3(1.,.97,.93),vec3(.97,.42,.62),smoothstep(.18,1.02,l)); base=mix(base,vec3(.86,.20,.47),smoothstep(.80,1.02,l)*.75);
    base=mix(vec3(.62,.78,.52)*mix(.8,1.1,l),base,smoothstep(.04,.6,v));
    float lit=.80+.26*dot(normalize(d+t*s*.9),L)-.10*s*s+.10*l; base*=lit;
    base-=.05*smoothstep(.5,1.,abs(fract(s*4.)-.5)*2.)*l*v;                      // fine veins
    base+=.22*smoothstep(1.6*px/len*3.,0.,abs(abs(w)-prof))*step(0.,dot(t*sign(s),L)); // lit edge
    vec4 c=vec4(base,1.)*a*mix(.80,1.,v); float drop=smoothstep(7.*px+R*.05,0.,-e)*0.;
    o=c+o*(1.-c.a); o.rgb*=1.-drop;
  }
  float c0=length(q)/R; float pod=smoothstep(.155,.145,c0); float sta=smoothstep(.27,.17,c0)*(.55+.45*sin(atan(q.y,q.x)*46.))*step(c0,.27);
  o=mix(o,vec4(.98,.80,.32,1.),sta*.9); vec3 pc=mix(vec3(.80,.84,.34),vec3(.50,.62,.20),smoothstep(-.12,.12,dot(q/R,-L)));
  float g=length(fract(q/R*17.+.5)-.5); pc*=.82+.30*smoothstep(.20,.32,g); o=mix(o,vec4(pc,1.),pod);
  return o;
}`;

// ---------- leaf and water ----------
const SCENE = COMMON + `
in vec2 p; out vec4 o; uniform vec2 R; uniform vec3 lf; uniform vec2 L; uniform vec3 deep,base,lit,vein,wa,wb,glint; uniform float glow,stars,wide,px; uniform vec4 text; uniform int ground;
// signed distance inside the leaf's wavy rim, in pixels
float rim(vec2 q,float r,float s){float a=atan(q.y,q.x)+s;return r*(1.+.016*sin(a*11.+s*3.)+.010*sin(a*23.+1.7)+.022*sin(a*3.+s))-length(q);}
vec4 leaf(vec2 q,float r,float s,float far){
  float d=rim(q,r,s); if(d<-2.) return vec4(0.); float rr=length(q)/r, a=atan(q.y,q.x)+s, n=22.; vec2 e=q/max(length(q),.001), t=vec2(-e.y,e.x);
  float u=a*n/TAU+.10*sin(rr*5.+a*4.)*rr, id=floor(u+.5), seed=h1(mod(id,n)+s*7.), f=u-id, arc=TAU/n*rr*r;
  float rf=.46+.16*seed, sp=max(0.,rr-rf), f1=abs(f)-sp*.62, rf2=.80+.08*h1(seed*9.), sp2=max(0.,rr-rf2), f2=abs(f1)-sp2*.55;
  float v=(rr<rf?abs(f):rr<rf2?abs(f1):abs(f2))*arc, wd=mix(3.0,.75,smoothstep(0.,1.,rr))*max(r/460.,.6);
  float ridge=exp(-pow(v/wd,2.)), halo=exp(-v/(wd*5.));
  float bl=smoothstep(rf-.06,rf+.22,rr)*(1.-pow(abs(2.*f),3.)), slope=sin(TAU*f)*(1.-.4*bl)+.5*bl*sin(TAU*f1*1.6);
  float side=dot(L,t)*slope*smoothstep(.02,.35,rr);
  float cell=ns(vec2(a*70.,rr*46.))*.6+ns(vec2(a*150.,rr*110.))*.4, soft=fbm(q/r*3.2+s*9.);
  float sun=exp(-pow(length(q/r-L*.62)/.80,2.));
  vec3 c=mix(deep,base,clamp(.52+.40*side+.36*(soft-.5)+.08*(cell-.5),0.,1.));
  c=mix(c,vein,ridge*.40+halo*.06); c+=lit*sun*glow*(.55+.45*side+.12*cell);
  c=mix(c,vein*1.05,smoothstep(.050,.012,rr)*.9); c*=1.-.25*smoothstep(.09,.05,rr)*smoothstep(.02,.05,rr);
  float edge=smoothstep(r*.05,0.,d); c=mix(c,mix(vein,lit,.35),edge*(.30+.35*max(0.,dot(e,L)))); c=mix(c,vec3(.55,.27,.24)*(.4+glow),smoothstep(2.6*px+1.2,0.,d)*.75);
  c*=mix(1.,.78,far);
  return vec4(c,1.)*smoothstep(-.6*px,.6*px,d);
}
void main(){
  float y=p.y/R.y; vec3 c=mix(wa,wb,smoothstep(0.,1.,y)); vec2 w=p/260.;
  float rip=fbm(vec2(w.x*1.4,w.y*4.2)+fbm(w*1.3)*1.4); c=mix(c,mix(wa,wb,.5+1.6*(rip-.5)),.55); c+=glint*pow(smoothstep(.55,.92,rip),2.)*.16*(glow+.3);
  vec2 st=floor(p/3.); c+=glint*stars*step(.9975,h2(st))*smoothstep(.45,.2,length(fract(p/3.)-.5))*.8;
  if(ground==0){
  vec2 q=p-lf.xy; float r=lf.z;
  // smaller leaves floating around the first
  vec4 k;
  for(int i=0;i<4;i++){ vec3 g=i==0?vec3(-1.30,.62,.52):i==1?vec3(1.34,-.58,.60):i==2?vec3(1.52,.78,.36):vec3(-1.62,-.62,.34);
    vec2 z=q-g.xy*r*vec2(mix(.86,1.,wide),mix(1.45,1.,wide)); float gr=g.z*r; float s=rim(z+L*gr*.07,gr,float(i)*1.7+.6); c*=1.-.50*smoothstep(-gr*.14,gr*.05,s); k=leaf(z,gr,float(i)*1.7+.6,1.); c=mix(c,k.rgb/max(k.a,.001),k.a); }
  float s=rim(q+L*r*.055,r,.35); c*=1.-.62*smoothstep(-r*.11,r*.03,s); k=leaf(q,r,.35,0.); c=mix(c,k.rgb/max(k.a,.001),k.a);
  } else if(ground==1){                                                        // still water, seen from above
    float f=fbm(w*1.1+fbm(w*.7)*1.8), n1=ns(w*2.6+f*3.), n2=ns(w*2.3-f*2.6+9.), net=pow(1.-abs(n1-n2),9.);
    c=mix(deep,base,.30+.85*(f-.18)+.25*(1.-y)); c+=lit*net*.20*(glow+.15); c+=lit*exp(-pow(length((p-R*vec2(.5+.34*L.x,.16))/R.y)/.42,2.))*glow*.22;
  } else if(ground==2){                                                        // folded cloth
    vec2 k=p/R.y; float wv=fbm(k*2.1+3.)*1.9, t=dot(k,vec2(.86,.51))*13.+wv*3.4, e=dot(k,vec2(.72,.69))*31.+wv*5.;
    float h=sin(t)*.72+sin(e)*.20*smoothstep(-.4,.9,sin(t*.5+wv)), sl=cos(t)*.78+cos(e)*.24;
    c=mix(deep,base,clamp(.52+.30*h+.26*sl*(L.x*.6+.5),0.,1.)); c=mix(c,lit,pow(clamp(.5+.34*h+.30*sl,0.,1.),5.)*(.16+.42*glow)); c*=.965+.035*sin(p.x*2.1)*sin(p.y*2.1);
  } else if(ground==3){                                                        // the sky before the first round
    c=mix(deep,base,smoothstep(.0,1.15,y+.25*(fbm(w*.55)-.5))); float mw=dot(p/R.y-vec2(.25,.42),normalize(vec2(.55,-.83))); c+=vein*exp(-mw*mw*26.)*(.10+.30*fbm(w*1.6))*.55;
    for(int i=0;i<3;i++){ float z=i==0?9.:i==1?17.:38.; vec2 g=floor(p/z), f=fract(p/z)-.5; float n=h2(g+float(i)*31.); vec2 of=vec2(h2(g+7.),h2(g+19.))-.5; float d=length(f-of*.7)*z; c+=glint*step(i==0?.86:.955,n)*smoothstep(i==2?1.5:.95,0.,d)*(i==2?1.:.55*n)*.9; }
  } else if(ground==4){                                                        // clouds in the first light
    vec2 k=vec2(p.x/R.y*1.5,y*2.3); float f=fbm(k*1.7+fbm(k*2.6)*.9+4.), f2=fbm((k+L*.07)*1.7+fbm((k+L*.07)*2.6)*.9+4.); float cl=smoothstep(.36,.70,f+.16*(y-.4));
    c=mix(deep,base,smoothstep(-.1,1.,y)); vec3 cc=mix(mix(base,vein,.45),mix(vein,lit,.35),clamp(.5+(f-f2)*5.,0.,1.)); c=mix(c,cc,cl*.58); c+=lit*pow(smoothstep(.55,1.15,y),2.)*.28*glow;
  } else c=mix(base,deep,smoothstep(-.15,1.1,length((p-R*vec2(.5,.36))/max(R.x,R.y))*1.5));   // plain
  // calmer and darker where words go
  vec2 tz=abs(p-text.xy)/max(text.zw,vec2(1.)); float z=pow(pow(tz.x,4.)+pow(tz.y,4.),.25); c=mix(c,deep*.96,.68*smoothstep(1.12,.66,z));
  c+=(h2(p*1.7)-.5)/200.; o=vec4(c,1.);
}`;

const BLIT = COMMON + `
in vec2 p; out vec4 o; uniform vec2 R; uniform sampler2D S; uniform float veil; uniform vec4 wash;
void main(){ vec2 u=p/R; vec3 c=texture(S,u).rgb;
  if(veil>.001){ vec3 b=vec3(0.); float s=0.; for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++){ float w=1./(1.+float(i*i+j*j)); b+=textureLod(S,u+vec2(float(i),float(j))*19./R,4.6).rgb*w; s+=w; } c=mix(c,b/s,min(1.,veil*1.4)); c=mix(c,wash.rgb,wash.a*veil); }
  o=vec4(c+(h2(p*1.31)-.5)/255.,1.); }`;

// ---------- the mala: beads, the main bead with its tassel, and the ring that marks one ----------
const BEADV = `#version 300 es
in vec2 a; in vec4 d; in vec4 e; out vec2 q; flat out vec4 D; flat out vec4 E; flat out float id; uniform vec2 R;
void main(){ q=a*(e.w>.5?2.1:2.02); D=d; E=e; id=float(gl_InstanceID); vec2 p=d.xy+q*max(d.z,.01); gl_Position=vec4(p.x/R.x*2.-1.,1.-p.y/R.y*2.,0.,1.); }`;
const BEAD = COMMON + `
in vec2 q; flat in vec4 D; flat in vec4 E; flat in float id; out vec4 o; uniform vec2 R,L; uniform vec3 glint; uniform float glow,px,al;
// E: how far counted (0-1), the way the thread runs, kept by the reader, kind (0 bead, 1 main bead, 2 ring)
vec3 wood(vec2 z,float l,vec2 T,float seed,float done,float hole){
  vec2 u=vec2(dot(z,T),dot(z,vec2(-T.y,T.x))); float h=sqrt(max(0.,1.-min(l*l,1.))); vec3 n=vec3(z/max(1.,l),h), S=normalize(vec3(L*.80,.66));
  float g=fbm(vec2(u.x*1.3+seed*31.,u.y*4.6/(.45+.55*h)+seed*17.)), g2=ns(vec2(u.x*3.+seed*9.,u.y*17.+seed*5.));
  vec3 plain=mix(vec3(.70,.49,.32),vec3(.40,.245,.145),g*.8+g2*.25), gold=mix(vec3(1.,.77,.38),vec3(.86,.47,.13),g*.75+g2*.2), b=mix(plain,gold,done);
  float df=max(0.,dot(n,S)), sp=pow(max(0.,dot(reflect(-S,n),vec3(0.,0.,1.))),mix(13.,34.,done));
  b*=(.40+.95*df)*mix(.98,1.,clamp(glow*1.8,0.,1.))+.20*done; b+=plain*pow(1.-h,2.)*.55*max(0.,dot(n.xy,L))*(1.-done); b+=mix(vec3(1.),glint,.4)*sp*mix(.24,.72,done); b+=vec3(.16,.13,.09)*pow(1.-h,3.)*max(0.,-dot(n.xy,L));
  return b*(1.-hole*.55*smoothstep(.70,1.,abs(u.x)));
}
void main(){
  float r=D.z, aa=1.2*px/r; vec4 c=vec4(0.);
  if(E.w>1.5){ float l=length(q), e=abs(l-1.); c=vec4(1.,.86,.50,1.)*smoothstep(.11+aa,.11-aa,e)*E.x; vec4 g=vec4(1.,.80,.40,0.)*exp(-e*5.)*.30*E.x; o=(c+g*(1.-c.a))*al; return; }
  if(E.w>.5){                                                                    // main bead: q=1 is far larger than the bead, to leave room for the tassel
    float k=.60, y=q.y, w=mix(.09,.40,smoothstep(.80,1.55,y))*(1.+.05*sin(y*9.)), x=q.x/max(w,.01), end=1.86+.11*ns(vec2(q.x*26.,3.));
    float tas=smoothstep(1.+aa/w,1.-aa/w,abs(x))*step(.70,y)*smoothstep(end+aa,end-aa,y), st=.5+.5*sin(q.x/max(w,.01)*17.+sin(y*3.)*.6);
    vec2 sq=q+L*.16; float sw=mix(.12,.44,smoothstep(.80,1.55,sq.y)); float sh=max(smoothstep(1.02,.42,length(sq))*.55,smoothstep(1.35,.6,abs(sq.x)/sw)*step(.6,sq.y)*smoothstep(2.05,1.7,sq.y)*.42); c=vec4(0.,.015,.01,1.)*sh;
    vec3 tc=mix(vec3(.46,.035,.10),vec3(.90,.16,.26),st*(.62+.38*(.5-.5*x*sign(L.x)*-1.)))*mix(.62,1.,clamp(glow*1.9,0.,1.)); tc*=1.-.30*smoothstep(1.2,.72,y); c=mix(c,vec4(tc,1.),tas);
    float kn=smoothstep(.17+aa,.17-aa,abs(q.x))*smoothstep(.05,.08,y-.52)*smoothstep(.92+aa,.92-aa,y); vec3 kc=mix(vec3(.62,.38,.10),vec3(1.,.85,.48),.5+.5*sin(y*60.))*(1.-.45*pow(abs(q.x)/.17,2.)); c=mix(c,vec4(kc,1.),kn);
    vec2 z=q/k; float l=length(z), a=smoothstep(1.+aa/k,1.-aa/k,l); c=mix(c,vec4(wood(z,l,vec2(1.,0.),3.7,.30+.70*E.x,.4),1.),a); o=c*al*step(.01,r); return; }
  vec2 T=vec2(cos(E.y),sin(E.y)), u=vec2(dot(q,T)*1.05,dot(q,vec2(-T.y,T.x))); float l=length(u), a=smoothstep(1.+aa,1.-aa,l);
  c=vec4(0.,.015,.01,1.)*smoothstep(1.62,.62,length(q+L*.40))*.55; if(a<=0.){ o=c*al*step(.01,r); return; } vec3 b=wood(q*min(1.,1./max(l,.001)*l),l,T,h1(id*1.7+.3),E.x,1.); b=mix(b,vec3(.95,.34,.56)*(.5+.7*b.r),.72*E.z);
  c=mix(c,vec4(b,1.),a); o=c*al*step(.01,r); }`;
// the thread: a ribbon along the whole loop, with its own soft shadow
const THREADV = `#version 300 es
in vec3 a; out float s; uniform vec2 R; void main(){ s=a.z; gl_Position=vec4(a.x/R.x*2.-1.,1.-a.y/R.y*2.,0.,1.); }`;
const THREAD = COMMON + `
in float s; out vec4 o; uniform float glow,al; void main(){ float e=abs(s), a=smoothstep(.36,.22,e); vec4 c=vec4(0.,.015,.01,1.)*(1.-e)*.42; c=mix(c,vec4(mix(vec3(.55,.14,.12),vec3(.86,.34,.24),clamp(.5-s*1.6,0.,1.))*mix(.6,1.,clamp(glow*1.9,0.,1.)),1.),a); o=c*al; }`;

// ---------- glass ----------
const QUADV = `#version 300 es
in vec2 a; out vec2 q; uniform vec2 R; uniform vec4 box; uniform float pad;
void main(){ q=a*(box.zw+pad); vec2 p=box.xy+q; gl_Position=vec4(p.x/R.x*2.-1.,1.-p.y/R.y*2.,0.,1.); }`;
const GLASS = COMMON + `
in vec2 q; out vec4 o; uniform vec2 R,L; uniform vec4 box,tint; uniform float rad,px,al,veil; uniform vec4 wash; uniform sampler2D S; uniform vec3 glint;
float sd(vec2 p){ vec2 d=abs(p)-box.zw+rad; return length(max(d,0.))+min(max(d.x,d.y),0.)-rad; }
void main(){
  float s=sd(q), a=smoothstep(.7*px,-.7*px,s), sh=exp(-max(0.,sd(q-vec2(0.,7.)))/13.)*.30; vec4 c=vec4(0.,.02,.02,1.)*sh*(1.-a);
  if(a>0.){ vec2 g=normalize(vec2(sd(q+vec2(1,0))-sd(q-vec2(1,0)),sd(q+vec2(0,1))-sd(q-vec2(0,1)))+1e-5);
    float band=min(20.,min(box.z,box.w)*.72), t=clamp(-s/band,0.,1.), k=pow(1.-t,2.4)*band*1.55; vec2 P=box.xy+q;
    float lod=mix(1.2,3.6,smoothstep(0.,.8,t)); vec3 b=vec3(0.); for(int i=0;i<5;i++){ vec2 j=(i==0?vec2(0):i==1?vec2(1,1):i==2?vec2(-1,1):i==3?vec2(1,-1):vec2(-1,-1))*5.*t; b+=vec3(textureLod(S,(P-g*k*1.10+j)/R,lod).r,textureLod(S,(P-g*k+j)/R,lod).g,textureLod(S,(P-g*k*.90+j)/R,lod).b); } b/=5.;
    b=mix(b,wash.rgb,wash.a*veil); b=b*1.16+.035; b=mix(b,tint.rgb*(.92+.16*(-q.y/box.w)*.5+.08),tint.a); b*=min(1.,.335/max(.01,dot(b,vec3(.30,.59,.11)))); // never so bright that the white words on it are lost
   
    float f=dot(g,L), e=smoothstep(-2.6,-.4,s)*smoothstep(.6,-.4,s); b+=(vec3(.75)+glint*.25)*e*(.16+.84*pow(abs(f),1.6))*(f>0.?1.:.62);
    b+=.16*pow(1.-t,3.)*max(0.,f); b-=.10*pow(1.-t,2.)*max(0.,-f); vec4 m=vec4(b,1.)*a; c=m+c*(1.-m.a); }
  o=c*al; }`;

// ---------- numerals: water lying in the shape of the count ----------
const NUM = COMMON + `
in vec2 q; out vec4 o; uniform vec2 R,L; uniform vec4 box; uniform float mixv,px,al; uniform sampler2D S,A,B; uniform vec3 glint;
float m(vec2 u,float l){ return mix(textureLod(A,u,l).r,textureLod(B,u,l).r,mixv); }
void main(){
  vec2 u=q/box.zw*.5+.5; vec2 e=1./box.zw*.5; float w=sin(3.14159*mixv), sharp=m(u,0.), fl=m(u,2.6);
  float a=mix(sharp,smoothstep(.36,.60,fl),smoothstep(0.,.5,w)), sh=m(u+L*9.*e,4.6);
  float h=0.; vec2 g=vec2(0.); for(int i=0;i<3;i++){ float l=2.+float(i)*.9, s=2.5+float(i)*2.5; g+=vec2(m(u+vec2(s,0)*e,l)-m(u-vec2(s,0)*e,l),m(u+vec2(0,s)*e,l)-m(u-vec2(0,s)*e,l)); }
  g*=.62; float gl=min(1.,length(g)); vec2 P=box.xy+q; vec3 b=textureLod(S,(P+g*26.)/R,1.4).rgb;
  float f=dot(-g,L), core=smoothstep(.62,.0,gl); vec3 c=mix(b*1.45+.10,vec3(1.),.42+.46*core); c+=.40*max(0.,f)*glint; c*=1.-.12*max(0.,-f);
  float line=smoothstep(.06,.45,a)*smoothstep(.995,.55,a); c=mix(c,vec3(1.),line*(f>0.?.9:.45));
  vec4 k=vec4(0.,.03,.02,1.)*sh*.50*(1.-a); k+=vec4(c,1.)*a; o=k*al; }`;
const LOTUSF = COMMON + `
in vec2 q; out vec4 o; uniform vec2 L; uniform vec4 box; uniform float open[16]; uniform float px,al,glow,shade;
${LOTUS}
void main(){ float op[16]; for(int i=0;i<16;i++) op[i]=open[i]; vec4 c=lotus(q,box.z,op,L,px,shade); c.rgb*=mix(.74,1.,clamp(glow+.35,0.,1.)); o=c*al; }`;

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

// petals open in a balanced order, the inner ring first, so the flower always looks whole
export const OPENS = [0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15];

export class Leaf {
  constructor(canvas) {
    this.c = canvas;
    this.beads = new Float32Array(112 * 8);
    this.nBeads = 0;
    this.newThread = null; this.nThread = 0; this.threadA = 0; // the thread is sent again only when the loop moves
    this.ground = 0;
    this.glass = [];
    this.num = { on: false, box: [0, 0, 1, 1], mix: 1, alpha: 1 };
    this.veil = 0;
    this.wash = [0, 0, 0, 0];
    this.leafAt = [0, 0, 100];
    this.textAt = [0, 0, 1, 1];
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.ok = false; });
    canvas.addEventListener('webglcontextrestored', () => { this.setup(); this.onrestore?.(); });
    this.setup();
  }
  setup() {
    const g = (this.g = this.c.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' }));
    this.ok = !!g;
    if (!g) return;
    const sh = (t, s) => { const x = g.createShader(t); g.shaderSource(x, s); g.compileShader(x); return x; };
    const prog = (v, f, attr = {}) => {
      const p = g.createProgram(), a = sh(g.VERTEX_SHADER, v), b = sh(g.FRAGMENT_SHADER, f);
      g.attachShader(p, a); g.attachShader(p, b);
      for (const [n, i] of Object.entries({ a: 0, ...attr })) g.bindAttribLocation(p, i, n);
      g.linkProgram(p);
      if (!g.getProgramParameter(p, g.LINK_STATUS)) { if (!g.isContextLost()) console.error('leaf:', g.getShaderInfoLog(a) || g.getShaderInfoLog(b) || g.getProgramInfoLog(p)); this.ok = false; return null; }
      const u = {};
      for (let i = 0, n = g.getProgramParameter(p, g.ACTIVE_UNIFORMS); i < n; i++) { const x = g.getActiveUniform(p, i), k = x.name.replace('[0]', ''); u[k] = g.getUniformLocation(p, x.name); }
      return { p, u };
    };
    this.P = { scene: prog(VERT, SCENE), blit: prog(VERT, BLIT), bead: prog(BEADV, BEAD, { d: 1, e: 2 }), thread: prog(THREADV, THREAD), glass: prog(QUADV, GLASS), num: prog(QUADV, NUM), lotus: prog(QUADV, LOTUSF) };
    if (!this.ok) return;
    this.vao = g.createVertexArray(); g.bindVertexArray(this.vao);
    const q = g.createBuffer(); g.bindBuffer(g.ARRAY_BUFFER, q); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), g.STATIC_DRAW); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
    this.inst = g.createBuffer(); g.bindBuffer(g.ARRAY_BUFFER, this.inst); g.bufferData(g.ARRAY_BUFFER, this.beads.byteLength, g.DYNAMIC_DRAW);
    for (const [i, off] of [[1, 0], [2, 16]]) { g.enableVertexAttribArray(i); g.vertexAttribPointer(i, 4, g.FLOAT, false, 32, off); g.vertexAttribDivisor(i, 1); }
    this.vaoT = g.createVertexArray(); g.bindVertexArray(this.vaoT); this.line = g.createBuffer(); g.bindBuffer(g.ARRAY_BUFFER, this.line); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 3, g.FLOAT, false, 0, 0); g.bindVertexArray(this.vao); this.nThread = 0;
    const tex = (min) => { const t = g.createTexture(); g.bindTexture(g.TEXTURE_2D, t); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, min); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR); return t; };
    this.scene = tex(g.LINEAR_MIPMAP_LINEAR); this.nA = tex(g.LINEAR_MIPMAP_LINEAR); this.nB = tex(g.LINEAR_MIPMAP_LINEAR);
    for (const t of [this.nA, this.nB]) { g.bindTexture(g.TEXTURE_2D, t); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, 1, 1, 0, g.RGBA, g.UNSIGNED_BYTE, new Uint8Array(4)); g.generateMipmap(g.TEXTURE_2D); }
    this.fb = g.createFramebuffer();
    g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA); g.disable(g.DEPTH_TEST);
    this.stale = true; this.shown = null;
    if (this.w) this.size(this.w, this.h, true);
  }
  size(w, h, force) {
    const dpr = Math.min(this.most ||= 2, window.devicePixelRatio || 1, 2600 / Math.max(w, h));
    if (!force && this.w === w && this.h === h && this.dpr === dpr) return;
    Object.assign(this, { w, h, dpr, stale: true });
    this.c.width = Math.round(w * dpr); this.c.height = Math.round(h * dpr);
    if (!this.ok) return;
    const g = this.g; g.bindTexture(g.TEXTURE_2D, this.scene); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, this.c.width, this.c.height, 0, g.RGBA, g.UNSIGNED_BYTE, null);
  }
  light(sky, hour = sky) { this.sky = sky; this.hour = hour; this.stale = true; }

  use(k) { const P = this.P[k], g = this.g, u = P.u, s = this.sky; g.useProgram(P.p); g.uniform2f(u.R, this.w, this.h); if (u.L) g.uniform2f(u.L, s.L[0], s.L[1]); if (u.px) g.uniform1f(u.px, 1 / this.dpr); if (u.glint) g.uniform3fv(u.glint, s.glint); if (u.glow) g.uniform1f(u.glow, s.glow); if (u.S) g.uniform1i(u.S, 0); return u; }
  paint() { // the leaf itself: only when the light or the layout changed
    const g = this.g, s = this.sky;
    g.bindFramebuffer(g.FRAMEBUFFER, this.fb); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, this.scene, 0);
    g.viewport(0, 0, this.c.width, this.c.height);
    this.ink(this.ground, this.leafAt, this.textAt, this.w / this.h > 1.05 ? 1 : 0);
    g.bindFramebuffer(g.FRAMEBUFFER, null); g.bindTexture(g.TEXTURE_2D, this.scene); g.generateMipmap(g.TEXTURE_2D);
    this.stale = false;
  }

  ink(ground, leafAt, textAt, wide) {
    const g = this.g, s = this.sky, u = this.use('scene');
    for (const k of ['deep', 'base', 'lit', 'vein', 'wa', 'wb']) g.uniform3fv(u[k], s[k]);
    // the picture is stored top row first, so every later lookup is simply position / size
    g.uniform1f(u.store, 1); g.uniform1i(u.ground, ground); g.uniform1f(u.stars, s.stars); g.uniform3fv(u.lf, leafAt); g.uniform4fv(u.text, textAt); g.uniform1f(u.wide, wide);
    g.disable(g.BLEND); g.drawArrays(g.TRIANGLE_STRIP, 0, 4); g.enable(g.BLEND);
  }

  // The count as a picture of its text; the shader turns it into water.
  number(text, font, w, h, spacing = 0) {
    const key = `${text}|${font}|${w | 0}|${h | 0}`;
    if (!this.ok || this.shown === key || w < 2) return false;
    const c = (this.nc ||= document.createElement('canvas')), k = this.dpr, x = c.getContext('2d', { willReadFrequently: false });
    c.width = Math.ceil(w * k); c.height = Math.ceil(h * k);
    x.scale(k, k); x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'alphabetic'; x.font = font; if ('letterSpacing' in x) x.letterSpacing = spacing + 'px';
    const m = x.measureText(text), up = m.actualBoundingBoxAscent, dn = m.actualBoundingBoxDescent; x.fillText(text, w / 2 + spacing / 2, h / 2 + (up - dn) / 2);
    const g = this.g, t = this.nA; this.nA = this.nB; this.nB = t;
    g.bindTexture(g.TEXTURE_2D, t); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, c); g.generateMipmap(g.TEXTURE_2D);
    const first = !this.shown; this.shown = key;
    return !first;
  }

  draw() {
    if (!this.ok || !this.sky || !this.w) return;
    const g = this.g; g.bindVertexArray(this.vao); g.activeTexture(g.TEXTURE0);
    if (this.stale) this.paint();
    g.viewport(0, 0, this.c.width, this.c.height); g.bindTexture(g.TEXTURE_2D, this.scene);
    let u = this.use('blit'); g.uniform1f(u.store, 0); g.uniform1f(u.veil, this.veil); g.uniform4fv(u.wash, this.wash); g.disable(g.BLEND); g.drawArrays(g.TRIANGLE_STRIP, 0, 4); g.enable(g.BLEND);
    if (this.veil < 0.98) {
      const out = 1 - this.veil;
      if (this.nBeads) {
        if (this.newThread) { g.bindBuffer(g.ARRAY_BUFFER, this.line); g.bufferData(g.ARRAY_BUFFER, this.newThread, g.DYNAMIC_DRAW); this.nThread = this.newThread.length / 3; this.newThread = null; }
        if (this.nThread) { u = this.use('thread'); g.uniform1f(u.al, out * this.threadA); g.bindVertexArray(this.vaoT); g.drawArrays(g.TRIANGLE_STRIP, 0, this.nThread); g.bindVertexArray(this.vao); }
        u = this.use('bead'); g.uniform1f(u.al, out); g.bindBuffer(g.ARRAY_BUFFER, this.inst); g.bufferSubData(g.ARRAY_BUFFER, 0, this.beads, 0, this.nBeads * 8); g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, this.nBeads);
      }
      if (this.num.on && this.shown) {
        u = this.use('num'); g.uniform4fv(u.box, this.num.box); g.uniform1f(u.pad, 0); g.uniform1f(u.mixv, this.num.mix); g.uniform1f(u.al, out * this.num.alpha); g.uniform1i(u.A, 1); g.uniform1i(u.B, 2);
        g.activeTexture(g.TEXTURE1); g.bindTexture(g.TEXTURE_2D, this.nA); g.activeTexture(g.TEXTURE2); g.bindTexture(g.TEXTURE_2D, this.nB); g.activeTexture(g.TEXTURE0); g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
      }
    }
    if (this.glass.length) {
      u = this.use('glass'); g.uniform1f(u.pad, 34); g.uniform4fv(u.wash, this.wash); g.uniform1f(u.veil, this.veil);
      for (const e of this.glass) { g.uniform4fv(u.box, e.box); g.uniform1f(u.rad, e.rad); g.uniform4fv(u.tint, e.tint); g.uniform1f(u.al, e.al); g.drawArrays(g.TRIANGLE_STRIP, 0, 4); }
    }
  }

  // A small picture of one ground, for choosing between them.
  groundStill(name, w, h) {
    if (!this.ok) return null;
    const g = this.g, k = Math.min(2, this.dpr), W = Math.round(w * k), H = Math.round(h * k), keep = [this.w, this.h, this.dpr, this.sky], see = 3.1;
    const t = g.createTexture(); g.bindTexture(g.TEXTURE_2D, t); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, W, H, 0, g.RGBA, g.UNSIGNED_BYTE, null); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
    const fb = g.createFramebuffer(); g.bindFramebuffer(g.FRAMEBUFFER, fb); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t, 0); g.bindVertexArray(this.vao); g.viewport(0, 0, W, H);
    Object.assign(this, { w: w * see, h: h * see, dpr: k / see, sky: onGround(name, this.hour || this.sky) });
    const R = [this.w, this.h]; this.ink(Object.keys(GROUNDS).indexOf(name), [R[0] / 2, R[1] * 0.52, R[1] * 0.44], [-9e3, -9e3, 1, 1], 1);
    [this.w, this.h, this.dpr, this.sky] = keep;
    const px = new Uint8ClampedArray(W * H * 4); g.readPixels(0, 0, W, H, g.RGBA, g.UNSIGNED_BYTE, px); g.bindFramebuffer(g.FRAMEBUFFER, null); g.deleteFramebuffer(fb); g.deleteTexture(t);
    const c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').putImageData(new ImageData(px, W, H), 0, 0);
    return c;
  }
  // A still of the lotus with n petals open, for the pages.
  lotusStill(n, css) {
    if (!this.ok) return null;
    const g = this.g, s = Math.min(this.c.width, this.c.height, Math.round(css * this.dpr)), k = s / this.dpr, keep = [this.w, this.h];
    const t = g.createTexture(); g.bindTexture(g.TEXTURE_2D, t); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, s, s, 0, g.RGBA, g.UNSIGNED_BYTE, null); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
    const fb = g.createFramebuffer(); g.bindFramebuffer(g.FRAMEBUFFER, fb); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t, 0);
    g.bindVertexArray(this.vao); g.viewport(0, 0, s, s); g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT);
    this.w = this.h = k; const u = this.use('lotus'); [this.w, this.h] = keep;
    g.uniform4f(u.box, k / 2, k / 2, k * 0.42, k * 0.42); g.uniform1f(u.pad, k * 0.08); g.uniform1fv(u.open, Float32Array.from({ length: 16 }, (_, i) => (OPENS.indexOf(i) < n ? 1 : 0))); g.uniform1f(u.shade, 0.25); g.uniform1f(u.al, 1); g.uniform1f(u.glow, 0.9); g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
    const px = new Uint8Array(s * s * 4); g.readPixels(0, 0, s, s, g.RGBA, g.UNSIGNED_BYTE, px);
    g.bindFramebuffer(g.FRAMEBUFFER, null); g.deleteFramebuffer(fb); g.deleteTexture(t);
    const c = document.createElement('canvas'); c.width = c.height = s; const im = new ImageData(s, s);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { const a = ((s - 1 - y) * s + x) * 4, b = (y * s + x) * 4, al = px[a + 3]; for (let i = 0; i < 3; i++) im.data[b + i] = al ? Math.min(255, (px[a + i] * 255) / al) : 0; im.data[b + 3] = al; }
    c.getContext('2d').putImageData(im, 0, 0);
    return c;
  }
}

// ---------- the light of the hour ----------
const SKY = {
  night: { deep: '#03120f', base: '#0a2c26', lit: '#3d7d74', vein: '#5b9a8a', wa: '#020812', wb: '#0b2036', glint: '#cfe0ff', glow: 0.22, stars: 1 },
  brahma: { deep: '#05181c', base: '#0f3a3f', lit: '#5a86a8', vein: '#7ab8b4', wa: '#0b1534', wb: '#4a4a86', glint: '#d8d2ff', glow: 0.34, stars: 0.7 },
  dawn: { deep: '#0a2a22', base: '#1d5945', lit: '#e89a92', vein: '#aedbb4', wa: '#5a5a92', wb: '#f0a899', glint: '#ffdccd', glow: 0.5, stars: 0 },
  day: { deep: '#0a3420', base: '#1c6a3c', lit: '#a4d672', vein: '#c0e69a', wa: '#2a7f9e', wb: '#a5dbe2', glint: '#ffffff', glow: 0.52, stars: 0 },
  dusk: { deep: '#172a14', base: '#3b5a22', lit: '#f2a13e', vein: '#ded583', wa: '#553066', wb: '#f28d4c', glint: '#ffdf9f', glow: 0.52, stars: 0 },
};
// What the mala lies on. Each ground has its own colours, by day and by night; the leaf takes the hour's.
export const GROUNDS = { leaf: 'Lotus leaf', water: 'Still water', cloth: 'Saffron cloth', stars: 'Night sky', clouds: 'Dawn clouds', plain: 'Plain' };
const PAINT = {
  water: [{ deep: '#042a38', base: '#14647a', lit: '#9fe3ea', vein: '#9fd8e0' }, { deep: '#010b14', base: '#072c3e', lit: '#4f93a8', vein: '#5c93a3' }],
  cloth: [{ deep: '#4a1503', base: '#b04a0c', lit: '#ffb257', vein: '#ffcf8f' }, { deep: '#1c0702', base: '#642407', lit: '#c8702a', vein: '#c98c52' }],
  stars: [{ deep: '#0a1440', base: '#3a3a86', lit: '#a9b2ff', vein: '#b9b4ff' }, { deep: '#03061a', base: '#141a48', lit: '#5a66b8', vein: '#6f6cc0' }],
  clouds: [{ deep: '#263d78', base: '#7d9ed8', lit: '#ffc9ae', vein: '#fff4ee' }, { deep: '#0a1130', base: '#2a3466', lit: '#8d6f97', vein: '#7d86b4' }],
  plain: [{ deep: '#0d3b2a', base: '#1f6b4a', lit: '#a4d672', vein: '#c0e69a' }, { deep: '#04120d', base: '#0c2f22', lit: '#3d7d74', vein: '#5b9a8a' }],
};
export function onGround(name, s) {
  const P = PAINT[name]; if (!P) return s;
  const t = Math.max(0, Math.min(1, (s.glow - 0.22) / 0.28)), o = { ...s, glow: Math.max(s.glow, 0.3) };
  for (const k of ['deep', 'base', 'lit', 'vein']) o[k] = mixHex(P[1][k], P[0][k], t);
  o.wa = o.deep; o.wb = o.base;
  return o;
}
export const HOURS = { auto: 'Follow the sun', brahma: 'Before dawn', dawn: 'Dawn', day: 'Day', dusk: 'Dusk', night: 'Night' };
const PLACES = { 'Asia/Kolkata': [12.97, 77.59], 'Asia/Calcutta': [12.97, 77.59], 'Asia/Qatar': [25.29, 51.53], 'Asia/Dubai': [25.2, 55.27], 'Asia/Singapore': [1.35, 103.82], 'Europe/London': [51.5, -0.13], 'America/New_York': [40.7, -74], 'America/Los_Angeles': [34, -118.2] };

// Sunrise and sunset as hours of the local clock (good to a few minutes, which is all a picture needs).
export function sunTimes(date = new Date(), zone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const off = -date.getTimezoneOffset() / 60, [lat, lon] = PLACES[zone] || [15, off * 15], day = Math.floor((date - new Date(date.getFullYear(), 0, 0)) / 864e5), rad = Math.PI / 180;
  const b = (360 / 365) * (day - 81) * rad, eq = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b), dec = 23.45 * Math.sin(b) * rad;
  const x = (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(dec)) / (Math.cos(lat * rad) * Math.cos(dec)), half = Math.acos(Math.max(-1, Math.min(1, x))) / rad / 15, noon = 12 + off - lon / 15 - eq / 60;
  return { rise: noon - half, set: noon + half };
}
const mixHex = (a, b, t) => rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t);
export function skyAt(choice = 'auto', now = new Date()) {
  const h = now.getHours() + now.getMinutes() / 60, { rise, set } = sunTimes(now);
  const keys = [[-9, 'night'], [rise - 1.7, 'night'], [rise - 1.5, 'brahma'], [rise - 0.8, 'brahma'], [rise - 0.15, 'dawn'], [rise + 0.7, 'dawn'], [rise + 1.7, 'day'], [set - 1.5, 'day'], [set - 0.5, 'dusk'], [set + 0.2, 'dusk'], [set + 1.1, 'night'], [40, 'night']];
  let a = 'day', b = 'day', t = 0, turn = Math.max(-0.2, Math.min(1.2, (h - rise) / (set - rise)));
  if (choice !== 'auto' && SKY[choice]) { a = b = choice; turn = { dawn: 0.1, day: 0.42, dusk: 0.92, brahma: 0.2, night: 0.7 }[choice]; } else for (let i = 0; i < keys.length - 1; i++) if (h >= keys[i][0] && h < keys[i + 1][0]) { a = keys[i][1]; b = keys[i + 1][1]; t = (h - keys[i][0]) / (keys[i + 1][0] - keys[i][0]); }
  const A = SKY[a], B = SKY[b], o = {}, an = -Math.PI * (0.80 - 0.55 * turn); // the light comes over the left shoulder at dawn and the right at dusk
  for (const k of ['deep', 'base', 'lit', 'vein', 'wa', 'wb', 'glint']) o[k] = mixHex(A[k], B[k], t);
  o.glow = A.glow + (B.glow - A.glow) * t; o.stars = A.stars + (B.stars - A.stars) * t; o.L = [Math.cos(an), Math.sin(an)];
  const m = (h - rise) * 60;
  o.name = choice !== 'auto' ? HOURS[choice] : m >= -96 && m < -48 ? 'Brahma-muhūrta' : m >= -48 && m < 25 ? 'Dawn' : m >= 25 && h < 12 ? 'Morning' : h >= 12 && h < set - 1.2 ? 'Afternoon' : h >= set - 1.2 && h < set + 0.7 ? 'Evening' : 'Night';
  o.dark = o.glow < 0.4;
  return o;
}
