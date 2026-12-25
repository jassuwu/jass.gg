// Real-time global illumination for a flat world: jump flooding builds a distance field from
// everything solid, then radiance cascades gather light from every direction at every pixel.
// Any pixel can be a lamp and any solid pixel throws a shadow, at a fixed cost per frame.

import {
  bind,
  drop,
  FULLSCREEN,
  program,
  target,
  type GL,
  type Sources,
  type Target,
} from "./gl";

const CASCADES = 6;

const SEED = `
uniform sampler2D emission;out vec4 o;
void main(){ivec2 p=ivec2(gl_FragCoord.xy);o=texelFetch(emission,p,0).a>.5?vec4(gl_FragCoord.xy,0,1):vec4(-4096.,-4096.,0,1);}`;

const FLOOD = `
uniform sampler2D prev;uniform int jump;out vec4 o;
void main(){ivec2 p=ivec2(gl_FragCoord.xy);ivec2 size=textureSize(prev,0);vec2 best=vec2(-4096.);float bd=1e12;
for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ivec2 q=p+ivec2(x,y)*jump;if(q.x<0||q.y<0||q.x>=size.x||q.y>=size.y)continue;
vec2 s=texelFetch(prev,q,0).xy;if(s.x<0.)continue;vec2 d=s-gl_FragCoord.xy;float l=dot(d,d);if(l<bd){bd=l;best=s;}}
o=vec4(best,0,1);}`;

const CASCADE = `
uniform sampler2D field,emission,upper;uniform int level;uniform vec2 extent;uniform float unit;uniform vec3 sky;uniform vec4 sun;out vec4 o;
const float TAU=6.2831853;const float BASE=1.6;
vec3 skyAt(vec2 d){float s=max(dot(d,sun.xy),0.);return sky*(1.+sun.z*pow(s,sun.w));}
vec4 march(vec2 origin,vec2 dir,float len){
  float t=0.;ivec2 lim=textureSize(field,0);
  for(int i=0;i<26;i++){
    vec2 p=origin+dir*t;ivec2 c=ivec2(floor(p));
    if(c.x<0||c.y<0||c.x>=lim.x||c.y>=lim.y)return vec4(skyAt(dir),0.);
    vec2 s=texelFetch(field,c,0).xy;float d=s.x<0.?64.:distance(p,s);
    if(d<.75)return vec4(texelFetch(emission,ivec2(s),0).rgb,0.);
    t+=max(d-.4,.6);if(t>=len)break;
  }
  return vec4(0.,0.,0.,1.);
}
void main(){
  vec2 coord=floor(gl_FragCoord.xy);float sq=exp2(float(level));vec2 block=floor(extent/sq);
  vec2 probe=mod(coord,block);vec2 cell=floor(coord/block);
  float p4=sq*sq;float start=BASE*unit*(p4-1.)/3.;float len=BASE*unit*p4*1.06;
  vec2 origin=(probe+.5)*sq*unit;float rays=p4*4.;float index=(cell.x+cell.y*sq)*4.;
  float usq=sq*2.;vec2 ublock=floor(extent/usq);vec2 up=clamp((probe+.5)*.5,vec2(.5),ublock-.5);
  vec4 sum=vec4(0.);
  for(int i=0;i<4;i++){
    float k=index+float(i);float a=(k+.5)*TAU/rays;vec2 dir=vec2(cos(a),sin(a));
    vec4 r=march(origin+dir*start,dir,len);
    if(r.a>.5){
      if(level<${CASCADES - 1})r.rgb+=textureLod(upper,(vec2(mod(k,usq),floor(k/usq))*ublock+up)/extent,0.).rgb;
      else r.rgb+=skyAt(dir);
    }
    sum+=vec4(r.rgb,1.)*.25;
  }
  o=sum;
}`;

