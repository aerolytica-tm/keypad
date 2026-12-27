// The program's window: the 3D keypad, the settings for each key, setups, and saving to the keypad.
'use strict';
const P = window.KeyPad, M = window.KeyPadModel, D = window.KeyPadDevice, copyOf = M.copyOf, labelOf = M.labelOf;
const COLOURS = [['white', '#f4f7fa'], ['red', '#ff4a3d'], ['orange', '#ff9326'], ['yellow', '#ffe14a'], ['green', '#3ddc76'], ['cyan', '#45e0ee'], ['blue', '#4a90ff'], ['purple', '#ae6bff']];
const PARTS = [['ccw', 'Turn left'], ['press', 'Press'], ['cw', 'Turn right']];
const FIRST_APPS = ['File Explorer', 'Notepad', 'Calculator', 'Settings', 'Microsoft Edge', 'Snipping Tool', 'Task Manager', 'Paint'];
const KEY_NAMES = [{ value: 0, label: 'No key' }, ...P.KEY_LIST.map(k => ({ value: k.usage, label: k.label }))];
const cap = t => t[0].toUpperCase() + t.slice(1);
const when = d => d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform vec3 uEye,uR,uU,uFw,uBg,uGlow; uniform float uF,uPress,uLod,uLit[12],uAng[3],uTurn; uniform int uSel,uDown,uLed; uniform sampler2D uTex;
out vec4 o;
float rbox(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return min(max(q.x,q.y),0.)+length(max(q,0.))-r;}
float ext(float d,float y,float h,float r){vec2 w=vec2(d+r,abs(y)-h+r);return min(max(w.x,w.y),0.)+length(max(w,0.))-r;}
float shape(vec2 q){float d=min(rbox(q-vec2(1.88,3.82),vec2(1.88,3.22),.5),rbox(q-vec2(3.03,.93),vec2(3.03,.89),.88));vec2 c=q-vec2(3.76,1.82);if(c.x>-.4&&c.y>-.4&&c.x<.76&&c.y<.76)d=min(d,.76-length(c-.76));return d;}
vec2 cell(vec2 q){return vec2(clamp(floor((q.x-.89)/1.14+.5),0.,2.),clamp(floor((q.y-2.81)/1.12+.5),0.,3.));}
int keyId(vec2 c){return int(c.x)*4+4-int(c.y);}
float dialX(int i){return i==0?1.08:i==1?2.93:5.18;}
vec3 turn(vec3 v){float c=cos(uTurn),n=sin(uTurn);return vec3(c*v.x+n*v.z,v.y,c*v.z-n*v.x);}
float dialR(int i){return i==2?.54:.36;}
float dialZ(int i){return i==2?.61:.6;}
vec2 map(vec3 p){
  vec2 q=p.xz+vec2(3.03,3.54);
  vec2 r=vec2(ext(shape(q),p.y-.27,.23,.07),1.);
  float nub=ext(rbox(q-vec2(-.02,4.94),vec2(.07,.2),.05),p.y-.27,.08,.03);if(nub<r.x)r=vec2(nub,4.);
  vec2 c=cell(q);vec2 k=q-vec2(.89,2.81)-c*vec2(1.14,1.12);float y=p.y-.72;if(keyId(c)==uDown)y+=uPress*.13;
  float t=clamp(y+.25,0.,.5);float key=ext(rbox(k,vec2(.51,.49)-t*.09,.13),y,.25,.05)*.96;if(key<r.x)r=vec2(key,2.);
  for(int i=0;i<3;i++){vec2 a=q-vec2(dialX(i),dialZ(i));float l=length(a);float R=dialR(i);float kn=l<R+.06?.012*smoothstep(.62,.7,p.y)*(1.-smoothstep(1.02,1.1,p.y))*sin(atan(a.y,a.x)*(i==2?64.:44.)):0.;
    float d=ext(l-R+kn,p.y-.86,.34,.05)*.9;if(d<r.x)r=vec2(d,3.);}
  if(p.y<r.x)r=vec2(p.y,0.);
  return r;}
