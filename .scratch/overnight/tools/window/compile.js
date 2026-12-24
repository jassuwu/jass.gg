/* What a first visit pays: every program compiled from source nobody has seen. */
window.__compile = async (only) => {
  const G = await import('/src/scripts/window/glsl.ts?' + Date.now());
  const pairs = { trans: ['VERT', 'TRANSMITTANCE'], multi: ['VERT', 'MULTI'], skyview: ['VERT', 'SKYVIEW'], noise: ['VERT', 'NOISE'], clouds: ['VERT', 'CLOUDS'], scene: ['VERT', 'SCENE'], stars: ['STAR_V', 'STAR_F'], town: ['VERT', 'TOWN'], down: ['VERT', 'DOWN'], up: ['VERT', 'UP'], glass: ['VERT', 'GLASS'] };
  const gl = document.createElement('canvas').getContext('webgl2'), ext = gl.getExtension('KHR_parallel_shader_compile');
  const names = Object.keys(pairs).filter(k => G[pairs[k][1]] && (!only || only.includes(k)));
  const missing = Object.keys(pairs).filter(k => !G[pairs[k][1]]);
  const mk = n => { const p = gl.createProgram(); pairs[n].forEach((s, i) => { const sh = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER);
    gl.shaderSource(sh, i ? G[s].replace(/void main\(\)\{/, `void main(){if(gl_FragCoord.x<-${(1 + Math.random()).toFixed(8)})discard;`) : G[s]); gl.compileShader(sh); gl.attachShader(p, sh); }); gl.linkProgram(p); return p; };
  const out = {}, t0 = performance.now();
  const wait = async p => { while (!gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR)) await new Promise(r => setTimeout(r, 4)); };
  for (const n of names) { const t = performance.now(), p = mk(n); await wait(p); const ok = gl.getProgramParameter(p, gl.LINK_STATUS); out[n] = [Math.round(performance.now() - t), ok]; }
  const t1 = performance.now(); const all = names.map(mk); const block = performance.now() - t1; for (const p of all) await wait(p);
  gl.getExtension('WEBGL_lose_context').loseContext();
  return { out, serial: Math.round(t1 - t0), together: Math.round(performance.now() - t1), mainThread: Math.round(block), missing, exports: Object.keys(G) };
};