// Solid pixels receive nothing from the cascades, so their alpha is 0 here; the mip chain then
// lets their top faces borrow light from whatever is around them.
const MASK = `
uniform sampler2D light,emission;out vec4 o;
void main(){ivec2 p=ivec2(gl_FragCoord.xy);float open=1.-step(.5,texelFetch(emission,p,0).a);o=vec4(textureLod(light,gl_FragCoord.xy/vec2(textureSize(emission,0)),0.).rgb*open,open);}`;

export interface Sky {
  color: [number, number, number];
  sun?: [x: number, y: number, gain: number, focus: number];
}

export const LIGHT: Sources = {
  seed: [FULLSCREEN, SEED],
  flood: [FULLSCREEN, FLOOD],
  cascade: [FULLSCREEN, CASCADE],
  mask: [FULLSCREEN, MASK],
};

export function createLight(gl: GL, progs: Record<string, WebGLProgram>) {
  let w = 0,
    h = 0;
  const seed = program(gl, progs.seed);
  const flood = program(gl, progs.flood);
  const cascade = program(gl, progs.cascade);
  const mask = program(gl, progs.mask);
  let field: Target[] = [],
    rc: Target[] = [],
    out: Target | undefined,
    unit = 1;
  // Fine puts a probe on every pixel, coarse on every other one at a quarter of the cost.
  const pair = () =>
    [0, 1].map(() => target(gl, w / unit, h / unit, ["rgba16f"], gl.LINEAR));

  const free = () => {
    for (const t of [...field, ...rc, out]) drop(gl, t);
    field = [];
    rc = [];
    out = undefined;
  };
  return {
    get texture() {
      return out!.tex[0];
    },
    setCoarse(coarse: boolean) {
      if (unit === (coarse ? 2 : 1)) return;
      unit = coarse ? 2 : 1;
      if (!rc.length) return;
      for (const t of rc) drop(gl, t);
      rc = pair();
    },
    free,
    size(to: number, by: number) {
      if (to === w && by === h && out) return;
      free();
      w = to;
      h = by;
      field = [0, 1].map(() => target(gl, w, h, ["rg16f"], gl.NEAREST));
      rc = pair();
      out = target(gl, w, h, ["rgba16f"], gl.LINEAR_MIPMAP_LINEAR);
    },
    run(emission: WebGLTexture, sky: Sky) {
      gl.disable(gl.BLEND);
      gl.viewport(0, 0, w, h);
      let [a, b] = field;
      gl.bindFramebuffer(gl.FRAMEBUFFER, a.fbo);
      seed.use();
      bind(gl, 0, emission, seed.loc("emission"));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      flood.use();
      for (let jump = 256; jump >= 1; jump >>= 1) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, b.fbo);
        bind(gl, 0, a.tex[0], flood.loc("prev"));
        gl.uniform1i(flood.loc("jump"), jump);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        [a, b] = [b, a];
      }
      cascade.use();
      bind(gl, 0, a.tex[0], cascade.loc("field"));
      bind(gl, 1, emission, cascade.loc("emission"));
      gl.viewport(0, 0, w / unit, h / unit);
      gl.uniform2f(cascade.loc("extent"), w / unit, h / unit);
      gl.uniform1f(cascade.loc("unit"), unit);
      gl.uniform3fv(cascade.loc("sky"), sky.color);
      gl.uniform4fv(cascade.loc("sun"), sky.sun ?? [1, 0, 0, 1]);
      for (let level = CASCADES - 1; level >= 0; level--) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, rc[0].fbo);
        bind(gl, 2, rc[1].tex[0], cascade.loc("upper"));
        gl.uniform1i(cascade.loc("level"), level);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        rc = [rc[1], rc[0]];
      }
      gl.viewport(0, 0, w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, out!.fbo);
      mask.use();
      bind(gl, 0, rc[1].tex[0], mask.loc("light"));
      bind(gl, 1, emission, mask.loc("emission"));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, out!.tex[0]);
      gl.generateMipmap(gl.TEXTURE_2D);
    },
  };
}
