// The frame. Solid things go into a 1:1 pixel world that is lit, dithered and scaled up; the
// moving parts you aim with are drawn over it at full resolution so they stay glued to the hand.

import { createAtlas, type Sprite } from "./atlas";
import {
  bind,
  drop,
  FULLSCREEN,
  program,
  target,
  texture,
  type GL,
  type Sources,
  type Target,
} from "./gl";
import { createLight, LIGHT, type Sky } from "./light";
import { arena } from "../sim/types";

let DW = 768,
  DH = 448; // the lit domain around the arena
let OX = 64,
  OY = 50; // where the arena sits inside the domain

export type RGB = [number, number, number];

export interface Draw {
  rot?: number;
  scale?: number;
  sx?: number;
  sy?: number;
  tint?: RGB;
  /** Light given off. Solid sprites light the room; the face itself brightens to match. */
  emit?: RGB;
  /** 0..1 how much of the body is filled with colour, from the bottom. Default 1. */
  fill?: number;
  /** 0..1 towards white. */
  flash?: number;
  /** 0..1 how much of the sprite has been knocked out, in little blocks. */
  damage?: number;
  seed?: number;
  alpha?: number;
  /** Solid sprites block light unless told otherwise. */
  solid?: boolean;
  /** Darkens the whole sprite. Default 1. */
  shade?: number;
  /** Draw only this part of the sprite, in sprite pixels. */
  part?: [x: number, y: number, w: number, h: number];
}

export interface Camera {
  x: number;
  y: number;
  zoom: number;
  rot: number;
}

export interface Frame {
  camera: Camera;
  sky: Sky;
  /** Colour of an unlit pixel. */
  night: RGB;
  ambient: RGB;
  exposure: number;
  time: number;
  /** Share of the stamps on the floor that crumble each frame. */
  crumble: number;
  /** 0..1, tears the picture when something lands hard, and when it did. */
  glitch: number;
  torn: number;
}

const STRIDE = 23;
const MAX = 6000;

const SPRITE_VS = `
in vec4 aPos,aUv,aTint,aEmit,aParam;in vec3 aRot;
uniform vec4 view;uniform vec4 turn;uniform bool snap;
out vec2 vPx;out vec2 vLocal;flat out vec4 vUv;flat out vec4 vTint;flat out vec4 vEmit;flat out vec4 vParam;flat out vec2 vSeed;
void main(){
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1);
  vec2 l=(c-.5)*aPos.zw;float s=sin(aRot.x),k=cos(aRot.x);
  vec2 w=aPos.xy+(aRot.x==0.&&snap?floor(l+.5+fract(aPos.zw*.5)*.0):vec2(l.x*k-l.y*s,l.x*s+l.y*k));
  if(snap&&aRot.x==0.)w=floor(aPos.xy-aPos.zw*.5+.5)+c*aPos.zw;
  vPx=aUv.xy+c*aUv.zw;vLocal=c*aUv.zw;vUv=aUv;vTint=aTint;vEmit=aEmit;vParam=aParam;vSeed=aRot.yz;
  vec2 q=w-turn.zw;q=vec2(q.x*turn.x-q.y*turn.y,q.x*turn.y+q.y*turn.x);
  gl_Position=vec4(q*view.xy+view.zw,0.,1.);
}`;

const SPRITE_COMMON = `
uniform sampler2D atlas;
in vec2 vPx;in vec2 vLocal;flat in vec4 vUv;flat in vec4 vTint;flat in vec4 vEmit;flat in vec4 vParam;flat in vec2 vSeed;
float hash(vec2 p){p=fract(p*vec2(.1031,.1130)+vSeed.x*.137);p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*7.7);}
vec3 lin(vec3 c){return c*c*(c*.3+.7);}
void knock(){if(vParam.z>0.){vec2 b=floor(vLocal/4.);if(hash(b)*.7+hash(floor(vLocal/12.))*.3<vParam.z)discard;}}
vec3 colour(vec4 t){
  if(vTint.a>.5)return mix(lin(t.rgb),vec3(1.),vParam.y)*vSeed.y;
  float full=step(1.-vParam.x,(floor(vLocal.y)+.5)/vUv.w);
  vec3 body=mix(vec3(.07),vTint.rgb,full);
  vec3 c=mix(vec3(t.r*t.r),body*t.r,t.g);
  if(t.b>.5)c=max(vEmit.rgb/max(max(vEmit.r,max(vEmit.g,vEmit.b)),1e-3),vec3(.02))*1.;
  return mix(c,vec3(1.),vParam.y*max(t.r,t.g))*vSeed.y;
}`;

