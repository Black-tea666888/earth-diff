// Opening globe: the Earth with Sentinel-2 circling it on a near-polar orbit
// that passes over Taiwan. The real figures drive it: 786 km altitude,
// 290 km swath, about 100 minutes per orbit (sped up here), morning pass.
// Drag to turn the Earth, scroll or pinch to zoom.
import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';

const TW = { lat: 23.7, lon: 121.0 };
const R_ORBIT = 1 + 786 / 6371 * 2.2;        // altitude exaggerated ×2.2 so it reads at globe scale
const HALF_SWATH = (290 / 2) / 6371;          // radians of arc on the ground
const ORBIT_SECONDS = 26;                     // one orbit on screen

// Matches three.js SphereGeometry UVs with an equirectangular texture.
export function vec(lat, lon, r = 1) {
  const phi = ((lon + 180) / 360) * Math.PI * 2, theta = ((90 - lat) / 180) * Math.PI;
  return new THREE.Vector3(-Math.cos(phi) * Math.sin(theta), Math.cos(theta), Math.sin(phi) * Math.sin(theta)).multiplyScalar(r);
}
function toLatLon(v) {
  const n = v.clone().normalize();
  const lat = 90 - (Math.acos(n.y) * 180) / Math.PI;
  let lon = (Math.atan2(n.z, -n.x) * 180) / Math.PI - 180;
  if (lon < -180) lon += 360;
  return { lat, lon };
}

