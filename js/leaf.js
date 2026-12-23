// The picture behind the app: a lotus leaf on water, drops lying on it, and glass that bends what is under it.
// The leaf is painted once (and again when the light changes); after that a frame is that picture plus a few
// small quads. Nothing is drawn while nothing moves.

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
in vec2 p; out vec4 o; uniform vec2 R; uniform vec3 lf; uniform vec2 L; uniform vec3 deep,base,lit,vein,wa,wb,glint; uniform float glow,stars,wide,px; uniform vec4 text;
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
  vec2 q=p-lf.xy; float r=lf.z;
  // smaller leaves floating around the first
  vec4 k;
  for(int i=0;i<4;i++){ vec3 g=i==0?vec3(-1.30,.62,.52):i==1?vec3(1.34,-.58,.60):i==2?vec3(1.52,.78,.36):vec3(-1.62,-.62,.34);
    vec2 z=q-g.xy*r*vec2(mix(.86,1.,wide),mix(1.45,1.,wide)); float gr=g.z*r; float s=rim(z+L*gr*.07,gr,float(i)*1.7+.6); c*=1.-.50*smoothstep(-gr*.14,gr*.05,s); k=leaf(z,gr,float(i)*1.7+.6,1.); c=mix(c,k.rgb/max(k.a,.001),k.a); }
  float s=rim(q+L*r*.055,r,.35); c*=1.-.62*smoothstep(-r*.11,r*.03,s); k=leaf(q,r,.35,0.); c=mix(c,k.rgb/max(k.a,.001),k.a);
  // calmer and darker where words go
  vec2 tz=abs(p-text.xy)/max(text.zw,vec2(1.)); float z=pow(pow(tz.x,4.)+pow(tz.y,4.),.25); c=mix(c,deep*.96,.62*smoothstep(1.16,.40,z));
  c+=(h2(p*1.7)-.5)/200.; o=vec4(c,1.);
}`;

const BLIT = COMMON + `
in vec2 p; out vec4 o; uniform vec2 R; uniform sampler2D S; uniform float veil; uniform vec4 wash;
void main(){ vec2 u=p/R; vec3 c=texture(S,u).rgb;
  if(veil>.001){ vec3 b=vec3(0.); float s=0.; for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++){ float w=1./(1.+float(i*i+j*j)); b+=textureLod(S,u+vec2(float(i),float(j))*19./R,4.6).rgb*w; s+=w; } c=mix(c,b/s,min(1.,veil*1.4)); c=mix(c,wash.rgb,wash.a*veil); }
  o=vec4(c+(h2(p*1.31)-.5)/255.,1.); }`;

// ---------- drops ----------
const DROPV = `#version 300 es
in vec2 a; in vec4 d; in vec4 e; out vec2 q; flat out vec4 D; flat out vec4 E; uniform vec2 R;
void main(){ q=a*2.1; D=d; E=e; vec2 p=d.xy+q*max(d.z,.01); gl_Position=vec4(p.x/R.x*2.-1.,1.-p.y/R.y*2.,0.,1.); }`;
const DROP = COMMON + `
in vec2 q; flat in vec4 D; flat in vec4 E; out vec4 o; uniform vec2 R,L; uniform sampler2D S; uniform vec3 glint; uniform float glow,px;
void main(){
  float r=D.z, w=D.w; vec2 z=q; z.x*=1.+w; z.y*=1.-w; float l=length(z), aa=1.2*px/r, al=smoothstep(1.+aa,1.-aa,l);
  vec2 P=D.xy+q*r;
  float sh=smoothstep(1.75,.55,length(z+L*.42))*.46, ca=smoothstep(.62,0.,length(z+L*1.02))*.55*(.3+glow);           // shadow, and the light the drop focuses
  vec4 c=vec4(0.,.02,.02,1.)*sh*E.w; c.rgb+=glint*ca*.42*E.w;
  if(al>0.){ vec2 nn=z/max(1.,l); float h=sqrt(max(0.,1.-min(l*l,1.)));
    vec2 of=-nn*r*(.62+1.15*pow(min(l,1.),3.)); float lod=clamp(log2(max(r/14.,1.)),0.,3.);
    vec3 b=vec3(textureLod(S,(P+of*1.04)/R,lod).r,textureLod(S,(P+of)/R,lod).g,textureLod(S,(P+of*.95)/R,lod).b);
    float f=dot(nn,L); b=b*(1.12-.42*f*min(l,1.))+glint*(.10+.34*pow(max(0.,-f)*min(l,1.),2.)*(.4+glow));               // bright on the far side, where light gathers
    b=mix(b,E.rgb,.62*step(.001,E.r+E.g+E.b)*(.55+.45*min(l,1.)));
    b+=vec3(.9)*pow(smoothstep(.70,1.,l),3.)*(.12+.42*max(0.,f)); b*=1.-.38*smoothstep(.80,1.,l)*max(0.,-f*.2+.5)*(1.-max(0.,f));
    float sp=smoothstep(.30,.12,length((z-L*.50)*mat2(.8,.6,-.6,.8)*vec2(1.,1.7))), s2=smoothstep(.16,.05,length(z-L*.50+vec2(-L.y,L.x)*.34));
    b=mix(b,vec3(1.),clamp(sp*.96+s2*.7,0.,1.)); vec4 g=vec4(b,1.)*al*E.w; c=g+c*(1.-g.a); }
  o=c; }`;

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
    b=mix(b,wash.rgb,wash.a*veil); b=b*1.16+.035; b=mix(b,tint.rgb*(.92+.16*(-q.y/box.w)*.5+.08),tint.a);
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
    this.drops = new Float32Array(120 * 8);
    this.nDrops = 0;
    this.glass = [];
    this.num = { on: false, box: [0, 0, 1, 1], mix: 1, alpha: 1 };
    this.lotusBox = null;
    this.petals = new Float32Array(16);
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
    this.P = { scene: prog(VERT, SCENE), blit: prog(VERT, BLIT), drop: prog(DROPV, DROP, { d: 1, e: 2 }), glass: prog(QUADV, GLASS), num: prog(QUADV, NUM), lotus: prog(QUADV, LOTUSF) };
    if (!this.ok) return;
    this.vao = g.createVertexArray(); g.bindVertexArray(this.vao);
    const q = g.createBuffer(); g.bindBuffer(g.ARRAY_BUFFER, q); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), g.STATIC_DRAW); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
    this.inst = g.createBuffer(); g.bindBuffer(g.ARRAY_BUFFER, this.inst); g.bufferData(g.ARRAY_BUFFER, this.drops.byteLength, g.DYNAMIC_DRAW);
    for (const [i, off] of [[1, 0], [2, 16]]) { g.enableVertexAttribArray(i); g.vertexAttribPointer(i, 4, g.FLOAT, false, 32, off); g.vertexAttribDivisor(i, 1); }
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
  light(sky) { this.sky = sky; this.stale = true; }

  use(k) { const P = this.P[k], g = this.g, u = P.u, s = this.sky; g.useProgram(P.p); g.uniform2f(u.R, this.w, this.h); if (u.L) g.uniform2f(u.L, s.L[0], s.L[1]); if (u.px) g.uniform1f(u.px, 1 / this.dpr); if (u.glint) g.uniform3fv(u.glint, s.glint); if (u.glow) g.uniform1f(u.glow, s.glow); if (u.S) g.uniform1i(u.S, 0); return u; }
  paint() { // the leaf itself: only when the light or the layout changed
    const g = this.g, s = this.sky;
    g.bindFramebuffer(g.FRAMEBUFFER, this.fb); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, this.scene, 0);
    g.viewport(0, 0, this.c.width, this.c.height); const u = this.use('scene'); g.uniform1f(u.store, 1);
    for (const k of ['deep', 'base', 'lit', 'vein', 'wa', 'wb']) g.uniform3fv(u[k], s[k]);
    g.uniform1f(u.stars, s.stars); g.uniform3fv(u.lf, this.leafAt); g.uniform4fv(u.text, this.textAt); g.uniform1f(u.wide, this.w / this.h > 1.05 ? 1 : 0);
    // the picture is stored top row first, so every later lookup is simply position / size
    g.disable(g.BLEND); g.drawArrays(g.TRIANGLE_STRIP, 0, 4); g.enable(g.BLEND);
    g.bindFramebuffer(g.FRAMEBUFFER, null); g.bindTexture(g.TEXTURE_2D, this.scene); g.generateMipmap(g.TEXTURE_2D);
    this.stale = false;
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
      if (this.nDrops) { u = this.use('drop'); g.bindBuffer(g.ARRAY_BUFFER, this.inst); g.bufferSubData(g.ARRAY_BUFFER, 0, this.drops, 0, this.nDrops * 8); g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, this.nDrops); }
      if (this.lotusBox) { u = this.use('lotus'); const b = this.lotusBox; g.uniform4f(u.box, b[0], b[1], b[2], b[2]); g.uniform1f(u.pad, b[2] * 0.25); g.uniform1fv(u.open, this.petals); g.uniform1f(u.shade, 1); g.uniform1f(u.al, out * (b[3] ?? 1)); g.drawArrays(g.TRIANGLE_STRIP, 0, 4); }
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