const WORLD_FS =
  SPRITE_COMMON +
  `
layout(location=0)out vec4 oAlbedo;layout(location=1)out vec4 oEmission;
void main(){
  vec4 t=texelFetch(atlas,ivec2(clamp(floor(vPx),vUv.xy,vUv.xy+vUv.zw-1.)),0);if(t.a<.5)discard;knock();
  vec3 c=colour(t);oAlbedo=vec4(c,t.b>.5?0.:1.);oEmission=vec4(vEmit.rgb,vEmit.a);
}`;

const OVER_FS =
  SPRITE_COMMON +
  `
uniform float fat,gone;out vec4 o;
float bayer(ivec2 p){int x=p.x&3,y=p.y&3;int b[16]=int[16](0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5);return (float(b[x+y*4])+.5)/16.;}
void main(){
  if(bayer(ivec2(gl_FragCoord.xy/fat))<gone)discard;
  // Sharp bilinear: hard pixels, soft only along the screen pixel an edge crosses.
  vec2 w=max(fwidth(vPx),1e-4);vec2 b=floor(vPx-.5);vec2 f=clamp((vPx-.5-b-.5)/w+.5,0.,1.);
  vec2 q=clamp(b+.5+f,vUv.xy+.02,vUv.xy+vUv.zw-.02);
  vec4 t=textureLod(atlas,q/vec2(textureSize(atlas,0)),0.);if(t.a<.02)discard;knock();
  t.rgb/=max(t.a,.001);vec3 c=colour(vec4(vTint.a>.5?t.rgb:step(.5,t.rgb)*t.rgb+step(t.rgb,vec3(.5))*t.rgb,1.));
  c+=vEmit.rgb*vEmit.a;
  float a=t.a*vParam.w;o=vec4(pow(clamp(c,0.,1.),vec3(1./2.2))*a,a);
}`;

/* A PLACE THAT HAS JUST BEEN BRIGHT HAS HAD ITS TURN. Every pixel keeps how much
   it has brightened lately (held.y, most of it gone in a second). Below BUSY.x it
   does what it likes. Past BUSY.y it takes SLOW.x seconds to brighten and SLOW.y
   to darken, so the third shard over one spot in a second is no flash there. What's
   drawn crisp on top, the flails and the cursors, never waits, and neither does the
   word warming up for the bell: it's the one white thing that gives light. */
const COMPOSE = `
uniform sampler2D albedo,emission,faces,room,ground,smear,was;uniform vec3 night,ambient;uniform float exposure,time,since;layout(location=0)out vec4 o;layout(location=1)out vec4 held;
const vec3 LUMA=vec3(.30,.55,.15);const vec2 BUSY=vec2(.08,.3);const vec2 SLOW=vec2(.8,.12);
float bayer(ivec2 p){int x=p.x&3,y=p.y&3;int b[16]=int[16](0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5);return (float(b[x+y*4])+.5)/16.;}
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy);vec2 uv=gl_FragCoord.xy/vec2(textureSize(albedo,0));
  vec4 a=texelFetch(albedo,p,0),e=texelFetch(emission,p,0);vec3 rad;
  if(e.a>.5||a.a>.5){
    vec4 l=textureLod(faces,uv,0.)*2.+textureLod(faces,uv,1.)*1.5+textureLod(faces,uv,2.)+textureLod(faces,uv,3.)*.7+textureLod(faces,uv,4.)*.5+textureLod(faces,uv,5.)*.3;
    vec3 top=l.rgb/max(l.a,.12);
    float glow=max(e.r,max(e.g,e.b));
    rad=a.a<.5&&a.r+a.g+a.b>0.?a.rgb*1.4:a.rgb*(top*exposure*.9+ambient*1.5+glow*1.1);
  }else{
    vec4 s=texelFetch(smear,p,0);vec3 g=texelFetch(ground,p,0).rgb;g=g*g;
    vec3 L=texelFetch(room,p,0).rgb;
    rad=mix(g,s.rgb*s.rgb,s.a)*(L*exposure+ambient);
  }
  vec2 rim=min(gl_FragCoord.xy,vec2(textureSize(albedo,0))-gl_FragCoord.xy);rad*=smoothstep(0.,34.,min(rim.x,rim.y));
  float y=dot(rad,LUMA);y=1.-exp(-y*2.2);
  vec3 hue=rad/max(max(rad.r,max(rad.g,rad.b)),1e-4);
  held=vec4(y,0.,0.,1.);
  if(since>0.){
    vec2 w=texelFetch(was,p,0).xy;
    float word=e.a>.5&&abs(e.r-e.g)<.01?smoothstep(.06,.2,e.r):0.;
    y=mix(y,w.x,(1.-word)*smoothstep(BUSY.x,BUSY.y,w.y)*exp(-since/(y>w.x?SLOW.x:SLOW.y)));
    held.xy=vec2(y,w.y*exp(-since)+max(0.,y-w.x));
  }
  const float N=5.;float q=floor(y*N+bayer(p)*.98)/N;
  hue=mix(hue,vec3(1.),smoothstep(.62,1.,y)*.7);
  hue=pow(hue,vec3(1./2.2));
  vec3 lit=hue*mix(.34,1.,q);
  o=vec4(q<=0.?night:mix(night,lit,smoothstep(0.,.35,q)),1.);
}`;

