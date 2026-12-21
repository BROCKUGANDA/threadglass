import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

interface TopologyHero3DProps {
  className?: string;
}

export const TopologyHero3D: React.FC<TopologyHero3DProps> = ({ className = '' }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglUnsupported, setWebglUnsupported] = useState(false);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const probeCanvas = document.createElement('canvas');
    const probeGl = probeCanvas.getContext('webgl2');
    if (!probeGl) {
      setWebglUnsupported(true);
      return;
    }
    const ext = probeGl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probeGl.RENDERER;
    const gpuName = String(probeGl.getParameter(param));
    probeGl.getExtension('WEBGL_lose_context')?.loseContext();
    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpuName);

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 440;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: true,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = false;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1012);
    scene.fog = new THREE.FogExp2(0x0b1012, 0.045);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 3.8, 10.5);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableZoom = true;
    controls.minDistance = 6;
    controls.maxDistance = 16;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.target.set(0, 0.2, 0);

    // Warm key + cool hemisphere fill
    const hemi = new THREE.HemisphereLight(0x86c7cf, 0x11191b, 0.85);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xe99a65, 1.8);
    keyLight.position.set(6, 9, 6);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0xbce4d3, 0.9);
    rimLight.position.set(-7, 4, -5);
    scene.add(rimLight);

    // Cartographic coordinate ring floor (subtle precision grid)
    const ringGroup = new THREE.Group();
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x293638,
      metalness: 0.75,
      roughness: 0.35,
    });
    for (const r of [1.8, 3.4, 5.0]) {
      const geo = new THREE.TorusGeometry(r, 0.014, 12, 72);
      const ring = new THREE.Mesh(geo, ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = -1.2;
      ringGroup.add(ring);
    }
    scene.add(ringGroup);

    // Composite 3-part procedural identity nodes along the 4-hop attack trajectory
    const nodeSpecs = [
      { pos: [-4.0, 0.3, 1.4], color: 0x86c7cf, scale: 0.85 }, // Human Analyst
      { pos: [-1.8, 0.9, -0.4], color: 0xe99a65, scale: 1.05 }, // AI Reporting Agent
      { pos: [0.4, 0.1, 0.8], color: 0xe8bf73, scale: 0.95 }, // MCP Bridge
      { pos: [2.3, -0.3, -0.7], color: 0xf07167, scale: 0.9 }, // Stale Service Account
      { pos: [4.2, 0.6, 0.2], color: 0xf07167, scale: 1.2 }, // Prod Customer Ledger
      { pos: [-0.2, -0.7, -2.1], color: 0xbce4d3, scale: 0.85 }, // BI Read-Replica (Legitimate)
      { pos: [2.6, -0.9, -2.8], color: 0xbce4d3, scale: 0.95 }, // Staging Mart (Preserved)
    ];

    const rootGroup = new THREE.Group();
    const nodeGroups: THREE.Group[] = [];
    const sharedCoreMatCache = new Map<number, THREE.MeshPhysicalMaterial>();
    const cageMat = new THREE.MeshStandardMaterial({
      color: 0x293638,
      metalness: 0.9,
      roughness: 0.2,
    });
    const collarMat = new THREE.MeshStandardMaterial({
      color: 0xe9e7df,
      metalness: 0.65,
      roughness: 0.45,
    });

    const coreGeo = new THREE.OctahedronGeometry(0.38, 1);
    const ringBezelGeo = new THREE.TorusGeometry(0.56, 0.035, 12, 36);
    const collarGeo = new THREE.CylinderGeometry(0.24, 0.32, 0.16, 16);

    for (const spec of nodeSpecs) {
      let coreMat = sharedCoreMatCache.get(spec.color);
      if (!coreMat) {
        coreMat = new THREE.MeshPhysicalMaterial({
          color: spec.color,
          emissive: spec.color,
          emissiveIntensity: 0.22,
          metalness: 0.4,
          roughness: 0.22,
          clearcoat: 0.9,
        });
        sharedCoreMatCache.set(spec.color, coreMat);
      }

      const g = new THREE.Group();
      const core = new THREE.Mesh(coreGeo, coreMat);
      const bezel = new THREE.Mesh(ringBezelGeo, cageMat);
      bezel.rotation.x = Math.PI / 2.6;
      const collar = new THREE.Mesh(collarGeo, collarMat);
      collar.position.y = -0.45;

      g.add(core, bezel, collar);
      g.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
      g.scale.setScalar(spec.scale);
      rootGroup.add(g);
      nodeGroups.push(g);
    }

    // Curved fiber threads connecting nodes
    const threadPairs: Array<[number, number, number]> = [
      [0, 1, 0x86c7cf],
      [1, 2, 0xe99a65],
      [2, 3, 0xf07167],
      [3, 4, 0xf07167],
      [1, 5, 0xbce4d3],
      [5, 6, 0xbce4d3],
    ];

    const tubeGeos: THREE.TubeGeometry[] = [];
    const tubeMats: THREE.MeshStandardMaterial[] = [];

    for (const [a, b, hex] of threadPairs) {
      const pA = new THREE.Vector3(...nodeSpecs[a].pos);
      const pB = new THREE.Vector3(...nodeSpecs[b].pos);
      const mid = pA.clone().lerp(pB, 0.5);
      mid.y += 0.55;
      const curve = new THREE.CatmullRomCurve3([pA, mid, pB]);
      const tGeo = new THREE.TubeGeometry(curve, 28, 0.03, 8, false);
      const tMat = new THREE.MeshStandardMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: 0.35,
        metalness: 0.6,
        roughness: 0.25,
      });
      tubeGeos.push(tGeo);
      tubeMats.push(tMat);
      rootGroup.add(new THREE.Mesh(tGeo, tMat));
    }

    scene.add(rootGroup);

    const prefersReduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let frameId = 0;
    let disposed = false;
    let elapsed = 0;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;

      if (!pausedRef.current && !prefersReduced) {
        elapsed += dt;
        rootGroup.rotation.y = Math.sin(elapsed * 0.28) * 0.16;
        for (let i = 0; i < nodeGroups.length; i++) {
          nodeGroups[i].children[1].rotation.z = elapsed * (0.3 + i * 0.04);
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    const handleResize = () => {
      if (!container || disposed) return;
      const w = container.clientWidth || 640;
      const h = container.clientHeight || 440;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      disposed = true;
      window.removeEventListener('resize', handleResize);
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      controls.dispose();
      coreGeo.dispose();
      ringBezelGeo.dispose();
      collarGeo.dispose();
      ringMat.dispose();
      cageMat.dispose();
      collarMat.dispose();
      sharedCoreMatCache.forEach((m) => m.dispose());
      tubeGeos.forEach((g) => g.dispose());
      tubeMats.forEach((m) => m.dispose());
      renderer.dispose();
    };
  }, []);

  if (webglUnsupported) {
    return (
      <div
        className={`relative rounded-xl border border-[#293638] bg-[#11191B] p-8 flex items-center justify-center ${className}`}
      >
        <div className="text-center space-y-2">
          <p className="text-sm font-medium text-[#E9E7DF]">
            Signal Cartography Lattice (2D Topology Fallback)
          </p>
          <p className="text-xs text-[#A3B1AC]">
            Human Analyst → AI Agent → MCP Bridge → Legacy Service → Production Ledger
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`relative rounded-xl border border-[#293638] bg-[#0B1012] overflow-hidden ${className}`}
      data-testid="topology-hero-3d"
    >
      <div ref={mountRef} className="w-full h-[360px] lg:h-[420px]" />
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-3 rounded-lg border border-[#293638] bg-[#11191B]/95 px-3 py-1.5 text-xs text-[#A3B1AC]">
        <span className="whitespace-nowrap">Drag to orbit topology</span>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          className="text-[#E9E7DF] hover:text-[#E99A65] font-medium transition-colors whitespace-nowrap shrink-0"
        >
          {paused ? 'Resume rotation' : 'Pause rotation'}
        </button>
      </div>
    </div>
  );
};
