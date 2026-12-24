// Sky: aurora, stars, moon and alpine ranges. Everything static is baked to textures;
// per frame only two low-res passes (aurora) and one cheap fullscreen composite run.
window.Sky = (() => {
  'use strict';
  const HEAD = `#version 300 es
precision highp float; precision highp sampler2DArray;
`;
  const VS = HEAD + `out vec2 uv;
void main(){ uv = vec2(gl_VertexID==1?2.:0., gl_VertexID==2?2.:0.); gl_Position = vec4(uv*2.-1.,0,1); }`;

  const STAR_VS = HEAD + `layout(location=0) in vec4 a; layout(location=1) in vec4 b; uniform float uPx; out vec4 c; out float s;
void main(){ s = a.z*uPx; c = vec4(b.rgb, a.w); gl_PointSize = s*7.+2.; gl_Position = vec4(a.xy*2.-1.,0,1); }`;
  const STAR_FS = HEAD + `in vec4 c; in float s; out vec4 o;
void main(){
  vec2 d = (gl_PointCoord-.5)*(s*7.+2.); float r2 = dot(d,d);
  float g = exp(-r2/(s*s*.55+.18));
  if(s>1.5) g += .30*exp(-sqrt(r2)/(s*.9)) + .22*exp(-abs(d.x)*1.6-abs(d.y)/(s*.9)) + .22*exp(-abs(d.y)*1.6-abs(d.x)/(s*.9));
  o = vec4(c.rgb*g, c.a);
}`;

  const HASH = `
vec2 h2(vec2 p){ vec3 q = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q += dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
`;

  // Independent tileable noise fields: rgb = fbm, a = smooth (for warping).
  const NOISE_FS = HEAD + HASH + `in vec2 uv; out vec4 o;
float vn(vec2 p, float per, float sd){
  vec2 i=floor(p), f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
  #define H(a,b) h2(mod(i+vec2(a,b),per)+sd).x
  return mix(mix(H(0,0),H(1,0),f.x), mix(H(0,1),H(1,1),f.x), f.y);
}
float fbm(vec2 p, float sd, int n){ float s=0., a=.5, per=6.; for(int i=0;i<n;i++){ s+=a*vn(p*per,per,sd+float(i)*17.); a*=.5; per*=2.; } return clamp((s-.5+.5*exp2(-float(n)))*1.7+.5,0.,1.); }
void main(){ o = vec4(fbm(uv,3.,5),fbm(uv,131.,5),fbm(uv,277.,5),fbm(uv,419.,2)); }`;

  // Heightfield of one range: hand-placed pyramidal peaks (BASE), then gully erosion that follows the slope (HEIGHT).
  const VN = HASH + `in vec2 uv; out vec4 o; uniform float uA; uniform int uL;
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h2(i).x,h2(i+vec2(1,0)).x,f.x), mix(h2(i+vec2(0,1)).x,h2(i+1.).x,f.x), f.y); }
`;
  const BASE_FS = HEAD + VN + `
// x (fraction of width), z, height, rotation
const vec4 PK[21] = vec4[21](
  vec4(.015,.33,.25,.5), vec4(.205,.31,.31,.95), vec4(.262,.36,.262,.3), vec4(.43,.38,.165,.7), vec4(.635,.38,.20,.35), vec4(.735,.35,.235,.8), vec4(.985,.34,.285,.6),
  vec4(-.02,.26,.215,.7), vec4(.105,.25,.15,.2), vec4(.32,.30,.165,.9), vec4(.50,.32,.09,.5), vec4(.775,.29,.20,.6), vec4(.855,.27,.285,1.05), vec4(.925,.31,.245,.4),
  vec4(-.02,.22,.16,.4), vec4(.13,.24,.10,.8), vec4(.30,.26,.115,.3), vec4(.52,.26,.075,.6), vec4(.73,.24,.115,.9), vec4(.92,.22,.13,.5), vec4(1.05,.24,.17,.7));
float base(vec2 p){
  float sd = float(uL)*31.7;
  float z = p.y;
  p += .050*(vec2(vn(p*6.+sd),vn(p*6.+sd+40.))-.5) + .009*(vec2(vn(p*22.+sd),vn(p*22.+sd+70.))-.5);
  float h = -.02, A = max(uA,.8);
  for(int i=0;i<7;i++){
    vec4 k = PK[uL*7+i]; float sl = (uL==2 ? .62 : .86)+.22*fract(k.x*17.3); vec2 q = p-vec2((k.x-.5)*A,k.y);
    float c=cos(k.w), s=sin(k.w); q = abs(vec2(c*q.x+s*q.y, c*q.y-s*q.x));
    float d = mix(max(q.x,q.y*.86), length(q), .15); d = sqrt(d*d+3e-5);
    float v = k.z - d*sl*(1.+.22*smoothstep(.12,.0,d));
    float m = max(.03-abs(h-v),0.)/.03; h = max(h,v)+m*m*.0075;
  }
  float r1 = 1.-abs(2.*vn(p*10.+sd)-1.), r2 = 1.-abs(2.*vn(p*23.+sd+9.)-1.);
  h += (r1*r1*.030 + r2*r2*.009*r1)*smoothstep(-.02,.06,h) - .016;
  return mix(-.05,h,smoothstep(0.,.10,z));
}
void main(){
  vec2 p = vec2((uv.x-.5)*uA*1.06, uv.y*.5); float h=base(p);
  o = vec4(h*2.+.2, dFdx(h)/dFdx(p.x)*.15+.5, dFdy(h)/dFdy(p.y)*.15+.5, 1);
}`;
  const HEIGHT_FS = HEAD + VN + `uniform sampler2D uB;
vec3 B(vec2 d){ vec3 b=textureLod(uB,uv+d/vec2(uA*1.06,.5),0.).xyz; return vec3(b.x*.5-.1,(b.yz-.5)/.15); }
vec3 gully(vec2 p, vec2 dir){
  vec2 ip=floor(p), fp=fract(p); vec3 va=vec3(0); float wt=0.;
  for(int i=-1;i<=2;i++) for(int j=-1;j<=2;j++){
    vec2 g=vec2(i,j), pp=fp-g-(h2(ip+g)-.5)*.8; float w=exp(-dot(pp,pp)*2.), m=dot(pp,dir)*6.2832;
    va+=vec3(cos(m),-sin(m)*dir*6.2832)*w; wt+=w;
  }
  return va/wt;
}
void main(){
  vec2 p = vec2((uv.x-.5)*uA*1.06, uv.y*.5);
  vec3 k = B(vec2(0)); float b=k.x; vec2 g=k.yz;
  vec3 e = vec3(0); float a = uL==2 ? .005 : .0105, f = 15.;
  a *= smoothstep(-.02,.09,b);
  // Wider gradient: gullies must not flip direction from texel to texel at a crest
  const float F=.007; vec2 gw = vec2(B(vec2(F,0)).x-B(vec2(-F,0)).x, B(vec2(0,F)).x-B(vec2(0,-F)).x)/(2.*F);
  vec2 dir = vec2(-gw.y,gw.x)*.75; dir /= max(1.,length(dir)*.9);
  for(int i=0;i<5;i++){
    vec2 de = dir+vec2(-e.z,e.y)*.5; de /= max(1.,length(de)*.85);
    e += gully(p*f+float(uL)*9., de)*a*vec3(1,f*.55,f*.55);
    a*=.5; f*=2.;
  }
  float h=b+e.x, ao=clamp(.78+e.x*16.,.5,1.);
  g += e.yz;
  if(uL==2){ // conifer forest as tiny cones in the heightfield
    float best=0.; vec2 bd=vec2(0); vec2 q=p/vec2(.0062,.0085), iq=floor(q);
    float cover = smoothstep(.34,.52,vn(p*11.+5.)+.25*vn(p*50.)-.9*smoothstep(.07,.15,b));
    for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++){
      vec2 c=iq+vec2(i,j), r=h2(c+77.); vec2 d=(q-c-.5-(r-.5)*.8);
      float t=(1.-length(d)*1.5)*(.55+.6*r.y)*step(r.x*.8+.1,cover);
      if(t>best){ best=t; bd=d; }
    }
    if(best>0.){ h+=best*.013; g=mix(g,-normalize(bd+1e-4)*2.,.7); ao=.4*best; }
  }
  o = vec4(h*2., g*.15+.5, ao);
}`;

  // Orthographic heightfield march with moon shadows, 2x2 supersampled.
  const MARCH_FS = HEAD + `in vec2 uv; out vec4 o; uniform sampler2DArray uH; uniform sampler2D uN; uniform float uA; uniform int uL; uniform vec2 uPx;
const float TILT=.16;
vec4 H(vec2 p){ return textureLod(uH, vec3(p.x/(uA*1.06)+.5, p.y*2., float(uL)), 0.); }
vec4 shade(vec2 s){
  float z=0., dz=.5/110., pz=0.; bool hit=false;
  for(int i=0;i<110;i++){ if(H(vec2(s.x,z)).x*.5+z*TILT>s.y){ hit=true; break; } pz=z; z+=dz; }
  if(!hit) return vec4(0);
  for(int i=0;i<6;i++){ float m=(pz+z)*.5; if(H(vec2(s.x,m)).x*.5+m*TILT>s.y) z=m; else pz=m; }
  vec2 p=vec2(s.x,z); vec4 k=H(p); float h=k.x*.5; vec2 g=(k.yz-.5)/.15;
  vec3 N=normalize(vec3(-g.x,1.,-g.y)), L=normalize(vec3(-.74,.50,-.42));
  float sh=1.;
  for(int i=1;i<=22;i++){ float t=float(i)*.0085; vec2 q=p+L.xz*t; sh=min(sh, 1.+(h+.002+L.y*t-H(q).x*.5)/(.004+t*.10)); }
  sh=smoothstep(0.,1.,sh);
  bool tree = uL==2 && k.w<.45;
  float ao = tree ? .55+k.w : k.w;
  vec4 n=textureLod(uN,p*2.3+float(uL)*.3,0.), n2=textureLod(uN,p*vec2(9.,13.),0.);
  float steep=length(g);
  float rock=smoothstep(1.28,1.75,steep+(n.x-.5)*1.1+(n2.y-.5)*1.2);
  float dif=max(dot(N,L),0.)*sh, sky=.5+.5*N.y;
  vec3 snow = vec3(.085,.145,.310)*(.5+.75*sky)*ao + vec3(.74,.77,.84)*dif*mix(.8,1.,ao);
  vec3 stone = vec3(.055,.085,.185)*(.6+.7*sky)*ao + vec3(.20,.25,.37)*dif;
  vec3 c = mix(snow,stone,rock*.93);
  if(tree) c = mix(vec3(.035,.075,.14), vec3(.30,.40,.58), smoothstep(.12,.38,k.w)*(.18+.6*dif));
  float fl=float(uL);
  float air = (uL==0?.28:uL==1?.13:.08);
  c = mix(c, vec3(.17,.27,.51), air);
  float mist = smoothstep(uL==2?.09:.15, -.005, s.y+(n.z-.5)*.05);
  c = mix(c, vec3(.34,.44,.68), mist*(uL==0?.85:uL==1?.72:.6));
  return vec4(c,1);
}
void main(){
  vec4 s=vec4(0);
  for(int i=0;i<4;i++){ vec2 u=uv+(vec2(i&1,i>>1)-.5)*.5*uPx; s+=shade(vec2((u.x-.5)*uA*1.06, u.y*.42-.04)); }
  o = s*.25;
}`;

  // Aurora footprint seen from above, parametrised as (screen x, 1/distance):
  // a view ray crossing rising altitudes stays in one column, so the volume march is a vertical smear.
  const FOOT_FS = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D uN; uniform float uA,uT,uE; uniform vec2 uFs;
#define N(p) texture(uN,p)
void main(){
  float v=max(uv.y*.75,.05), sx=(uv.x-.5)*uA*1.12; vec2 P=vec2(sx,1.)/v;
  #define W(p) (N(p).w-.5)
  vec2 q=P+vec2(W(P*vec2(.075,.055)+vec2(uT*.0022,.3)), W(P*vec2(.062,.05)+vec2(.6-uT*.0013,uT*.0017)))*vec2(3.2,2.9)
          +vec2(W(P*vec2(.21,.16)+vec2(-uT*.0040,.7)), W(P*vec2(.19,.15)+vec2(uT*.0031,.1)))*vec2(1.15,.85);
  float s=0., px=v*mix(.0085,.0150,uE);
  for(int i=0;i<3;i++){
    float fi=float(i), d=q.y-(1.55+fi*.95);
    // Distance to the curtain in screen units, so folds stay crisp at any warp
    float D=abs(d)/max(length(vec2(dFdx(d),dFdy(d))),.004)/uFs.y;
    float line=exp(-D/px)+.13*exp(-D/(px*7.));
    vec4 r=N(vec2(q.x*.17+fi*.37, uT*.0060+fi*.21)), r2=N(vec2(q.x*.70+fi*.11, uT*.017));
    float ray=mix(.25,1.5,smoothstep(.25,.75,r.x))*mix(.45,1.4,smoothstep(.25,.75,r2.y));
    float cov=smoothstep(.34-.19*uE,.56-.11*uE,N(vec2(q.x*.043+fi*.31-uT*.0016,fi*.27+uT*.0021)).z+.12*min(abs(sx),1.));
    s+=line*ray*cov*(1.-fi*.15);
  }
  s*=smoothstep(.10,.24,v);
  o=vec4(sqrt(min(s*.4,1.)));
}`;

  const AURORA_FS = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D uF,uN; uniform float uA,uT,uE,uC; uniform vec2 uM;
void main(){
  float y=1.-uv.y, sy=(.64-y)*1.12; vec3 c=vec3(0);
  float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  if(sy>.02){
    float top=mix(1.0,1.45,uE);
    for(int i=0;i<48;i++){
      float k=(float(i)+j)/48.; k*=mix(k,1.,.35); float a=1.+k*top;
      float f=texture(uF,vec2(.5+(uv.x-.5)*(1.-.10*k), sy/a/.75)).x; f*=f;
      float w=smoothstep(0.,.05,k)*(exp(-k*4.6)+.10*exp(-k*1.5))*smoothstep(1.,.7,k);
      vec3 h=mix(vec3(.10,1.,.50),vec3(.16,.72,1.),smoothstep(.10,.38,k)); h=mix(h,vec3(.60,.30,1.),smoothstep(.32,.75,k));
      h+=vec3(.55,.0,.25)*smoothstep(.05,.0,k)*uE;
      c+=f*w*h*(.35+k*1.3);
    }
    c*=1.8*mix(1.,1.6,uE)*smoothstep(.02,.24,sy);
  }
  vec2 p=vec2((uv.x-.5)*uA,y);
  vec4 n=texture(uN,p*vec2(.32,1.05)+vec2(uC*.0035,p.x*.18)), m=texture(uN,p*vec2(1.0,2.9)+vec2(uC*.0062,n.x*.35));
  float cl=smoothstep(.44,.95,n.x*.72+m.y*.42)*smoothstep(.62,.30,y);
  o=vec4(sqrt(1.-exp(-c)),cl)+(j-.5)/255.;
}`;

  const FINAL_FS = HEAD + `in vec2 uv; out vec4 o;
uniform sampler2D uF,uN,uS; uniform sampler2DArray uR; uniform float uA,uT,uE,uC,uTw; uniform vec2 uP,uM,uFs,uRes; uniform vec4 uSh; uniform float uSi,uFade;
vec4 soft(vec2 u){ // B-spline upscale in four bilinear taps
  vec2 x=u*uFs-.5, f=fract(x), i=x-f, f2=f*f, f3=f2*f;
  vec2 w0=(1.-f)*(1.-f)*(1.-f)/6., w1=(4.-6.*f2+3.*f3)/6., w3=f3/6., w2=1.-w0-w1-w3, a=w0+w1, b=w2+w3;
  vec2 p=(i-.5+w1/a)/uFs, q=(i+1.5+w3/b)/uFs;
  return (texture(uF,p)*a.x+texture(uF,vec2(q.x,p.y))*b.x)*a.y+(texture(uF,vec2(p.x,q.y))*a.x+texture(uF,q)*b.x)*b.y;
}
vec3 moonDisc(vec2 d){ // d in lunar radii, y up
  vec2 w=d+(texture(uN,d*.35).xy-.5)*.42; float m=0.;
  #define B(x,y,r) m=1.-(1.-m)*(1.-.8*smoothstep(r*1.55,r*.25,length(w-vec2(x,y))))
  B(-.30,.42,.30); B(.20,.42,.19); B(.36,.14,.22); B(.70,.27,.11); B(-.58,.10,.30); B(-.50,-.22,.18); B(-.18,-.34,.20); B(.58,-.08,.15); B(.40,-.20,.12);
  float n=texture(uN,d*.9+.3).z, t=length(d-vec2(-.12,-.72));
  float ang=atan(d.y+.72,d.x+.12), rays=smoothstep(.55,.9,texture(uN,vec2(ang*.35,.5)).x)*exp(-t*1.5);
  float l=1.-.33*m-.22*(n-.5)+.10*rays+.10*exp(-t*t*140.);
  return vec3(.98,.97,.92)*l*mix(1.,.80,dot(d,d));
}
void main(){
  float y=1.-uv.y, tr=1.; vec2 p=vec2((uv.x-.5)*uA,y); vec3 fg=vec3(0);
  // Ranges first, front to back: the sky is only shaded where it shows
  if(y>.24&&y<.66){
    vec3 at=textureLod(uF,vec2(uv.x,.74),0.).rgb+textureLod(uF,vec2(uv.x-.05,.64),0.).rgb+textureLod(uF,vec2(uv.x+.05,.68),0.).rgb; at*=at*.11;
    float mi=texture(uN,vec2(p.x*.55+uC*.004,y*1.7)).x;
    for(int i=2;i>=0;i--){
      float dp=float(i)+1.; vec4 hit=vec4(0); vec2 q=uv+vec2(uP.x/uA,-uP.y*.35)*dp*.75;
      vec2 t=vec2((q.x-.5)/1.06+.5,(q.y-.34)/.42);
      if(t.y>0.&&t.y<1.){ vec4 m=texture(uR,vec3(t,dp-1.)); m.rgb+=m.rgb*at*(.95-.2*dp); hit=m; }
      float f=.42*smoothstep(.44+.025*dp,.62,y+(mi-.5)*.10); fg+=tr*f*vec3(.36,.46,.70); tr*=1.-f; fg+=tr*hit.rgb; tr*=1.-hit.a;
    }
  }
  vec3 c=mix(vec3(.040,.080,.212),vec3(.060,.128,.325),smoothstep(0.,.26,y));
  c=mix(c,vec3(.115,.225,.480),smoothstep(.16,.44,y)); c=mix(c,vec3(.30,.40,.64),smoothstep(.34,.60,y));
  float gx=(uv.x-.60)*min(uA,1.6); c=mix(c,vec3(.91,.62,.47),.62*smoothstep(.27,.52,y)*exp(-gx*gx*2.6));
  if(y<.66&&tr>.004){
    vec4 au=soft(uv+vec2(uP.x/uA,-uP.y)*.6); vec3 a=au.rgb*au.rgb; float cl=clamp(au.a,0.,1.);
    vec4 st=texture(uS,vec2(uv.x+uP.x/uA*.3,1.-(y+uP.y*.3)/.62));
    float ph=st.a*6.2832, tw=1.+uTw*(.36*sin(uT*(1.1+st.a*2.3)+ph*7.)+.17*sin(uT*3.7+ph*13.));
    vec2 md=p-uM-uP*.35; float r=length(md), R=.047;
    float disc=smoothstep(R+.0008,R-.0008,r);
    c+=st.rgb*tw*(1.-cl*.75)*(1.-disc)*smoothstep(.56,.30,y)*(1.-.45*max(a.g,a.b));
    c+=a*(1.-c)*1.05;
    float g1=exp(-max(r-R,0.)*19.), g2=exp(-r*4.4);
    c+=vec3(.52,.62,.80)*g1*.42+vec3(.20,.30,.52)*g2*.42;
    float ring=(r-.215)/.012; c+=vec3(.30,.36,.46)*(ring<0.?exp(-ring*ring*.9):exp(-ring*.32))*.085;
    if(r<R*1.05) c=mix(c,moonDisc(vec2(md.x,-md.y)/R),disc);
    vec3 lit=vec3(.105,.165,.33)+vec3(.70,.76,.88)*(g2*.55+g1*.5)+a*.18;
    c=mix(c,lit,cl*mix(.50,.62,g1));
    if(uSi>0.){ vec2 q=p-uSh.xy; float l=-dot(q,uSh.zw), d=abs(q.x*uSh.w-q.y*uSh.z), k=clamp(l/.26,0.,1.);
      float tl=(1.-k)*(1.-k)*step(0.,l)*exp(-d*uRes.y/(1.3*(1.-k)+.35));
      c+=uSi*(vec3(.80,.90,1.)*tl+vec3(1.,.97,.9)*exp(-dot(q,q)*uRes.y*uRes.y/6.)+vec3(.25,.4,.6)*exp(-length(q)*90.)*.5); }
  }
  c=fg+tr*c;
  c=mix(c,vec3(.42,.53,.76),smoothstep(.55,.655,y));
  // Triangular dither, one LSB
  vec2 s=fract(gl_FragCoord.xy*vec2(.1031,.11369)+fract(uT)*vec2(.71,.37)); s+=dot(s,s.yx+33.33);
  o=vec4(c+(fract(s.x*s.y*7.3)-fract((s.x+s.y)*s.x*3.7))/255.,1)*uFade;
}`;

  const S = { energy: 0, init, resize, frame };
  let cv, gl, half, par, raw, P, noise, starTex, ridges, foot, aur, W, H, settle = 0, fade = 0, odd = false, e = 0, T = 40, C = 0;
  let jobs = []; // baking is spread out, one job per frame, so start-up and resizes never stall the page
  let shoot = null, nextShoot = 5;

  // Two steps: the driver compiles in the background, frame() calls finish() once everything is done.
  function compile(vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    return p;
  }
  function finish(p) {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost())
      console.error('Sky shader:', gl.getProgramInfoLog(p), gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s)).join('\n'));
    const u = {};
    for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i-- > 0;) {
      const { name } = gl.getActiveUniform(p, i);
      u[name] = gl.getUniformLocation(p, name);
    }
    return { p, u };
  }

  function texture(w, h, float, wrap, layers) {
    const target = layers ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, tex = gl.createTexture();
    const fmt = float && half ? gl.RGBA16F : gl.RGBA8;
    gl.bindTexture(target, tex);
    if (layers) gl.texStorage3D(target, 1, fmt, w, h, layers); else gl.texStorage2D(target, 1, fmt, w, h);
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrap || gl.CLAMP_TO_EDGE);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, wrap || gl.CLAMP_TO_EDGE);
    const fbos = Array.from({ length: layers || 1 }, (_, i) => {
      const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      if (layers) gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex, 0, i);
      else gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, target, tex, 0);
      return f;
    });
    return { tex, w, h, target, fbos };
  }
  function free(t) { if (t) { gl.deleteTexture(t.tex); t.fbos.forEach(f => gl.deleteFramebuffer(f)); } }

  function pass(prog, target, uniforms, layer = 0) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbos[layer] : null);
    gl.viewport(0, 0, target ? target.w : cv.width, target ? target.h : cv.height);
    gl.useProgram(prog.p);
    let unit = 0;
    for (const k in uniforms) {
      const loc = prog.u[k], v = uniforms[k];
      if (!loc) continue;
      if (v.tex) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(v.target, v.tex); gl.uniform1i(loc, unit++); }
      else if (k === 'uL') gl.uniform1i(loc, v);
      else if (v.length) gl['uniform' + v.length + 'fv'](loc, v);
      else gl.uniform1f(loc, v);
    }
    if (prog !== P.star) gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function stars() {
    let seed = 24122026;
    const rnd = () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9 | 0) >>> 0) / 4294967296;
    const tints = [[1, .82, .66], [1, .94, .84], [.92, .95, 1], [.78, .87, 1], [.66, .79, 1]];
    const data = [], asp = W / H;
    const add = (x, y, size, lum, tint) => data.push(x, 1 - y / .62, size, rnd(), tint[0] * lum, tint[1] * lum, tint[2] * lum, 0);
    const ox = asp > 1 ? .90 : .80, k = .15;
    const n = Math.round(1500 * Math.min(asp, 2.4) / 1.78);
    for (let i = 0; i < n; i++) {
      let x = rnd(), y = rnd() * .58;
      if (i % 3 === 0) { // Milky Way: denser diagonal band
        const g = (rnd() + rnd() + rnd() - 1.5) * .22;
        y = .60 - x * .62 + g; if (y < 0 || y > .58) continue;
      }
      const m = Math.pow(rnd(), 7);
      const f = Math.hypot((x - ox) * asp, y - .135) < .17 ? .35 : 1; // keep Orion readable
      add(x, y, .55 + m * f * 1.35, (.22 + .30 * rnd() + m * .6) * f, tints[rnd() * 5 | 0]);
    }
    // Orion, the winter constellation, stands at the right; Pleiades above it.

    for (const [x, y, s, t] of [[-.42, -.62, 2.3, 0], [.38, -.55, 1.7, 4], [-.14, .03, 2.0, 3], [0, -.02, 2.0, 3], [.14, -.07, 1.9, 3], [-.32, .66, 1.6, 4], [.42, .60, 2.4, 4], [-.04, -.90, 1.1, 2], [-.03, .24, 1.0, 1], [-.02, .32, 1.2, 4]])
      add(ox + x * k / asp, .135 + y * k, s, 1, tints[t]);
    for (const [x, y] of [[0, 0], [.012, .004], [.006, -.009], [-.008, -.004], [.018, .013], [-.005, .010], [.022, .004]])
      add((asp > 1 ? .755 : .52) + x * .9 / asp, .075 + y * .9, .95, .7, tints[4]);
    return new Float32Array(data);
  }

  function bake() {
    const A = W / H, TILES = 6;
    const base = texture(Math.min(2048, Math.max(1024, W)), 512, true);
    const hf = texture(base.w, 512, true, 0, 3);
    const rock = texture(Math.round(W * 1.06), Math.round(H * .42), false, 0, 3);
    for (let i = 0; i < 3; i++) {
      jobs.push(() => {
        pass(P.base, base, { uA: A, uL: i });
        pass(P.height, hf, { uB: base, uA: A, uL: i }, i);
      });
      for (let k = 0; k < TILES; k++) jobs.push(() => {
        const x = Math.floor(rock.w * k / TILES);
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(x, 0, Math.floor(rock.w * (k + 1) / TILES) - x, rock.h);
        pass(P.march, rock, { uH: hf, uN: noise, uA: A, uL: i, uPx: [1 / rock.w, 1 / rock.h] }, i);
        gl.disable(gl.SCISSOR_TEST);
      });
    }
    jobs.push(() => {
      free(base); free(hf); free(ridges); free(starTex);
      ridges = rock;
      starTex = bakeStars();
    });
    // A resize during the bake drops the queue and with it these textures
    jobs.drop = () => { free(base); free(hf); free(rock); };
  }

  function bakeStars() {
    const starTex = texture(W, Math.round(H * .62), false);
    const data = stars(), buf = gl.createBuffer();
    pass(P.star, starTex, { uPx: Math.max(.8, H / 1000) });
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16); }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
    gl.drawArrays(gl.POINTS, 0, data.length / 8);
    gl.disable(gl.BLEND);
    for (const i of [0, 1]) gl.disableVertexAttribArray(i);
    gl.deleteBuffer(buf);
    return starTex;
  }

  function setup() {
    half = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
    par = gl.getExtension('KHR_parallel_shader_compile');
    raw = {
      noise: compile(VS, NOISE_FS), star: compile(STAR_VS, STAR_FS), base: compile(VS, BASE_FS), height: compile(VS, HEIGHT_FS), march: compile(VS, MARCH_FS),
      foot: compile(VS, FOOT_FS), aurora: compile(VS, AURORA_FS), final: compile(VS, FINAL_FS)
    };
    P = ridges = starTex = foot = aur = null;
    jobs = []; fade = 0;
  }

  function start() {
    if (par && !Object.values(raw).every(p => gl.getProgramParameter(p, par.COMPLETION_STATUS_KHR))) return;
    P = {};
    for (const k in raw) P[k] = finish(raw[k]);
    noise = texture(256, 256, true, gl.REPEAT);
    pass(P.noise, noise, {});
    bake();
  }

  function init(canvas) {
    cv = canvas;
    // Shows while shaders compile, and whenever WebGL2 is missing or its context is lost.
    cv.style.background = 'radial-gradient(circle at max(min(17vh,21.7vw),12.5vw) 15.5vh,#d9e2f4 0 4.6vh,#8fa9e055 4.8vh,transparent 30vh),linear-gradient(#0B1638,#1D3A78 36%,#8d8fae 50%,#c9a79b 56%,#6b87c2 64%)';
    gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
    if (!gl) return;
    cv.addEventListener('webglcontextlost', ev => { ev.preventDefault(); });
    cv.addEventListener('webglcontextrestored', () => { setup(); W = 0; resize(); });
    setup();
    resize();
  }

  function resize() {
    if (!gl || gl.isContextLost()) return;
    const w = Math.max(1, Math.round(innerWidth)), h = Math.max(1, Math.round(innerHeight));
    if (w === W && h === H) return;
    // Rebaking waits until a drag-resize settles; the old textures simply stretch meanwhile.
    if (P) settle = .2;
    W = cv.width = w; H = cv.height = h;
    const s = w * h < 7e5 ? 2 : 3, lw = Math.ceil(w / s), lh = Math.ceil(h / s);
    free(foot); free(aur);
    foot = texture(lw, lh, false); aur = texture(lw, lh, false);
  }

  function meteor(dt) {
    if (shoot) {
      shoot.t += dt / shoot.life;
      if (shoot.t >= 1) shoot = null;
    } else if (!REDUCED && (nextShoot -= dt * (1 + 2 * e)) < 0) {
      nextShoot = 7 + Math.random() * 9;
      const A = W / H, side = Math.random() < .5 ? -1 : 1, a = .32 + Math.random() * .3;
      shoot = { t: 0, life: .9 + Math.random() * .5, x: side * A * (.18 + .2 * Math.random()), y: .04 + Math.random() * .1, dx: side * Math.cos(a), dy: Math.sin(a) };
    }
  }

  function frame(dt, t) {
    if (!gl || gl.isContextLost()) return;
    if (!P) return start();
    if (settle > 0 && (settle -= dt) <= 0) {
      if (jobs.length) { jobs.drop(); jobs = []; }
      bake();
    }
    if (jobs.length) jobs.shift()();
    if (!ridges) return;
    fade = Math.min(1, fade + dt / 1.2);
    const calm = REDUCED;
    e += (Math.min(1, Math.max(0, S.energy)) * (calm ? .4 : 1) - e) * (1 - Math.exp(-dt * 1.8));
    T += dt * (calm ? .3 : 1.6 + 6 * e);
    C += dt * (calm ? .3 : 1);
    meteor(dt);
    const A = W / H, px = calm ? 0 : POINTER.x * .008, py = calm ? 0 : POINTER.y * .006;
    const q = shoot ? shoot.t : 0, d = q * .62;
    const u = {
      uF: foot, uFs: [foot.w, foot.h], uN: noise, uS: starTex, uR: ridges, uA: A, uT: T, uE: e, uC: C,
      uP: [px, py], uM: [Math.max(Math.min(.17, A * .217), A * .125) - .5 * A, .155]
    };
    // The aurora is slow and soft: its two passes take turns, each at half the frame rate
    if ((odd = !odd)) pass(P.foot, foot, u); else pass(P.aurora, aur, u);
    u.uF = aur; u.uFade = fade; u.uT = t % 1000; u.uTw = calm ? .15 : 1; u.uRes = [W, H];
    u.uSh = shoot ? [shoot.x + shoot.dx * d, shoot.y + shoot.dy * d, shoot.dx, shoot.dy] : [0, 0, 1, 0];
    u.uSi = shoot ? Math.min(1, q * 8) * Math.pow(1 - q, .8) : 0;
    pass(P.final, null, u);
  }

  return S;
})();