// Everything the game drew, and the page it is drawn over. The page goes to the game's own pixels first, and then the
// game takes it a pixel at a time: from the far corners in to the hand for a round, and round the row for a whisper.
const PRESENT = `
uniform sampler2D scene,photo;uniform vec4 view;uniform vec4 turn;uniform vec2 screen;uniform float glitch,torn,fat,block,shown,lights;
uniform vec3 spot;uniform vec4 pool,row;uniform bool whisper;in vec2 uv;out vec4 o;
float h(float n){return fract(sin(n*91.7)*4373.3);}
float bayer(ivec2 p){int x=p.x&3,y=p.y&3;int b[16]=int[16](0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5);return (float(b[x+y*4])+.5)/16.;}
float beyond(vec2 p,vec4 r){vec2 d=max(r.xy-p,p-r.zw);return max(d.x,d.y)<0.?max(d.x,d.y):length(max(d,0.));}
void main(){
  vec2 px=vec2(gl_FragCoord.x,screen.y-gl_FragCoord.y);ivec2 cell=ivec2(floor(px/fat));vec2 mid=(vec2(cell)+.5)*fat;float by=bayer(cell);
  if(whisper){
    float edge=min(1.-beyond(mid,pool)/(fat*22.),beyond(mid,row)/(fat*7.));
    if(edge*shown<=by)discard;
  }else if(1.-min(1.,distance(mid,spot.xy)/spot.z)>=shown*1.3-by*.3){
    vec2 q=(floor(px/block)+.5)*block;vec3 c=textureLod(photo,q/screen,log2(block)).rgb;
    o=vec4(c*lights,1.);return;
  }
  vec2 ndc=uv*2.-1.;
  float line=floor(uv.y*42.);float g=glitch*glitch;
  ndc.x+=(h(line+torn)-.5)*g*.35*step(1.-g*.7,h(line*1.7+torn*3.));
  vec2 q=(ndc-view.zw)/view.xy;q=vec2(q.x*turn.x+q.y*turn.y,-q.x*turn.y+q.y*turn.x)+turn.zw;
  vec2 size=vec2(textureSize(scene,0));vec2 w=max(fwidth(q),1e-4);if(g>0.)w=vec2(length(w)*.7);
  vec2 b=floor(q-.5);vec2 f=clamp((q-.5-b-.5)/w+.5,0.,1.);
  vec2 c=clamp(b+.5+f,vec2(.5),size-.5);
  o=vec4(textureLod(scene,c/size,0.).rgb,1.);
}`;

const DISSOLVE = `
uniform float time,rate;out vec4 o;
float h(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
void main(){if(h(gl_FragCoord.xy+fract(time)*517.)>rate)discard;o=vec4(0.);}`;

/* THE ROOM TAKES A MOMENT. A flail goes round several times a second and takes
   the light and every shadow with it. What that made flash was mostly not the
   wallpaper but what stands on it: a window or a letter is one big face, and
   all of it turned at once. So the faces warm and cool slowly, over FACES_S.
   The wallpaper can't be much quicker than FLOOR_S: at 0.2, somebody swinging
   three times a second made a quarter of what they were looking at flash.
   Under a letter or a window there is no light to settle, so the wallpaper there
   keeps up with what is round it. It used to be black when the thing on top went,
   and then come back, which was a flash of its own the size of the word. */