vec3 nrm(vec3 p){vec2 e=vec2(.0025,-.0025);return normalize(e.xyy*map(p+e.xyy).x+e.yyx*map(p+e.yyx).x+e.yxy*map(p+e.yxy).x+e.xxx*map(p+e.xxx).x);}
void main(){
  vec2 s=(2.*gl_FragCoord.xy-uRes)/uRes.y;vec3 rd=normalize(uFw*uF+uR*s.x+uU*s.y);
  float t=max(0.,(uEye.y-1.28)/-rd.y);vec2 h=vec2(1.,-1.);
  for(int i=0;i<110;i++){h=map(uEye+rd*t);if(h.x<.0012*(1.+t*.05)||t>60.)break;t+=h.x*.92;}
  if(t>60.||rd.y>-.01){o=vec4(uBg,1.);return;}
  vec3 p=uEye+rd*t,n=nrm(p),L=turn(normalize(vec3(-.5,.85,-.28)));vec2 q=p.xz+vec2(3.03,3.54);
  float sh=1.,st=.03;for(int i=0;i<60;i++){float d=map(p+n*.012+L*st).x;sh=min(sh,.5+.5*d/(.11*st+.004));if(sh<0.||st>6.)break;st+=clamp(d*.8,.015,.16);}sh=clamp(sh,0.,1.);sh=sh*sh*(3.-2.*sh);
  float ao=0.,w=1.;for(int i=1;i<6;i++){float e=.09*float(i);ao+=(e-map(p+n*e).x)*w;w*=.72;}ao=clamp(1.-ao*1.15,0.,1.);
  if(h.y<.5){float far=smoothstep(3.6,6.2,length(p.xz));float g=mix(mix(.74,1.,sh)*mix(.7,1.,ao),1.,far);o=vec4(uBg*g,1.);return;}
  vec3 al=vec3(.012,.0135,.016),ink=vec3(.62,.67,.72);float f0=.05,gl=0.,em=0.;vec2 c=cell(q);int id=keyId(c);vec2 k=q-vec2(.89,2.81)-c*vec2(1.14,1.12);
  float top=smoothstep(.93,.99,n.y);float lab=textureLod(uTex,q/vec2(6.06,7.08),uLod).r*top;float lit=uLit[id-1];
  if(h.y<1.5){float d=rbox(k,vec2(.51,.49),.13);gl=lit*exp(-max(d,0.)*9.)*top*1.5;
    for(int i=0;i<3;i++){vec2 b=abs(q-vec2(1.5+.42*float(i),1.86));float e=max(b.x,b.y);if(e<.05)em=(i==uLed?1.:.06)*top;else if(i==uLed)em=max(em,.35*exp(-(e-.05)*16.)*top);
      if(uSel==101+i){float ring=abs(length(q-vec2(dialX(i),dialZ(i)))-dialR(i)-.05);al=mix(al,vec3(1.),smoothstep(.04,.025,ring)*top);}}}
  else if(h.y<2.5){al=vec3(.028,.031,.036);ink=vec3(1.);gl=lit*exp(-max(p.y-.5,0.)*9.)*(1.-top)*.9;if(id==uSel){al=vec3(.86,.88,.9);ink=vec3(.01);lab=pow(lab,.6);}}
  else{al=vec3(.3,.315,.33);f0=.5;lab=0.;for(int i=0;i<3;i++){vec2 a=q-vec2(dialX(i),dialZ(i));if(length(a)<dialR(i)+.1&&h.y<3.5){float an=uAng[i];vec2 m=vec2(cos(an)*a.x+sin(an)*a.y,-sin(an)*a.x+cos(an)*a.y);al=mix(al,vec3(.015),top*smoothstep(.03,.02,rbox(m-vec2(0.,.17-dialR(i)),vec2(.022,.09),.02)));}}}
  vec3 v=-rd,rf=reflect(rd,n);float nv=clamp(dot(n,v),0.,1.),fr=f0+(1.-f0)*pow(1.-nv,5.)*.55;
  float box=smoothstep(.72,.95,dot(rf,turn(normalize(vec3(-.35,.8,-.55)))));float rough=h.y>2.5?1.:.3;float env=mix(.12,.8,smoothstep(-.3,.9,rf.y))+box*1.7*mix(.4,1.,sh);
  vec3 col=al*(max(dot(n,L),0.)*sh*1.05+(.35+.35*n.y)*ao*.75+.05)+env*fr*mix(.35,1.,ao)*.55*rough;
  col=mix(col,ink,clamp(lab,0.,1.));col+=uGlow*gl+vec3(.12,.32,1.)*em;
  o=vec4(pow(clamp(col,0.,1.),vec3(1./2.2)),1.);}`;
const DIALS = [108, 293, 518], VIEW = { yaw: -0.24, pitch: 1.02 }, TOP = { yaw: 0, pitch: 1.553 };
const WAYS = ['up', 'right', 'down', 'left'];
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]], dot = (a, b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2], unit = a => { const l = Math.hypot(...a); return a.map(x => x / l); };
function camera(v, w, h, turn = 0) {
  const D = 15.6 * (1 + 0.13 * Math.sin(2 * (v.yaw - turn)) ** 2) * Math.max(1, 1.08 * h / w), c = Math.cos(v.pitch), dir = [Math.sin(v.yaw) * c, Math.sin(v.pitch), Math.cos(v.yaw) * c], aim = [0.12 * Math.sin(turn), 0.3, 0.12 * Math.cos(turn)];
  const eye = dir.map((x, i) => aim[i] + x * D), fw = dir.map(x => -x), rt = unit(cross(fw, [0, 1, 0])), up = cross(rt, fw), F = 3.75;
  return { eye, fw, rt, up, F, at: (u, y, z) => { const p = [u / 100 - 3.03 - eye[0], y - eye[1], z / 100 - 3.54 - eye[2]], q = dot(p, fw) / F; return [w / 2 + dot(p, rt) / q * h / 2, h / 2 - dot(p, up) / q * h / 2]; } };
}

class App {
  constructor() {
    this.state = { setups: [{ name: 'Everyday', layers: M.blankLayers() }], current: 0, fresh: true, lights: [null, null, null], opens: {},
      history: [], layer: 0, sel: 'k4', part: 'cw', lit: {}, menu: false, review: false, asking: null, clip: null, listening: false, message: '', notice: '', bad: false,
      connected: false, busy: '', pad: null, startup: false, keyboard: 'uk', apps: null, appSearch: '',
      view: VIEW, turn: 0, mode3: 'angle', size: [700, 530], flat: false, dragging: false };
    this.timers = []; this.now = { lit: Array(12).fill(0), ang: [0, 0, 0], press: 0, down: 0, turn: 0, view: VIEW }; this.goal = VIEW;
    this.canvasRef = e => { this.canvas = e; }; this.stageRef = e => { this.stage = e; };
    this.render = View(document.getElementById('layout'), document.getElementById('app'));
  }
  setup_() { return this.state.setups[this.state.current]; }
  setState(f) {
    this.state = { ...this.state, ...(typeof f === 'function' ? f(this.state) : f) };
    if (this.drawing) return; this.drawing = true;
    queueMicrotask(() => { this.drawing = false; this.render(this.values()); this.kick(); });
  }

  // ---- starting, and the saved file ----
  async start() {
    this.render(this.values());
    try { this.draw3d(); } catch (e) { this.gl = null; this.setState({ flat: true }); }
    new ResizeObserver(() => { const w = this.stage ? this.stage.clientWidth : 0; if (w && w !== this.state.size[0]) this.setState({ size: [w, 530] }); }).observe(document.getElementById('app'));
    if (this.stage) this.setState({ size: [this.stage.clientWidth, 530] });
    Link.on('pad', e => { this.setState({ connected: e.connected, ...(e.connected ? {} : { pad: null }) }); if (e.connected) this.settleThenRead(); });
    Link.on('startup', e => this.setState({ startup: e.on }));
    Link.on('openFailed', e => this.say(e.why, true));
    Link.on('stopped', () => this.setState({ connected: false, pad: null, stopped: true, notice: 'KeyPad has stopped. Close this window and open KeyPad again from the Start menu.', bad: true }));
    try {
      await Link.start(); const boot = await Link.ask('load');
      this.setState({ startup: boot.startup, keyboard: boot.keyboard, connected: boot.connected });
      if (boot.practice) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'practice.js'; s.onload = ok; s.onerror = no; document.head.append(s); });
      if (boot.settings) {
        try { this.load(JSON.parse(boot.settings)); }
        catch (e) { await Link.ask('setAside'); this.say('Your saved setups couldn’t be read, so a new one was started. The old file was kept.', true); }
      }
      this.loaded = true;
      if (boot.connected) await this.readPad();
    } catch (e) { this.say(e.message, true); }
    this.setState({});
  }
  load(d) {
    const setups = d.setups.map(M.clean); if (!setups.length) throw new Error('No setups');
    const lights = [0, 1, 2].map(i => { const l = d.lights && d.lights[i]; if (!l) return null; P.encodeLight(i, l.mode, l.colour); return { mode: l.mode, colour: l.colour }; });
    const opens = {}; for (const [k, a] of Object.entries(d.opens || {})) if (/^[0-2] \w+$/.test(k) && P.CONTROLS.some(c => c.id === k.slice(2)) && !M.problem({ type: 'open', ...a })) opens[k] = { kind: a.kind, target: a.target, title: String(a.title || '') };
    const turn = [0, 1, 2, 3].includes(d.turn) ? d.turn : 0;
    this.setState({ setups, current: setups[d.current] ? d.current : 0, fresh: !!d.fresh, lights, opens, turn });
    this.look('angle', turn); this.now.turn = turn * Math.PI / 2; this.now.view = this.goal; this.setState({ view: this.goal });
  }
  keep(now) {
    if (!this.loaded || this.state.stopped) return Promise.resolve(); clearTimeout(this.saving);
    const go = () => { const s = this.state; return Link.ask('save', { text: JSON.stringify({ version: 1, setups: s.setups, current: s.current, fresh: s.fresh, lights: s.lights, opens: s.opens, turn: ((s.turn % 4) + 4) % 4 }, null, 1) }); };
    if (now) return go();
    this.saving = setTimeout(() => go().catch(e => this.say('Your changes couldn’t be saved on this PC: ' + e.message, true)), 400);
  }
  say(notice, bad = false) { this.setState({ notice, bad }); }

  // ---- the keypad ----
  settleThenRead() { clearTimeout(this.soon); this.soon = setTimeout(() => this.readPad(), 900); }
  async readPad() {
    if (this.state.busy) return; this.setState({ busy: 'Reading the keypad' });
    try {
      const pad = M.fromPad(await D.read(await Link.pad()), this.state.opens);
      this.setState({ pad, ...(this.state.bad ? { notice: '' } : {}) });
      if (this.state.fresh) { this.setState(s => ({ setups: s.setups.map((x, i) => (i === s.current ? { ...x, layers: copyOf(pad.layers) } : x)), fresh: false, history: [] })); this.keep(); }
    } catch (e) { this.setState({ pad: null }); if (this.state.connected) this.say('The keypad couldn’t be read. ' + e.message + '.', true); }
    this.setState({ busy: '' });
  }
  async save() {
    if (this.state.busy) return;
    this.setState({ review: false, busy: 'Saving to the keypad' }); let touched = false;
    try {
      // Work from what the keypad holds right now, not from when the window opened.
      const layers = copyOf(this.setup_().layers), device = await Link.pad(), before = M.fromPad(await D.read(device), this.state.opens);
      const { changes, blocked } = M.compare(layers, before, this.state.lights, this.state.opens);
      if (blocked.length) { this.setState({ pad: before }); throw new Error(blocked[0].where + ': ' + blocked[0].why); }
      const asked = this.asked; if (JSON.stringify(changes.map(c => [c.where, c.was, c.now])) !== asked) { this.setState({ pad: before, busy: '' }); this.say('The keypad had changed since you looked, so nothing was saved. Check the list and save again.'); return; }
      await Link.ask('addCopy', { text: JSON.stringify({ readAt: new Date().toISOString(), layers: before.replies, lights: this.state.lights, opens: this.state.opens }) });
      const sent = changes.filter(c => c.messages); let result = { after: before.replies, wrong: [], others: [] };
      if (sent.length) { touched = true; result = await M.write(device, sent, before); }
      const opens = M.opensOf(layers), taken = await Link.ask('opens', { list: M.openItems(opens) });
      const lights = this.state.lights.map((l, i) => { const c = changes.find(x => x.kind === 'light' && x.layer === i); return c ? c.light : l; });
      this.setState({ opens, lights, pad: M.fromPad(result.after, opens) }); await this.keep(true);
      const trouble = [result.wrong.length && 'Not saved correctly: ' + result.wrong.join('; '), result.others.length && 'Changed unexpectedly: ' + result.others.join('; '), taken.length && 'Another program already uses the key press for: ' + taken.join('; ')].filter(Boolean);
      if (trouble.length) this.say(trouble.join('. ') + '.', true);
      else this.say(changes.some(c => c.kind === 'light') ? 'Saved. Every key was read back and is correct. The keypad can’t report its lights, so check those by eye.' : 'Saved. Every key was read back and is correct.');
    } catch (e) {
      this.setState({ busy: '' }); if (touched) await this.readPad();
      this.say((touched ? 'Saving didn’t finish, so some keys may have changed. ' : 'Nothing was saved. ') + e.message + '.', true);
    }
    this.setState({ busy: '' });
  }

  // ---- setups ----
  use(setup, text) { this.setState(s => ({ setups: [...s.setups, setup], current: s.setups.length, history: [], menu: false, asking: null, fresh: false, notice: text || '', bad: false })); this.keep(); }
  ask(asking) { this.setState({ asking, menu: false }); }
  menu() {
    const cur = this.setup_(), trouble = e => { this.setState({ menu: false }); this.say(e.message, true); };
    return [
      ['New setup', () => this.ask({ title: 'New setup', text: 'It starts empty.', name: 'New setup', button: 'Create', go: n => this.use({ name: n, layers: M.blankLayers() }) })],
      ['Duplicate this setup', () => this.ask({ title: 'Duplicate this setup', name: (cur.name + ' copy').slice(0, 60), button: 'Duplicate', go: n => this.use({ name: n, layers: copyOf(cur.layers) }) })],
      ['Rename this setup', () => this.ask({ title: 'Rename this setup', name: cur.name, button: 'Rename', go: n => { this.setState(s => ({ asking: null, setups: s.setups.map((x, i) => (i === s.current ? { ...x, name: n } : x)) })); this.keep(); } })],
      ...(this.state.setups.length > 1 ? [['Delete this setup', () => this.ask({ title: `Delete “${cur.name}”?`, text: 'This can’t be undone. The keypad itself doesn’t change.', button: 'Delete', go: () => { this.setState(s => ({ asking: null, history: [], setups: s.setups.filter((_, i) => i !== s.current), current: 0 })); this.keep(); } })]] : []),
      ...(this.state.pad ? [['New setup from the keypad', () => this.use({ name: 'Keypad, ' + when(new Date()), layers: copyOf(this.state.pad.layers) }, 'This setup is what the keypad holds now.')]] : []),
      ['Go back to an earlier copy', async () => {
        try {
          const list = await Link.ask('copies');
          this.ask({ title: 'Earlier copies of the keypad', text: list.length ? 'One is kept before every save. Choosing one adds it as a setup. The keypad changes only when you save.' : 'There aren’t any yet. One is kept before every save.',
            list: list.map(f => { const t = f.match(/^(\d+)-(\d+)-(\d+)-(\d\d)(\d\d)/), d = new Date(+t[1], t[2] - 1, +t[3], +t[4], +t[5]); return { label: when(d), pick: async () => {
              try { const c = JSON.parse(await Link.ask('readCopy', { name: f })), l = M.fromPad(c.layers, c.opens || {}).layers; (c.lights || []).forEach((x, i) => { l[i].light = x; }); this.use(M.clean({ name: 'Copy, ' + when(d), layers: l }), 'This is an earlier copy. Save it to the keypad to put it back.'); } catch (e) { trouble(e); } } }; }) });
        } catch (e) { trouble(e); }
      }],
      ['Open a setup from a file', async () => { this.setState({ menu: false }); try { const t = await Link.ask('import'); if (t) { let d; try { d = JSON.parse(t.replace(/^\uFEFF/, '')); } catch (e) { throw new Error('That file isn’t a KeyPad setup'); } this.use(M.clean(d)); } } catch (e) { trouble(e); } }],
      ['Save this setup to a file', async () => { this.setState({ menu: false }); try { const f = await Link.ask('export', { name: cur.name.replace(/[^\w ,-]+/g, '_') + '.keypad.json', text: JSON.stringify(cur, null, 2) }); if (f) this.say('Saved to ' + f); } catch (e) { trouble(e); } }],
    ].map(([label, run]) => ({ label, run }));
  }
  async findApps() { if (this.finding) return; this.finding = true; try { const seen = new Set(); this.setState({ apps: (await Link.ask('apps')).filter(a => a.name && a.id && !seen.has(a.name) && seen.add(a.name)).sort((a, b) => a.name.localeCompare(b.name)) }); } catch (e) { this.finding = false; } }

  // ---- drawing the keypad ----
  draw3d() {
    const gl = this.canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true }); if (!gl) throw new Error('No WebGL');
    const prog = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(p,0.,1.);}'], [gl.FRAGMENT_SHADER, FRAG]]) {
      const sh = gl.createShader(type); gl.shaderSource(sh, code); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      gl.attachShader(prog, sh);
    }
    gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog); this.u = n => gl.getUniformLocation(prog, n);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.ink = document.createElement('canvas'); this.gl = gl;
  }
  // The words on the keys and under the dials, drawn once and laid over the model.
  letter() {
    const cur = this.setup_().layers[this.state.layer], side = ((this.state.turn % 4) + 4) % 4, all = side + JSON.stringify(cur.bindings); if (all === this.words) return; this.words = all;
    const S = 2.8, c = this.ink; c.width = 606 * S; c.height = 708 * S; const x = c.getContext('2d'); x.fontStretch = 'semi-condensed'; x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height); x.scale(S, S);
    const upright = (cx, cy, draw) => { x.save(); x.translate(cx, cy); x.rotate(-side * Math.PI / 2); x.translate(-cx, -cy); draw(); x.restore(); };
    const fit = (t, w) => { if (x.measureText(t).width <= w) return t; while (t && x.measureText(t + '…').width > w) t = t.slice(0, -1); return t + '…'; };
    for (let k = 1; k <= 12; k++) {
      const left = 46 + Math.floor((k - 1) / 4) * 114, top = 236 + (3 - (k - 1) % 4) * 112, label = labelOf(cur.bindings['k' + k]);
      upright(left + 43, top + 45, () => {
      x.textAlign = 'left'; x.fillStyle = '#a0a0a0'; x.font = "500 15px Bahnschrift, sans-serif"; x.fillText(k, left + 4, top + 21);
      x.fillStyle = label ? '#fff' : '#909090'; let px = 20; const face = () => { x.font = '600 ' + px + "px Bahnschrift, sans-serif"; }; face(); while (px > 14 && (label || '').split(' ').some(w => x.measureText(w).width > 84)) { px--; face(); }
      const lines = ['']; for (const w of (label || 'Not set').split(' ')) { const j = lines[lines.length - 1]; if (j && x.measureText(j + ' ' + w).width > 84) lines.push(w); else lines[lines.length - 1] = j ? j + ' ' + w : w; }
      const show = lines.slice(0, 3); show.forEach((t, i) => x.fillText(fit(t, 84), left + 4, top + 80 - (show.length - 1 - i) * 20));
      });
    }
    x.textAlign = 'center'; x.font = "500 15.5px Bahnschrift, sans-serif";
    DIALS.forEach((u, i) => {
      const across = side % 2, cx = side === 1 ? [170, 353, 420][i] : side === 3 ? [205, 380, 440][i] : side === 2 && i === 2 ? 508 : u, cy = across ? (i === 2 && side === 1 ? 108 : 91) : side === 2 ? (i === 2 ? 147 : 151) : i === 2 ? 144 : 145, gap = side || i === 2 ? 15.5 : 17.5;
      upright(cx, cy, () => PARTS.forEach(([p], j) => { const t = labelOf(cur.bindings['d' + (i + 1) + p]); x.fillStyle = t ? '#fff' : '#909090'; x.fillText(fit(['↺ ', '● ', '↻ '][j] + (t || 'Not set'), i === 2 && !across ? 130 : 150), cx, cy + 5 + (j - 1) * gap); }));
    });
    x.textAlign = 'left'; x.font = "500 14px Bahnschrift, sans-serif"; x.fillStyle = '#c0c0c0'; [1, 2, 3].forEach(i => upright(120.5 + i * 42, 186, () => x.fillText(i, 117 + i * 42, 191)));
    const gl = this.gl; gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D);
  }
  kick() { if (this.gl && !this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.step(); }); }
  step() {
    const s = this.state, n = this.now, light = (this.setup_().layers[s.layer].light || { mode: 'off', colour: 'white' }), f = still() ? 1 : 0.24; let busy = false;
    const go = (a, b, e = 0.004) => { const d = b - a; if (Math.abs(d) < e || f === 1) return b; busy = true; return a + d * f; };
    n.lit = n.lit.map((v, i) => go(v, light.mode === 'backlight' || (light.mode !== 'off' && s.lit[i + 1]) ? 1 : 0));
    n.ang = n.ang.map((v, i) => go(v, s.sel === 'd' + (i + 1) ? { ccw: -0.7, press: 0, cw: 0.7 }[s.part] : 0));
    n.turn = go(n.turn, s.turn * Math.PI / 2, 0.0008);
    n.press = go(n.press, this.pressing ? 1 : 0);
    const v = { yaw: go(n.view.yaw, this.goal.yaw, 0.0008), pitch: go(n.view.pitch, this.goal.pitch, 0.0008) }, turned = v.yaw !== n.view.yaw || v.pitch !== n.view.pitch; n.view = v;
    this.paint(busy || s.dragging ? 1 : Math.min(3, Math.max(2, devicePixelRatio || 1)));
    if (turned) this.setState({ view: v });
    if (busy) this.kick();
  }
  paint(scale) {
    const gl = this.gl, c = this.canvas, s = this.state, [w, h] = [this.stage.clientWidth || s.size[0], 530], W = Math.round(w * scale), H = Math.round(h * scale), n = this.now, u = this.u;
    this.letter(); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } gl.viewport(0, 0, W, H);
    const m = camera(n.view, w, h, n.turn), light = (this.setup_().layers[s.layer].light || { mode: 'off', colour: 'white' }), hex = COLOURS.find(x => x[0] === light.colour)[1];
    gl.uniform2f(u('uRes'), W, H); gl.uniform3fv(u('uEye'), m.eye); gl.uniform3fv(u('uR'), m.rt); gl.uniform3fv(u('uU'), m.up); gl.uniform3fv(u('uFw'), m.fw); gl.uniform1f(u('uF'), m.F);
    gl.uniform3f(u('uBg'), 236 / 255, 239 / 255, 241 / 255); gl.uniform3fv(u('uGlow'), [1, 3, 5].map(i => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2)));
    gl.uniform1fv(u('uLit'), n.lit); gl.uniform1fv(u('uAng'), n.ang.map(a => a - n.turn)); gl.uniform1f(u('uTurn'), n.turn); gl.uniform1f(u('uPress'), n.press); gl.uniform1i(u('uDown'), n.down); gl.uniform1i(u('uLed'), s.layer);
    gl.uniform1i(u('uSel'), s.sel[0] === 'k' ? +s.sel.slice(1) : 100 + +s.sel[1]); gl.uniform1f(u('uLod'), Math.max(0, Math.log2(280 / (H / 7.7)) - 0.3));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  press(k) { this.now.down = k; this.pressing = true; setTimeout(() => { this.pressing = false; this.kick(); }, 130); }
  look(mode3, turn = this.state.turn) {
    const g = mode3 === 'top' ? TOP : VIEW, side = ((turn % 4) + 4) % 4;
    this.goal = { yaw: (side === 2 ? g.yaw / 2 : g.yaw) + turn * Math.PI / 2, pitch: mode3 === 'top' ? g.pitch : [1.02, 1.2, 1.3, 1.2][side] };
    const moved = turn !== this.state.turn; this.setState({ mode3, turn }); if (moved) this.keep(); this.kick();
  }

  // ---- editing ----
  id() { const s = this.state; return s.sel[0] === 'k' ? s.sel : s.sel + s.part; }
  change(edit, group) {
    this.setState(s => {
      const old = s.setups[s.current].layers, layers = copyOf(old); edit(layers[s.layer]);
      return { setups: s.setups.map((x, i) => (i === s.current ? { ...x, layers } : x)), fresh: false, group: group || null, message: '', history: group && s.group === group ? s.history : [...s.history, old].slice(-40) };
    });
    this.keep();
  }
  put(id, action) { this.change(l => { if (action) l.bindings[id] = { label: '', action }; else delete l.bindings[id]; }); }
  set(patch, group) { const id = this.id(); this.change(l => { Object.assign(l.bindings[id].action, patch); }, group && group + id + this.state.layer); }
  flash(n) {
    const l = this.setup_().layers[this.state.layer].light, mode = l ? l.mode : 'off';
    if (mode === 'backlight' || mode === 'off') return;
    (this.runs || []).forEach(clearTimeout); this.runs = [];
    const run = [n], by = mode === 'shock' ? 1 : -1;
    if (mode !== 'press' && !still()) for (let i = n + by; i >= 1 && i <= 12; i += by) run.push(i);
    run.forEach((k, i) => this.runs.push(setTimeout(() => this.setState({ lit: { [k]: 1 } }), i * 90)));
    this.runs.push(setTimeout(() => this.setState({ lit: {} }), run.length * 90 + 500));
  }

  // Everything the page's layout shows.
  values() {
    const s = this.state, setup = this.setup_(), cur = setup.layers[s.layer], id = this.id(), bound = cur.bindings[id], a = bound ? bound.action : { type: 'none' };
    const light = cur.light || { mode: '', colour: 'blue' }, hex = n => COLOURS.find(c => c[0] === n)[1], side = ((s.turn % 4) + 4) % 4;
    const LIGHTS = { off: 'off', backlight: 'always on', press: 'pressed key only', shock: 'ripple ' + WAYS[side], shock2: 'ripple ' + WAYS[(side + 2) % 4] };
    const sayLight = l => (!l ? 'not known' : l.mode === 'off' ? 'off' : l.colour + ', ' + LIGHTS[l.mode]);
    const { changes, blocked } = s.pad ? M.compare(setup.layers, s.pad, s.lights, s.opens) : { changes: [], blocked: [] };
    const n = changes.length, ready = !s.busy && s.pad && n && !blocked.length;
    const saveLabel = s.busy ? s.busy + '…' : !s.connected ? 'Connect the keypad to save' : !s.pad ? 'Read the keypad again' : blocked.length ? 'Finish ' + blocked[0].where.replace(/^K|^D/, x => x.toLowerCase()) : n ? 'Save ' + n + (n === 1 ? ' change' : ' changes') + ' to keypad' : 'Keypad is up to date';
    const retry = !s.busy && s.connected && !s.pad, fix = !s.busy && blocked.length && blocked[0].id;
    const pill = on => ({ on: String(on), bg: on ? '#16191d' : '#eef1f3', ink: on ? '#ffffff' : '#16191d', edge: on ? '#16191d' : '#eef1f3' });
    const choose = sel => ({ sel, listening: false, message: '', appSearch: '' });
    const text = a.text || '', used = a.type === 'text' ? [...text].length + (a.enter ? 1 : 0) : 0, over = used > P.MAX_TEXT;
    const steps = a.type === 'keys' ? a.steps : [], setSteps = f => { const x = copyOf(steps); f(x); this.set({ steps: x, ...(x.length < 2 ? { delay: 0 } : {}) }); };
    const start = { text: { type: 'text', text: '', layout: s.keyboard, enter: false }, keys: { type: 'keys', steps: [{ mods: 1, usage: 6 }], delay: 0 }, media: { type: 'media', id: 'play' }, mouse: { type: 'mouse', id: 'left' }, open: { type: 'open', kind: 'app', target: '', title: '' }, none: null };
    const cam = camera(s.view, s.size[0], s.size[1], this.now.turn);
    const spot = (u, v, w, h, y) => { const p = [[-w, -h], [w, -h], [w, h], [-w, h]].flatMap(([c, b]) => y.map(z => cam.at(u + c, z, v + b))), xs = p.map(q => q[0]), ys = p.map(q => q[1]), x = Math.min(...xs), t = Math.min(...ys); return { x: Math.round(x), y: Math.round(t), w: Math.round(Math.max(...xs) - x), h: Math.round(Math.max(...ys) - t) }; };
    const nameAt = k => labelOf(cur.bindings[k]), dialSays = d => 'Dial ' + d + '. ' + PARTS.map(([p, l]) => l + ': ' + (nameAt('d' + d + p) || 'not set')).join('. ');
    const ORDER = [4, 8, 12, 3, 7, 11, 2, 6, 10, 1, 5, 9];
    const hot = s.flat ? [] : [...DIALS.map((u, i) => ({ ...spot(u, i === 2 ? 61 : 60, i === 2 ? 54 : 36, i === 2 ? 54 : 36, [0.5, 1.2]), on: String(s.sel === 'd' + (i + 1)), tip: 'Dial ' + (i + 1), aria: dialSays(i + 1), pick: () => this.setState(choose('d' + (i + 1))) })),
      ...ORDER.map((k, i) => ({ ...spot(89 + (i % 3) * 114, 281 + Math.floor(i / 3) * 112, 44, 42, [0.97]), on: String(s.sel === 'k' + k), tip: nameAt('k' + k) || 'Key ' + k, aria: 'Key ' + k + ': ' + (nameAt('k' + k) || 'not set'), pick: () => { this.press(k); this.setState(choose('k' + k)); this.flash(k); } }))];
    if (a.type === 'open' && a.kind === 'app' && !s.apps && this.loaded) this.findApps();
    const seek = s.appSearch.trim().toLowerCase(), all = s.apps || [], hits = seek ? all.filter(x => x.name.toLowerCase().includes(seek)).sort((x, y) => y.name.toLowerCase().startsWith(seek) - x.name.toLowerCase().startsWith(seek)) : [...FIRST_APPS.map(f => all.find(x => x.name === f)).filter(Boolean), ...all.filter(x => !FIRST_APPS.includes(x.name))];
    const shown = hits.slice(0, 8), mine = a.type === 'open' && a.kind === 'app' && a.target ? { name: a.title || a.target, id: a.target } : null;
    if (mine && !seek && !shown.some(x => x.id === mine.id)) { shown.unshift(mine); shown.length = Math.min(8, shown.length); }
    const openWrong = a.type === 'open' && (a.target || '').trim() ? M.problem(a) : '', q = s.asking;
    return {
      padLabel: s.stopped ? 'KeyPad has stopped' : s.busy ? s.busy : s.connected ? 'Keypad connected' : 'Keypad not connected', padDot: s.connected ? '#1d7a46' : '#98a2ab',
      notice: s.notice, noticeBg: s.bad ? '#fbe3e1' : '#e1f2e8', closeNotice: () => this.setState({ notice: '' }),
      setupName: setup.name, menuOpen: s.menu, menuExpanded: String(s.menu), toggleMenu: () => this.setState({ menu: !s.menu }),
      setups: s.setups.map((x, i) => ({ name: x.name, pick: () => { this.setState({ current: i, menu: false, history: [], group: null, message: '', notice: '' }); this.keep(); }, bg: i === s.current ? '#e6eaed' : 'transparent', weight: i === s.current ? 600 : 400 })), menuItems: s.menu ? this.menu() : [],
      undo: () => { this.setState(x => ({ setups: x.setups.map((y, i) => (i === x.current ? { ...y, layers: x.history[x.history.length - 1] } : y)), history: x.history.slice(0, -1), group: null, message: '' })); this.keep(); }, noUndo: !s.history.length, undoOpacity: s.history.length ? 1 : 0.5,
      openReview: () => {
        if (retry) return this.readPad();
        if (fix) return this.setState({ layer: blocked[0].layer, ...(blocked[0].id[0] === 'k' ? { sel: blocked[0].id } : { sel: blocked[0].id.slice(0, 2), part: blocked[0].id.slice(2) }), message: blocked[0].why + '.' });
        this.asked = JSON.stringify(changes.map(c => [c.where, c.was, c.now])); this.setState({ review: true, menu: false });
      },
      closeReview: () => this.setState({ review: false }), reviewing: s.review && ready,
      changes: s.review ? changes.map(c => (c.kind === 'light' ? { where: c.where, was: sayLight(c.was), now: sayLight(c.now) } : { where: c.where[0] + c.where.slice(1), was: c.was, now: c.now })) : [],
      noChanges: !(ready || retry || fix), saveLabel, saveBg: ready || retry ? '#16191d' : '#e6eaed', saveInk: ready || retry ? '#ffffff' : '#4b545d', save: () => this.save(),
      layers: setup.layers.map((l, i) => ({ label: 'Layer ' + (i + 1), on: String(i === s.layer), bg: i === s.layer ? '#ffffff' : 'transparent', dot: !l.light ? 'transparent' : l.light.mode === 'off' ? '#4b545d' : hex(l.light.colour), pick: () => this.setState({ layer: i, lit: {}, listening: false, message: '' }) })),
      leds: [0, 1, 2].map(i => ({ label: 'L' + (i + 1), x: 144 + i * 40, fill: i === s.layer ? '#6ea4ff' : '#3a4047', glow: i === s.layer ? '0 0 10px #6ea4ff' : 'none' })),
      dials: [1, 2, 3].map(d => { const g = p => nameAt('d' + d + p) || 'Not set', on = s.sel === 'd' + d; return { x: [42, 227, 452][d - 1], size: d === 3 ? 93 : 62, on: String(on), ring: on ? '#ffffff' : '#3a4047', left: '↺ ' + g('ccw'), press: '● ' + g('press'), right: '↻ ' + g('cw'), aria: dialSays(d), pick: () => this.setState(choose('d' + d)) }; }),
      keys: ORDER.map((k, i) => {
        const on = s.sel === 'k' + k, label = nameAt('k' + k), lit = light.mode === 'backlight' || (light.mode && light.mode !== 'off' && s.lit[k]), c = hex(light.colour);
        return { n: k, on: String(on), x: 38 + (i % 3) * 114, y: 232 + Math.floor(i / 3) * 112, label: label || 'Not set', ink: label ? '#ffffff' : '#b9c1c8', edge: on ? '#ffffff' : '#434a52', glow: lit ? '0 0 14px 2px ' + c + ', 0 0 0 2px ' + c : 'none', aria: 'Key ' + k + ': ' + (label || 'not set'), pick: () => { this.setState(choose('k' + k)); this.flash(k); } };
      }),
      is3d: !s.flat, isFlat: s.flat, canvasRef: this.canvasRef, stageRef: this.stageRef, hot, grab: s.dragging ? 'grabbing' : 'grab',
      viewAngle: () => this.look('angle'), viewTop: () => this.look('top'), angled: String(s.mode3 === 'angle'), above: String(s.mode3 === 'top'),
      rotateLeft: () => this.look(s.mode3 || 'angle', s.turn - 1), rotateRight: () => this.look(s.mode3 || 'angle', s.turn + 1),
      turnNote: ['Drag the keypad to look around it', 'Dials on the right. Drag to look around', 'Dials at the bottom. Drag to look around', 'Dials on the left. Drag to look around'][side], rippleA: 'Ripple ' + WAYS[side] + ' from my key', rippleB: 'Ripple ' + WAYS[(side + 2) % 4] + ' from my key',
      dragStart: e => { if (e.button === 0) this.from = { x: e.clientX, y: e.clientY, view: this.now.view }; },
      dragMove: e => {
        const d = this.from, base = s.turn * Math.PI / 2; if (!d) return; if (!e.buttons) { this.from = null; return this.setState({ dragging: false }); }
        const dx = e.clientX - d.x, dy = e.clientY - d.y;
        if (!s.dragging) { if (Math.hypot(dx, dy) < 6) return; try { this.stage.setPointerCapture(e.pointerId); } catch (x) {} this.setState({ dragging: true, mode3: '' }); }
        this.goal = { yaw: Math.max(base - 1.2, Math.min(base + 1.2, d.view.yaw - dx * 0.007)), pitch: Math.max(0.45, Math.min(1.553, d.view.pitch + dy * 0.006)) }; this.now.view = this.goal; this.setState({ view: this.goal });
      },
      dragEnd: () => { this.from = null; if (this.state.dragging) this.setState({ dragging: false }); },
      lightTitle: 'Layer ' + (s.layer + 1) + ' lights', lightMode: light.mode, lightOn: !!light.mode && light.mode !== 'off',
      setMode: e => { const mode = e.target.value; this.change(l => { const c = l.light ? l.light.colour : 'blue'; l.light = mode ? { mode, colour: c === 'white' && mode !== 'backlight' && mode !== 'off' ? 'blue' : c } : null; }); },
      swatches: COLOURS.filter(c => c[0] !== 'white' || light.mode === 'backlight').map(([name, h]) => ({ name: cap(name), hex: h, on: String(name === light.colour), ring: name === light.colour ? '0 0 0 3px #ffffff, 0 0 0 5px #16191d' : 'none', pick: () => this.change(l => { l.light.colour = name; }) })),
      title: s.sel[0] === 'k' ? 'Key ' + s.sel.slice(1) : 'Dial ' + s.sel[1], layerName: 'Layer ' + (s.layer + 1), isDial: s.sel[0] === 'd',
      parts: PARTS.map(([p, label]) => ({ label, on: String(p === s.part), bg: p === s.part ? '#ffffff' : 'transparent', pick: () => this.setState({ part: p, listening: false, message: '', appSearch: '' }) })),
      types: [['text', 'Type text'], ['keys', 'Key combination'], ['open', 'Open something'], ['media', 'Media and system'], ['mouse', 'Mouse'], ['none', 'Nothing']].map(([t, label]) => ({ label, ...pill(a.type === t), pick: () => { if (t !== a.type) { this.put(id, copyOf(start[t])); this.setState({ appSearch: '', listening: false }); } } })),
      isText: a.type === 'text', isKeys: a.type === 'keys', isChoice: a.type === 'media' || a.type === 'mouse', isNone: a.type === 'none', isOther: a.type === 'other', isSet: a.type !== 'none' && a.type !== 'other',
      text, setText: e => this.set({ text: e.target.value.replace(/[\r\n]+/g, ' ') }, 'text'), enter: !!a.enter, setEnter: e => this.set({ enter: e.target.checked }), layout: a.layout || 'uk', setLayout: e => { const layout = e.target.value; this.setState({ keyboard: layout }); this.set({ layout }); },
      textWrong: a.type === 'text' && text && !over ? P.problem(a) : '', count: over ? used - P.MAX_TEXT + ' too many' : used + ' of ' + P.MAX_TEXT, fill: Math.min(100, used / 1.2), fillColour: over ? '#b3261e' : '#16191d', countInk: over ? '#b3261e' : '#4b545d',
      listen: () => this.setState({ listening: true }), stopListening: () => { if (this.state.listening) this.setState({ listening: false }); },
      heard: e => {
        if (!this.state.listening) return; e.preventDefault(); e.stopPropagation();
        const key = P.KEY_LIST.find(k => k.code === e.code); if (!key || e.repeat) return;
        const altGr = e.getModifierState('AltGraph'), mods = altGr ? 64 | (e.shiftKey ? 2 : 0) : (e.ctrlKey ? 1 : 0) | (e.shiftKey ? 2 : 0) | (e.altKey ? 4 : 0) | (e.metaKey ? 8 : 0);
        setSteps(x => { x[x.length - 1] = { mods, usage: key.usage }; }); this.setState({ listening: false });
      },
      listenLabel: s.listening ? 'Press the keys now' : a.type === 'keys' ? M.describe(a) : '', listenEdge: s.listening ? '#1668c7' : '#98a2ab', listenBg: s.listening ? '#e8f1fb' : '#ffffff',
      steps: steps.map((st, i) => ({ key: st.usage, canRemove: steps.length > 1, remove: () => setSteps(x => x.splice(i, 1)), setKey: e => { const v = +e.target.value; setSteps(x => { x[i].usage = v; }); },
        mods: P.MODIFIERS.filter(m => m.bit < 16 || m.bit === 64 || st.mods & m.bit).map(m => ({ label: m.label, ...pill(!!(st.mods & m.bit)), flip: () => setSteps(x => { x[i].mods ^= m.bit; }) })) })),
      keyNames: KEY_NAMES, addStep: () => setSteps(x => x.push({ mods: 0, usage: 0 })), stepsFull: steps.length >= P.MAX_STEPS, manySteps: steps.length > 1, delay: a.delay || 0, setDelay: e => this.set({ delay: +e.target.value }),
      delays: [...new Set([0, 100, 500, 1000, 2000, a.delay || 0])].sort((x, y) => x - y).map(v => ({ value: v, label: v ? v / 1000 + (v === 1000 ? ' second' : ' seconds') : 'None' })),
      choices: a.type === 'mouse' || a.type === 'media' ? (a.type === 'mouse' ? P.MOUSE : P.MEDIA).map(c => ({ label: c.label, ...pill(a.id === c.id), pick: () => this.set({ id: c.id }) })) : [],
      isOpen: a.type === 'open', openApp: a.kind === 'app', openPath: a.type === 'open' && a.kind !== 'app', isFile: a.kind === 'file', openWrong: a.kind === 'app' ? '' : openWrong,
      openKinds: [['app', 'App'], ['file', 'File or folder'], ['web', 'Website']].map(([k, label]) => ({ label, on: String(a.kind === k), bg: a.kind === k ? '#ffffff' : 'transparent', pick: () => { if (a.kind !== k) this.set({ kind: k, target: '', title: '' }); } })),
      appSearch: s.appSearch, setAppSearch: e => this.setState({ appSearch: e.target.value }), appNote: !s.apps ? 'Finding your apps…' : seek && !hits.length ? 'No app has that in its name.' : hits.length > 8 ? `Showing 8 of ${hits.length} apps.` : '',
      apps: shown.map(x => ({ label: x.name, ...pill(a.target === x.id), pick: () => this.set({ target: x.id, title: x.name }) })),
      target: a.target || '', setTarget: e => this.set({ target: e.target.value }, 'target'), pathLabel: a.kind === 'web' ? 'Website address' : 'File or folder', pathHint: a.kind === 'web' ? 'For example, www.example.com' : 'For example, C:\\Work\\Invoices',
      browseFile: () => this.browse('pickFile'), browseFolder: () => this.browse('pickFolder'),
      noTarget: a.type !== 'open' || !!M.problem(a), tryOpacity: a.type === 'open' && !M.problem(a) ? 1 : 0.5, tryOpen: async () => { try { await Link.ask('run', { kind: a.kind, target: a.target }); this.setState({ message: 'Opened.' }); } catch (e) { this.setState({ message: e.message + '.' }); } },
      startup: s.startup, setStartup: async e => { const on = e.target.checked; try { this.setState({ startup: await Link.ask('startup', { on }) }); } catch (x) { this.say(x.message, true); } },
      name: bound ? bound.label : '', autoName: M.autoName(bound && bound.action).slice(0, 24), setName: e => { const v = e.target.value; this.change(l => { l.bindings[id].label = v; }, 'name' + id + s.layer); },
      copy: () => this.setState({ clip: bound && a.type !== 'other' ? copyOf(bound) : { action: null }, message: 'Copied. Choose another key, then Paste here.' }), noPaste: !s.clip, pasteOpacity: s.clip ? 1 : 0.5,
      paste: () => { const c = copyOf(s.clip); this.change(l => { if (c.action) l.bindings[id] = c; else delete l.bindings[id]; }); },
      message: s.message,
      asking: !!q, askTitle: q && q.title, askText: q && q.text, askHasName: !!q && q.name != null, askName: q && q.name, setAskName: e => this.setState({ asking: { ...q, name: e.target.value } }), askHasList: !!q && !!q.list && !!q.list.length, askList: q && q.list, askButton: q && q.button,
      askClose: () => this.setState({ asking: null }), askGo: e => { e.preventDefault(); if (!q || !q.go) return; if (q.name != null && !q.name.trim()) return; q.go(q.name != null ? q.name.trim().slice(0, 60) : undefined); },
    };
  }
  async browse(op) { const id = this.id(), layer = this.state.layer; try { const p = await Link.ask(op); if (p && this.id() === id && this.state.layer === layer) this.set({ target: p }); } catch (e) { this.say(e.message, true); } }
}

const app = new App();
addEventListener('keydown', e => { if (e.key !== 'Escape' || app.state.listening) return; app.setState({ menu: false, asking: null, review: false }); });
addEventListener('pointerdown', e => { if (app.state.menu && !e.target.closest('[data-menu]')) app.setState({ menu: false }); });
app.start();