// Where the sun is over the Earth right now: the subsolar point from the UTC time
// (the equation of time, a few minutes, is ignored). Day and night follow it.
export function sunVector(d) {
  const h = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
  const doy = (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5;
  const decl = -23.44 * Math.cos((2 * Math.PI / 365) * (doy + 10)); // solar declination, degrees
  return vec(decl, (12 - h) * 15, 1).normalize();                  // noon UTC is over longitude 0
}

export async function createGlobe(host, { outline, hiRes = false, onStatus, reduced = false, regionAt = null, onPick = null } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  host.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 100);
  const home = vec(TW.lat - 6, TW.lon + 4, 4.3);
  camera.position.copy(home);

  // Earth: day texture lit by the morning sun, city lights on the night side.
  const loader = new THREE.TextureLoader();
  const load = (u) => new Promise((ok, fail) => loader.load(u, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; ok(t); }, undefined, fail));
  const [day, night] = await Promise.all([load('media/earth-day.webp'), load('media/earth-night.webp')]);
  const sunDir = sunVector(new Date());
  const earthMat = new THREE.ShaderMaterial({
    uniforms: { day: { value: day }, night: { value: night }, sun: { value: sunDir } },
    vertexShader: `varying vec2 vUv; varying vec3 vN;
      void main() { vUv = uv; vN = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform sampler2D day; uniform sampler2D night; uniform vec3 sun; varying vec2 vUv; varying vec3 vN;
      void main() {
        float l = dot(normalize(vN), sun);
        float k = smoothstep(-0.15, 0.25, l);
        vec3 d = texture2D(day, vUv).rgb * (0.25 + 0.95 * max(l, 0.0));
        vec3 n = texture2D(night, vUv).rgb * 1.4;
        gl_FragColor = vec4(mix(n, d, k), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  // The Earth and everything fixed to it (satellites, township lines) turn together in one group.
  const world = new THREE.Group();
  scene.add(world);
  const T0 = Date.now(), UP = new THREE.Vector3(0, 1, 0);
  const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 96), earthMat);
  world.add(earth);
  if (hiRes) load('media/earth-day-4k.webp').then((t) => { earthMat.uniforms.day.value = t; }).catch(() => {});

  // Thin atmosphere rim.
  const atmo = new THREE.Mesh(new THREE.SphereGeometry(1.025, 96, 64), new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false,
    vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vN = normalize(normalMatrix*normal); vec4 p = modelViewMatrix*vec4(position,1.0); vV = normalize(-p.xyz); gl_Position = projectionMatrix*p; }',
    fragmentShader: 'varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0 - abs(dot(vN, vV)), 3.0); gl_FragColor = vec4(0.45, 0.7, 1.0, f * 0.55); }',
  }));
  world.add(atmo);

  // Taiwan's township lines, lifted just above the ground.
  const twMat = new THREE.LineBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.35 });
  if (outline) {
    const pts = [];
    for (const f of outline.features) {
      const g = f.geometry, polys = g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates];
      for (const poly of polys) for (const ring of poly) {
        for (let i = 0; i + 1 < ring.length; i++) pts.push(vec(ring[i][1], ring[i][0], 1.0012), vec(ring[i + 1][1], ring[i + 1][0], 1.0012));
      }
    }
    world.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), twMat));
  }

  // Orbit: a great circle through Taiwan, tilted like a sun-synchronous orbit.
  const P = vec(TW.lat, TW.lon, 1).normalize();
  const north = new THREE.Vector3(0, 1, 0);
  const east = new THREE.Vector3().crossVectors(north, P).normalize();
  const along = north.clone().sub(P.clone().multiplyScalar(north.dot(P))).normalize() // local north
    .applyAxisAngle(P, THREE.MathUtils.degToRad(-12)); // heading a little west of south when descending
  const at = (th, r = 1) => P.clone().multiplyScalar(Math.cos(th)).add(along.clone().multiplyScalar(Math.sin(th))).multiplyScalar(r);
  const ringPts = [];
  for (let i = 0; i <= 256; i++) ringPts.push(at((i / 256) * Math.PI * 2, R_ORBIT));
  const ring = new THREE.Line(new THREE.BufferGeometry().setFromPoints(ringPts),
    new THREE.LineDashedMaterial({ color: 0x9fd2ff, dashSize: 0.02, gapSize: 0.015, transparent: true, opacity: 0.5 }));
  ring.computeLineDistances();
  world.add(ring);

  // A ring that pulses on the ground under the satellite while it is over Taiwan.
  const pulseMat = new THREE.MeshBasicMaterial({ color: 0x7cc4ff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const pulse = new THREE.Mesh(new THREE.RingGeometry(0.018, 0.024, 64), pulseMat);
  pulse.position.copy(P).multiplyScalar(1.004);
  pulse.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), P);
  world.add(pulse);

  // The swath: a curtain of light from the ground up to just above it, fading with distance behind the satellite.
  const side = new THREE.Vector3().crossVectors(P, along).normalize(); // perpendicular to the track
  const segs = 512, swathPos = [], swathT = [], swathH = [], idx = [];
  const TOP = 0.035; // how far the curtain rises above the surface
  for (let i = 0; i <= segs; i++) {
    const th = (i / segs) * Math.PI * 2;
    const c = at(th, 1);
    for (const h of [0, 1]) {
      for (const sgn of [-1, 1]) {
        const v = c.clone().multiplyScalar(Math.cos(HALF_SWATH)).add(side.clone().multiplyScalar(sgn * Math.sin(HALF_SWATH)));
        v.normalize().multiplyScalar(1.002 + h * TOP);
        swathPos.push(v.x, v.y, v.z); swathT.push(th); swathH.push(h);
      }
    }
    if (i < segs) {
      const a = i * 4, e = a + 4; // a: ground -, a+1: ground +, a+2: top -, a+3: top +
      idx.push(a, e, a + 2, a + 2, e, e + 2, a + 1, a + 3, e + 1, a + 3, e + 3, e + 1, a + 2, e + 2, a + 3, a + 3, e + 2, e + 3);
    }
  }
  const swathGeo = new THREE.BufferGeometry();
  swathGeo.setAttribute('position', new THREE.Float32BufferAttribute(swathPos, 3));
  swathGeo.setAttribute('th', new THREE.Float32BufferAttribute(swathT, 1));
  swathGeo.setAttribute('hh', new THREE.Float32BufferAttribute(swathH, 1));
  swathGeo.setIndex(idx);
  const swathMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { now: { value: 0 } },
    vertexShader: 'attribute float th; attribute float hh; varying float vTh; varying float vH; void main(){ vTh = th; vH = hh; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `uniform float now; varying float vTh; varying float vH;
      void main(){ float d = mod(now - vTh + 6.2831853, 6.2831853); if (d > 2.2) discard;
        float a = (1.0 - d / 2.2); float rise = 1.0 - 0.75 * vH; gl_FragColor = vec4(0.55, 0.82, 1.0, 0.36 * a * a * rise); }`,
  });
  world.add(new THREE.Mesh(swathGeo, swathMat));
  // Point the telescope at the ground and lay the wings across the track.
  const basis = new THREE.Matrix4();
  function face(obj, p) {
    const z = p.clone().negate().normalize();
    const x = side.clone().normalize();
    const y = new THREE.Vector3().crossVectors(z, x).normalize();
    obj.quaternion.setFromRotationMatrix(basis.makeBasis(x, y, z));
  }


  // The satellites: real-looking hardware, lit by the sun. Sentinel-2 has a bus, a telescope
  // tube and two solar wings; the wings lie across the track, so they are oriented per frame.
  const sunLight = new THREE.DirectionalLight(0xfff4e0, 2.2);
  const fill = new THREE.HemisphereLight(0x9fc8ff, 0x1a2430, 0.6);
  scene.add(sunLight, fill);
  const std = (color, rough, metal = 0.2) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
  function buildSat({ bus, wing, foil }) {
    const g = new THREE.Group();
    const busMesh = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.024, 0.036), std(bus, 0.35, 0.5));
    const foilMesh = new THREE.Mesh(new THREE.BoxGeometry(0.0245, 0.0245, 0.02), std(foil, 0.25, 0.8));
    foilMesh.position.z = 0.004;
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.0062, 0.0078, 0.03, 20), std(0x23282e, 0.55, 0.3));
    tube.rotation.x = Math.PI / 2; tube.position.z = 0.03; // telescope points at the ground (+z)
    const wingGeo = new THREE.BoxGeometry(0.082, 0.0012, 0.026);
    const wingMat = std(wing, 0.3, 0.6);
    const w1 = new THREE.Mesh(wingGeo, wingMat); w1.position.x = 0.052;
    const w2 = new THREE.Mesh(wingGeo, wingMat); w2.position.x = -0.052;
    const mast = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 0.01), std(0x8a949e, 0.4, 0.7));
    mast.position.set(0, -0.018, 0);
    g.add(busMesh, foilMesh, tube, w1, w2, mast);
    g.scale.setScalar(1.6); // drawn larger than life so the hardware reads at globe size
    return g;
  }
  const sat = buildSat({ bus: 0xdfe5ea, wing: 0x1f4a7c, foil: 0xc9a24a });
  world.add(sat);
  // Sentinel-2 flies as a constellation: its twin sits half an orbit behind.
  const twin = buildSat({ bus: 0xdfe5ea, wing: 0x1f4a7c, foil: 0xc9a24a });
  world.add(twin);
  const beamGeo = new THREE.BufferGeometry();
  beamGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9), 3));
  const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: 0x9fd2ff, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }));
  world.add(beam);

  // Landsat 8/9: a lower orbit (705 km) on a slightly different plane, 185 km swath.
  const R_LS = 1 + 705 / 6371 * 2.2;
  const alongLS = north.clone().sub(P.clone().multiplyScalar(north.dot(P))).normalize().applyAxisAngle(P, THREE.MathUtils.degToRad(-4));
  const atLS = (th, r = 1) => P.clone().multiplyScalar(Math.cos(th)).add(alongLS.clone().multiplyScalar(Math.sin(th))).multiplyScalar(r);
  const lsRingPts = [];
  for (let i = 0; i <= 256; i++) lsRingPts.push(atLS((i / 256) * Math.PI * 2, R_LS));
  const lsRing = new THREE.Line(new THREE.BufferGeometry().setFromPoints(lsRingPts),
    new THREE.LineDashedMaterial({ color: 0xf2c46b, dashSize: 0.015, gapSize: 0.02, transparent: true, opacity: 0.45 }));
  lsRing.computeLineDistances();
  world.add(lsRing);
  const lsSat = buildSat({ bus: 0xc8a050, wing: 0x2a3f57, foil: 0xb8892f });
  const lsTwin = buildSat({ bus: 0xc8a050, wing: 0x2a3f57, foil: 0xb8892f });
  world.add(lsSat, lsTwin);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.minDistance = 1.35;
  controls.maxDistance = 6;
  controls.rotateSpeed = 0.28; // slower, easier to steer on a phone
  // iPhone Safari can still scroll the page under a drag; stop the page scrolling while the finger is on the globe.
  renderer.domElement.addEventListener('touchmove', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  // Tapping Taiwan or Hong Kong on the globe picks that region. A drag to turn the globe is not a tap.
  const el = renderer.domElement, ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let down = null;
  const regionUnder = (e) => {
    if (!regionAt || dive) return null;
    const r = el.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObject(earth, false)[0];
    return hit ? regionAt(toLatLon(world.worldToLocal(hit.point.clone()))) : null;
  };
  el.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  el.addEventListener('pointermove', (e) => { if (!e.buttons) el.style.cursor = regionUnder(e) ? 'pointer' : ''; });
  el.addEventListener('pointerup', (e) => {
    const d = down; down = null;
    if (!d || !onPick || dive) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 || performance.now() - d.t > 500) return;
    const key = regionUnder(e);
    if (key) onPick(key);
  });
  controls.zoomSpeed = 0.6;

  function resize() {
    const w = host.clientWidth, h = host.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Keep the whole globe inside narrow screens: move the camera back until the sphere fits the width,
    // then shift the picture up so the globe sits above the intro card.
    const narrow = w / h < 0.9;
    camera.fov = narrow ? 44 : 32;
    camera.updateProjectionMatrix();
    if (narrow) {
      const halfV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const halfW = halfV * camera.aspect;
      const want = Math.min(halfW, halfV) * 0.8;
      camera.position.setLength(1 / Math.sin(Math.atan(want)));
      camera.setViewOffset(w, h, 0, h * 0.1, w, h);
    } else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize();

  let th = -0.9, last = performance.now(), running = true, dive = null, overTw = false;
  // Slow devices: when frames take too long, draw fewer pixels first, then fewer frames, so scrolling and taps stay quick.
  let ratio = renderer.getPixelRatio(), slow = 0, seen = 0, gap = 0, drawn = 0;
  const lighten = () => {
    if (ratio > 0.75) { ratio = ratio > 1 ? 1 : 0.75; renderer.setPixelRatio(ratio); resizeKeepingView(); } else gap = Math.min(100, gap + 33);
  };
  // Changing the drawing size must not move a camera the visitor has already turned.
  function resizeKeepingView() { renderer.setSize(host.clientWidth, host.clientHeight, false); }
  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    if (gap && !dive && now - drawn < gap) return;
    const ms = now - last;
    // 45 frames at a time, skipping long pauses such as a hidden tab.
    if (!dive && ms < 1000) { seen++; if (ms > gap + 30) slow++; if (seen === 45) { if (slow > 30) lighten(); seen = slow = 0; } }
    drawn = now;
    const dt = Math.min(0.05, ms / 1000); last = now;
    const sunNow = sunVector(new Date());
    earthMat.uniforms.sun.value.copy(sunNow); // the terminator moves with real time
    // The Earth turns 15° an hour from the moment the page opened; the sun stays put on screen.
    const turn = reduced ? 0 : ((Date.now() - T0) / 3600000) * (15 * Math.PI / 180);
    world.rotation.y = turn;
    sunLight.position.copy(sunNow).applyAxisAngle(UP, turn).multiplyScalar(10);
    if (!reduced) th = (th + (dt * Math.PI * 2) / ORBIT_SECONDS) % (Math.PI * 2);
    else th = 0;
    const pos = at(th, R_ORBIT);
    sat.position.copy(pos);
    face(sat, pos);
    twin.position.copy(at(th + Math.PI, R_ORBIT));
    face(twin, twin.position);
    // Landsat circles a little faster (lower orbit), offset in phase.
    const thL = th * 1.03 + 2.1;
    lsSat.position.copy(atLS(thL, R_LS)); face(lsSat, lsSat.position);
    lsTwin.position.copy(atLS(thL + Math.PI, R_LS)); face(lsTwin, lsTwin.position);
    swathMat.uniforms.now.value = (th + Math.PI * 2) % (Math.PI * 2);
    // Beam: from the satellite to the two edges of the swath below it.
    const g = at(th, 1), l = g.clone().multiplyScalar(Math.cos(HALF_SWATH)), sd = side.clone().multiplyScalar(Math.sin(HALF_SWATH));
    const a = l.clone().add(sd).multiplyScalar(1.002), b = l.clone().sub(sd).multiplyScalar(1.002);
    beamGeo.attributes.position.array.set([pos.x, pos.y, pos.z, a.x, a.y, a.z, b.x, b.y, b.z]);
    beamGeo.attributes.position.needsUpdate = true;
    // Over Taiwan: the township lines light up.
    const d = Math.acos(Math.min(1, g.clone().normalize().dot(P)));
    const was = overTw;
    overTw = d < 0.06;
    twMat.opacity = 0.35 + 0.6 * Math.max(0, 1 - d / 0.12);
    // While over Taiwan, the ring on the ground expands and fades, once every 1.2 seconds.
    const beat = (now / 1200) % 1;
    pulse.scale.setScalar(1 + beat * 2.2);
    pulseMat.opacity = overTw ? 0.9 * (1 - beat) : 0;
    if (onStatus && (Math.round(now / 250) !== Math.round((now - dt * 1000) / 250) || was !== overTw)) {
      onStatus({ ...toLatLon(g), over: overTw });
    }

    if (dive) {
      const p = Math.min(1, (now - dive.t0) / dive.ms), e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
      if (dive.via && !reduced) {
        const split = 0.55;
        if (p < split) {
          const q = p / split, k = q < 0.5 ? 2 * q * q : 1 - (-2 * q + 2) ** 2 / 2;
          camera.position.lerpVectors(dive.from, dive.via, k);
        }
        else camera.position.lerpVectors(dive.via, dive.to, (p - split) / (1 - split));
      } else camera.position.lerpVectors(dive.from, dive.to, e);
      camera.lookAt(0, 0, 0);
      if (dive.veil) {
        // Clouds roll in around 20% of the way down and are gone by 90%.
        const c = Math.min(1, Math.max(0, (p - 0.2) / 0.7));
        dive.veil.style.opacity = String(Math.sin(Math.PI * c) * 0.92);
      }
      if (p >= 1) { const cb = dive.done; dive.veil?.remove(); dive = null; cb?.(); }
    } else {
      // The visitor steers the globe freely; it stays wherever they leave it.
      controls.update();
    }
    renderer.render(scene, camera);
  }
  requestAnimationFrame(frame);

  return {
    // Fly down to a place (Taiwan by default), then call done.
    dive(done, target = TW) {
      controls.enabled = false;
      // A slower descent with a cloud layer that passes over the view and clears before the map opens.
      const veil = reduced ? null : document.createElement('div');
      if (veil) { veil.className = 'dive-veil'; document.body.appendChild(veil); }
      // The camera drops from orbit, passes the satellite on its way, then glides down to the region.
      const via = sat.getWorldPosition(new THREE.Vector3());
      dive = { from: camera.position.clone(), via, to: world.localToWorld(vec(target.lat, target.lon, 1.22)), t0: performance.now(), ms: reduced ? 1 : 2300, done, veil };
    },
    dispose() {
      running = false; ro.disconnect(); controls.dispose();
      renderer.dispose(); renderer.domElement.remove();
    },
  };
}