const SETTLE = `
uniform sampler2D light;uniform float lod;uniform bool under;in vec2 uv;out vec4 o;void main(){vec4 l=textureLod(light,uv,lod);
if(under&&l.a<.5){l=vec4(0.);for(float k=2.;k<6.;k++)l+=textureLod(light,uv,k)*exp2(-2.*k);l/=max(l.a,1e-5);}o=vec4(min(l.rgb,vec3(6.)),l.a);}`;
const FLOOR_S = 0.34;
const FACES_S = 0.6;

const ATTRIBS = ["aPos", "aUv", "aTint", "aEmit", "aParam", "aRot"];
export const SHADERS: Sources = {
  ...LIGHT,
  world: [SPRITE_VS, WORLD_FS, ATTRIBS],
  settle: [FULLSCREEN, SETTLE],
  over: [SPRITE_VS, OVER_FS, ATTRIBS],
  compose: [FULLSCREEN, COMPOSE],
  present: [FULLSCREEN, PRESENT],
  dissolve: [FULLSCREEN, DISSOLVE],
};

/** Where the arena is on the canvas, in the canvas's own pixels. `fat` of them make one of the game's. */
export interface Place {
  fat: number;
  left: number;
  top: number;
  w: number;
  h: number;
}

/** How the page and the game share the canvas right now. */
export interface Share {
  /** 0 is the page and 1 is the game. */
  /** How much of what's drawn crisp on top has dissolved, 0 to 1. */
  gone?: number;
  shown: number;
  /** How many screen pixels the page's own are across, and how bright it still is. */
  block: number;
  lights: number;
  /** The last of the page to go: x, y and how far away the first of it is. */
  spot: [x: number, y: number, reach: number];
  /** Only round a row: the pool of dark, and the row that stays out of it. */
  whisper?: {
    pool: [number, number, number, number];
    row: [number, number, number, number];
  };
}

export function createStage(gl: GL, progs: Record<string, WebGLProgram>) {
  const canvas = gl.canvas as HTMLCanvasElement;
  const atlas = createAtlas(gl);
  const light = createLight(gl, progs);
  const worldP = program(gl, progs.world),
    overP = program(gl, progs.over);
  const compose = program(gl, progs.compose),
    present = program(gl, progs.present),
    dissolve = program(gl, progs.dissolve),
    settle = program(gl, progs.settle);

  let world: Target | undefined,
    scene: Target | undefined,
    /** The last one, for what each pixel of it has been doing. */
    before: Target | undefined,
    smear: Target | undefined,
    room: Target | undefined,
    faces: Target | undefined,
    ground: WebGLTexture | undefined,
    photo: WebGLTexture | undefined;
  /** The camera's place when nobody has knocked it, in the arena's pixels. */
  const home = { x: 0, y: 0 };
  let place: Place = { fat: 1, left: 0, top: 0, w: 1, h: 1 };
  const free = () => {
    for (const t of [world, scene, before, smear, room, faces]) drop(gl, t);
    if (ground) gl.deleteTexture(ground);
    world = scene = before = smear = room = faces = ground = undefined;
    light.free();
  };

  const vao = gl.createVertexArray()!;
  const empty = gl.createVertexArray()!;
  const vbo = gl.createBuffer()!;
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, MAX * STRIDE * 4, gl.DYNAMIC_DRAW);
  let at = 0;
  [4, 4, 4, 4, 4, 3].forEach((n, i) => {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, n, gl.FLOAT, false, STRIDE * 4, at * 4);
    gl.vertexAttribDivisor(i, 1);
    at += n;
  });

  const list = () => ({ data: new Float32Array(MAX * STRIDE), n: 0 });
  type List = ReturnType<typeof list>;
  const solids = list(),
    paints = list(),
    overs = list();
  const WHITE: RGB = [1, 1, 1],
    NONE: RGB = [0, 0, 0];
  /** When the room was last lit, or 0 for a new one. */
  let lit = 0;

  function push(
    l: List,
    s: Sprite,
    x: number,
    y: number,
    o: Draw,
    occludes: number,
  ) {
    if (l.n >= MAX) return;
    const d = l.data;
    let i = l.n++ * STRIDE;
    const part = o.part,
      scale = o.scale ?? 1,
      tint = o.tint ?? WHITE,
      emit = o.emit ?? NONE;
    const w = part ? part[2] : s.w,
      h = part ? part[3] : s.h;
    d[i++] = x + OX;
    d[i++] = y + OY;
    d[i++] = w * scale * (o.sx ?? 1);
    d[i++] = h * scale * (o.sy ?? 1);
    d[i++] = s.x + (part ? part[0] : 0);
    d[i++] = s.y + (part ? part[1] : 0);
    d[i++] = w;
    d[i++] = h;
    d[i++] = tint[0];
    d[i++] = tint[1];
    d[i++] = tint[2];
    d[i++] = s.true ? 1 : 0;
    d[i++] = emit[0];
    d[i++] = emit[1];
    d[i++] = emit[2];
    d[i++] = occludes;
    d[i++] = o.fill ?? 1;
    d[i++] = o.flash ?? 0;
    d[i++] = o.damage ?? 0;
    d[i++] = o.alpha ?? 1;
    d[i++] = o.rot ?? 0;
    d[i++] = o.seed ?? 0;
    d[i++] = o.shade ?? 1;
  }

  function flush(l: List) {
    if (!l.n) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, l.data, 0, l.n * STRIDE);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, l.n);
    l.n = 0;
  }

  return {
    gl,
    atlas,
    home,
    get place() {
      return place;
    },
    /** Set the arena in the canvas, with room round it for what the camera sees when it is knocked. */
    size(p: Place) {
      place = p;
      arena(p.w, p.h);
      home.x = (canvas.width / 2 - p.left) / p.fat;
      home.y = (canvas.height / 2 - p.top) / p.fat;
      const even = (n: number) => Math.ceil((n + 100) / 32) * 32,
        w = even(p.w),
        h = even(p.h);
      OX = (w - p.w) >> 1;
      OY = (h - p.h) >> 1;
      solids.n = paints.n = overs.n = 0;
      lit = 0;
      if (w === DW && h === DH && world) return;
      free();
      DW = w;
      DH = h;
      world = target(gl, DW, DH, ["rgba8", "rgba16f"], gl.NEAREST);
      scene = target(gl, DW, DH, ["rgba8", "rg16f"], gl.LINEAR);
      before = target(gl, DW, DH, ["rgba8", "rg16f"], gl.LINEAR);
      smear = target(gl, DW, DH, ["rgba8"], gl.NEAREST);
      room = target(gl, DW, DH, ["rgba16f"], gl.NEAREST);
      faces = target(gl, DW / 4, DH / 4, ["rgba16f"], gl.LINEAR_MIPMAP_LINEAR);
      ground = texture(gl, DW, DH, "rgba8", gl.NEAREST).tex;
      light.size(DW, DH);
    },
    /** The page, to come out of and go back into. Nothing gives the last one back. */
    setPhoto(from?: HTMLCanvasElement) {
      if (photo) gl.deleteTexture(photo);
      photo = undefined;
      if (!from) return;
      photo = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, photo);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        from,
      );
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(
        gl.TEXTURE_2D,
        gl.TEXTURE_MIN_FILTER,
        gl.LINEAR_MIPMAP_LINEAR,
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    },
    setCoarse: light.setCoarse,
    solid(s: Sprite, x: number, y: number, o: Draw = {}) {
      push(solids, s, x, y, o, o.solid === false ? 0 : 1);
    },
    paint(s: Sprite, x: number, y: number, o: Draw = {}) {
      push(paints, s, x, y, o, 1);
    },
    over(s: Sprite, x: number, y: number, o: Draw = {}) {
      push(overs, s, x, y, o, 1);
    },
    /** The wallpaper. `draw` gets a canvas covering the whole domain, with the arena's origin at 0,0. */
    setGround(draw: (c: CanvasRenderingContext2D) => void) {
      const cv = document.createElement("canvas");
      cv.width = DW;
      cv.height = DH;
      const c = cv.getContext("2d")!;
      c.translate(OX, OY);
      draw(c);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, ground!);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    },
    clearSmear() {
      gl.bindFramebuffer(gl.FRAMEBUFFER, smear!.fbo);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    },

    /** A place on the canvas, in its own pixels, to a place in the arena. */
    toWorld(x: number, y: number): [number, number] {
      return [(x - place.left) / place.fat, (y - place.top) / place.fat];
    },

    render(f: Frame, share: Share) {
      if (!world || !scene || !before || !smear || !room || !faces || !ground)
        return;
      gl.bindVertexArray(vao);
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);

      // 1. Stamps that stay on the wallpaper.
      gl.viewport(0, 0, DW, DH);
      gl.bindFramebuffer(gl.FRAMEBUFFER, smear.fbo);
      gl.bindVertexArray(empty);
      dissolve.use();
      gl.uniform1f(dissolve.loc("time"), f.time * 7.3);
      gl.uniform1f(dissolve.loc("rate"), f.crumble);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(vao);
      worldP.use();
      bind(gl, 0, atlas.tex, worldP.loc("atlas"));
      gl.uniform4f(worldP.loc("view"), 2 / DW, 2 / DH, -1, -1);
      gl.uniform4f(worldP.loc("turn"), 1, 0, 0, 0);
      gl.uniform1i(worldP.loc("snap"), 1);
      if (paints.n) {
        gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
        flush(paints);
      }

      // 2. Solid world: colour and light sources.
      gl.bindFramebuffer(gl.FRAMEBUFFER, world.fbo);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      flush(solids);

      // 3. Light.
      gl.bindVertexArray(empty);
      light.run(world.tex[1], f.sky);
      settle.use();
      bind(gl, 0, light.texture, settle.loc("light"));
      const since = Math.min(0.1, Math.max(0, f.time - lit));
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
      for (const [to, lod, over] of [
        [room, 0, FLOOR_S],
        [faces, 2, FACES_S],
      ] as const) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
        gl.viewport(0, 0, to.w, to.h);
        gl.uniform1f(settle.loc("lod"), lod);
        gl.uniform1i(settle.loc("under"), to === room ? 1 : 0);
        gl.blendColor(0, 0, 0, lit ? 1 - Math.exp(-since / over) : 1);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.disable(gl.BLEND);
      const went = lit ? since : 0;
      lit = f.time;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, faces.tex[0]);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.viewport(0, 0, DW, DH);

      // 4. Dither.
      [scene, before] = [before, scene];
      gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fbo);
      compose.use();
      bind(gl, 6, before.tex[1], compose.loc("was"));
      gl.uniform1f(compose.loc("since"), went);
      bind(gl, 0, world.tex[0], compose.loc("albedo"));
      bind(gl, 1, world.tex[1], compose.loc("emission"));
      bind(gl, 2, faces.tex[0], compose.loc("faces"));
      bind(gl, 3, ground, compose.loc("ground"));
      bind(gl, 4, smear.tex[0], compose.loc("smear"));
      bind(gl, 5, room.tex[0], compose.loc("room"));
      gl.uniform3fv(compose.loc("night"), f.night);
      gl.uniform3fv(compose.loc("ambient"), f.ambient);
      gl.uniform1f(compose.loc("exposure"), f.exposure);
      gl.uniform1f(compose.loc("time"), f.time);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 5. Scale up, through the camera.
      const cam = f.camera,
        k = place.fat * cam.zoom;
      const vx = (2 * k) / canvas.width,
        vy = (-2 * k) / canvas.height,
        cr = Math.cos(cam.rot),
        sr = Math.sin(cam.rot);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      present.use();
      bind(gl, 0, scene.tex[0], present.loc("scene"));
      const cy = cam.y;
      gl.uniform4f(present.loc("view"), vx, vy, 0, 0);
      gl.uniform4f(present.loc("turn"), cr, sr, cam.x + OX, cy + OY);
      if (photo) bind(gl, 1, photo, present.loc("photo"));
      gl.uniform2f(present.loc("screen"), canvas.width, canvas.height);
      gl.uniform1f(present.loc("fat"), place.fat);
      gl.uniform1f(present.loc("block"), share.block);
      gl.uniform1f(present.loc("shown"), share.shown);
      gl.uniform1f(present.loc("lights"), share.lights);
      gl.uniform3fv(present.loc("spot"), share.spot);
      gl.uniform1i(present.loc("whisper"), share.whisper ? 1 : 0);
      if (share.whisper) {
        gl.uniform4fv(present.loc("pool"), share.whisper.pool);
        gl.uniform4fv(present.loc("row"), share.whisper.row);
      }
      gl.uniform1f(present.loc("glitch"), f.glitch);
      gl.uniform1f(present.loc("torn"), Math.floor(f.torn * 30) % 997);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 6. Everything in the hand.
      gl.bindVertexArray(vao);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      overP.use();
      bind(gl, 0, atlas.tex, overP.loc("atlas"));
      gl.uniform4f(overP.loc("view"), vx, vy, 0, 0);
      gl.uniform4f(overP.loc("turn"), cr, sr, cam.x + OX, cy + OY);
      gl.uniform1i(overP.loc("snap"), 0);
      gl.uniform1f(overP.loc("fat"), place.fat);
      gl.uniform1f(overP.loc("gone"), share.gone ?? 0);
      flush(overs);

      gl.disable(gl.BLEND);
      gl.bindVertexArray(null);
    },
    free,
  };
}

export type Stage = ReturnType<typeof createStage>;
