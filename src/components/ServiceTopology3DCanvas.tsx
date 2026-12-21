import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ChevronDown,
  ChevronUp,
  Crosshair,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import {
  SpatialServiceLink,
  SpatialServiceNode,
  TelemetryHealthStatus,
} from '../engine/telemetry3d';

export type TelemetryCameraPreset = 'orbital' | 'core' | 'perimeter';

interface ServiceTopology3DCanvasProps {
  services: SpatialServiceNode[];
  links: SpatialServiceLink[];
  selectedServiceId: string | null;
  onSelectService: (serviceId: string) => void;
  paused: boolean;
  onTogglePause: () => void;
}

const STATUS_HEX: Record<TelemetryHealthStatus, number> = {
  nominal: 0x22d3ee, // Electric cyan
  degraded: 0xfbbf24, // Neon amber
  critical: 0xfb7185, // Alert neon coral-red
  isolated: 0x34d399, // Emerald mint (mitigated/safe)
};

// Module-scope scratch math helpers for zero GC inside render loop
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3(1, 1, 1);
const _mat4 = new THREE.Matrix4();
const _camGoalPos = new THREE.Vector3(0, 6.8, 12.8);
const _camGoalTarget = new THREE.Vector3(0, 0.05, 0);

function buildHexGridTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#06090D';
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = 'rgba(34, 211, 238, 0.16)';
    ctx.lineWidth = 1;
    const step = 32;
    for (let x = 0; x <= 512; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 512);
      ctx.stroke();
    }
    for (let y = 0; y <= 512; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(52, 211, 153, 0.25)';
    ctx.lineWidth = 1.5;
    for (let x = 0; x <= 512; x += 128) {
      for (let y = 0; y <= 512; y += 128) {
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  return tex;
}

export const ServiceTopology3DCanvas: React.FC<ServiceTopology3DCanvasProps> = ({
  services,
  links,
  selectedServiceId,
  onSelectService,
  paused,
  onTogglePause,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglUnsupported, setWebglUnsupported] = useState(false);
  const [hoveredName, setHoveredName] = useState<string | null>(null);
  const [cameraPreset, setCameraPreset] = useState<TelemetryCameraPreset>('orbital');
  const [dockCollapsed, setDockCollapsed] = useState(false);

  const servicesRef = useRef(services);
  const linksRef = useRef(links);
  const selectedIdRef = useRef(selectedServiceId);
  const pausedRef = useRef(paused);
  const onSelectRef = useRef(onSelectService);
  const transitionActiveRef = useRef(false);
  const didMountSelectionRef = useRef(false);

  useEffect(() => {
    servicesRef.current = services;
  }, [services]);
  useEffect(() => {
    linksRef.current = links;
  }, [links]);
  useEffect(() => {
    selectedIdRef.current = selectedServiceId;
  }, [selectedServiceId]);
  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);
  useEffect(() => {
    onSelectRef.current = onSelectService;
  }, [onSelectService]);

  const applyCameraFocus = (
    preset: TelemetryCameraPreset,
    focusNode?: SpatialServiceNode | null,
  ) => {
    setCameraPreset(preset);
    if (focusNode) {
      const [x, y, z] = focusNode.position;
      _camGoalTarget.set(x, y + 0.15, z);
      _camGoalPos.set(x * 1.15 + 2.4, y + 3.2, z * 1.15 + 5.2);
      transitionActiveRef.current = true;
      return;
    }
    if (preset === 'orbital') {
      _camGoalTarget.set(0, 0.05, 0);
      _camGoalPos.set(0, 6.8, 12.8);
    } else if (preset === 'core') {
      _camGoalTarget.set(0, 0.5, 0);
      _camGoalPos.set(3.4, 3.3, 5.1);
    } else {
      _camGoalTarget.set(0, 0, 0);
      _camGoalPos.set(0, 10.6, 8.2);
    }
    transitionActiveRef.current = true;
  };

  // Trigger camera glide when selectedServiceId changes interactively (preserve orbital view on initial mount)
  useEffect(() => {
    if (!didMountSelectionRef.current) {
      didMountSelectionRef.current = true;
      return;
    }
    if (!selectedServiceId) return;
    const match = services.find((s) => s.id === selectedServiceId);
    if (match) {
      applyCameraFocus(cameraPreset, match);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedServiceId]);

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

    const width = container.clientWidth || 960;
    const height = container.clientHeight || 540;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglUnsupported(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x06090d);
    scene.fog = new THREE.FogExp2(0x06090d, 0.036);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 120);
    camera.position.copy(_camGoalPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 4.2;
    controls.maxDistance = 20;
    controls.maxPolarAngle = Math.PI / 2.08;
    controls.target.copy(_camGoalTarget);

    controls.addEventListener('start', () => {
      transitionActiveRef.current = false;
    });

    // Balanced studio lighting + warm/cool contrast + cyan rim
    const hemi = new THREE.HemisphereLight(0x22d3ee, 0x0b1012, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xe99a65, 1.45);
    keyLight.position.set(8, 12, 6);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -9;
      keyLight.shadow.camera.right = 9;
      keyLight.shadow.camera.top = 9;
      keyLight.shadow.camera.bottom = -9;
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x34d399, 0.95);
    rimLight.position.set(-8, 6, -8);
    scene.add(rimLight);

    const centerPointLight = new THREE.PointLight(0x22d3ee, 2.2, 16);
    centerPointLight.position.set(0, 2.4, 0);
    scene.add(centerPointLight);

    // Ground telemetry deck with procedural crisp grid texture
    const gridTex = buildHexGridTexture();
    gridTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const floorGeo = new THREE.CircleGeometry(14, 64);
    const floorMat = new THREE.MeshStandardMaterial({
      map: gridTex,
      color: 0xffffff,
      metalness: 0.35,
      roughness: 0.72,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.25;
    floor.receiveShadow = !isSoftwareGl;
    scene.add(floor);

    // Orbital calibration rings on floor (offset Y to avoid Z-fighting)
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x1e3a44,
      emissive: 0x0e7490,
      emissiveIntensity: 0.35,
      metalness: 0.85,
      roughness: 0.22,
    });
    const orbitRingGeos: THREE.TorusGeometry[] = [];
    for (const radius of [2.9, 5.4, 7.6]) {
      const rGeo = new THREE.TorusGeometry(radius, 0.018, 10, 96);
      orbitRingGeos.push(rGeo);
      const rMesh = new THREE.Mesh(rGeo, ringMat);
      rMesh.rotation.x = Math.PI / 2;
      rMesh.position.y = -1.21;
      scene.add(rMesh);
    }

    // Shared composite geometries for service pylons (5 parts per node)
    const pedestalGeo = new THREE.CylinderGeometry(0.36, 0.48, 0.18, 6);
    const coreGeo = new THREE.OctahedronGeometry(0.28, 1);
    const bezelGeo = new THREE.TorusGeometry(0.52, 0.024, 10, 32);
    const haloGeo = new THREE.RingGeometry(0.58, 0.68, 32);
    const spireGeo = new THREE.CylinderGeometry(0.022, 0.045, 0.36, 8);
    const shadowDiscGeo = new THREE.CircleGeometry(0.68, 24);
    const hitProxyGeo = new THREE.SphereGeometry(0.75, 10, 10);

    const pedestalMat = new THREE.MeshStandardMaterial({
      color: 0x152026,
      metalness: 0.82,
      roughness: 0.32,
    });
    const bezelMat = new THREE.MeshStandardMaterial({
      color: 0x2d414a,
      metalness: 0.9,
      roughness: 0.2,
    });
    const shadowDiscMat = new THREE.MeshBasicMaterial({
      color: 0x020406,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    const hitProxyMat = new THREE.MeshBasicMaterial({
      visible: false,
    });

    interface NodeSceneBinding {
      serviceId: string;
      group: THREE.Group;
      coreMat: THREE.MeshPhysicalMaterial;
      haloMat: THREE.MeshBasicMaterial;
      spireMat: THREE.MeshStandardMaterial;
      bezel: THREE.Mesh;
      core: THREE.Mesh;
      baseY: number;
    }

    const nodeBindings = new Map<string, NodeSceneBinding>();
    const interactables: THREE.Object3D[] = [];
    const rootTopologyGroup = new THREE.Group();
    scene.add(rootTopologyGroup);

    const initialServices = servicesRef.current;
    for (const svc of initialServices) {
      const hex = STATUS_HEX[svc.status];
      const group = new THREE.Group();
      group.position.set(svc.position[0], svc.position[1], svc.position[2]);

      const scaleFactor = svc.cluster === 'core' ? 1.18 : 0.92;
      group.scale.setScalar(scaleFactor);

      const coreMat = new THREE.MeshPhysicalMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: 0.65,
        metalness: 0.25,
        roughness: 0.16,
        clearcoat: 1.0,
      });

      const spireMat = new THREE.MeshStandardMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: 0.5,
        metalness: 0.5,
        roughness: 0.25,
      });

      const haloMat = new THREE.MeshBasicMaterial({
        color: hex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.6,
      });

      const pedestal = new THREE.Mesh(pedestalGeo, pedestalMat);
      pedestal.position.y = -0.34;
      pedestal.castShadow = !isSoftwareGl;

      const core = new THREE.Mesh(coreGeo, coreMat);
      core.castShadow = !isSoftwareGl;

      const bezel = new THREE.Mesh(bezelGeo, bezelMat);
      bezel.rotation.x = Math.PI / 2.4;

      const spire = new THREE.Mesh(spireGeo, spireMat);
      spire.position.y = 0.42;

      const halo = new THREE.Mesh(haloGeo, haloMat);
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = -0.43;

      const contactShadow = new THREE.Mesh(shadowDiscGeo, shadowDiscMat);
      contactShadow.rotation.x = -Math.PI / 2;
      contactShadow.position.y = -0.44;

      const hitProxy = new THREE.Mesh(hitProxyGeo, hitProxyMat);
      hitProxy.userData.serviceId = svc.id;
      hitProxy.layers.set(1);
      interactables.push(hitProxy);

      group.add(pedestal, core, bezel, spire, halo, contactShadow, hitProxy);
      rootTopologyGroup.add(group);

      nodeBindings.set(svc.id, {
        serviceId: svc.id,
        group,
        coreMat,
        haloMat,
        spireMat,
        bezel,
        core,
        baseY: svc.position[1],
      });
    }

    // Curved data conduit splines + InstancedMesh packet pulses
    interface ConduitBinding {
      linkId: string;
      sourceId: string;
      targetId: string;
      curve: THREE.CatmullRomCurve3;
      mat: THREE.MeshStandardMaterial;
      geo: THREE.TubeGeometry;
    }

    const conduitBindings: ConduitBinding[] = [];
    for (const lnk of linksRef.current) {
      const src = initialServices.find((s) => s.id === lnk.sourceId);
      const dst = initialServices.find((s) => s.id === lnk.targetId);
      if (!src || !dst) continue;

      const pA = new THREE.Vector3(...src.position);
      const pB = new THREE.Vector3(...dst.position);
      const mid = pA.clone().lerp(pB, 0.5);
      mid.y += 0.72;
      const curve = new THREE.CatmullRomCurve3([pA, mid, pB]);
      const geo = new THREE.TubeGeometry(curve, 24, 0.022, 8, false);
      const hex = STATUS_HEX[lnk.status];
      const mat = new THREE.MeshStandardMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: lnk.isMitigated ? 0.12 : 0.48,
        metalness: 0.4,
        roughness: 0.3,
        transparent: true,
        opacity: lnk.isMitigated ? 0.28 : 0.88,
      });
      const mesh = new THREE.Mesh(geo, mat);
      rootTopologyGroup.add(mesh);
      conduitBindings.push({
        linkId: lnk.id,
        sourceId: lnk.sourceId,
        targetId: lnk.targetId,
        curve,
        mat,
        geo,
      });
    }

    // Instanced data packets flowing along conduits
    const packetCount = Math.max(1, conduitBindings.length * 2);
    const packetGeo = new THREE.OctahedronGeometry(0.065, 0);
    const packetMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const packetInstances = new THREE.InstancedMesh(
      packetGeo,
      packetMat,
      packetCount,
    );
    packetInstances.frustumCulled = false;
    const packetColor = new THREE.Color();
    for (let i = 0; i < packetCount; i++) {
      const cb = conduitBindings[i % Math.max(1, conduitBindings.length)];
      packetColor.setHex(cb ? cb.mat.color.getHex() : 0x22d3ee);
      packetInstances.setColorAt(i, packetColor);
    }
    if (packetInstances.instanceColor) packetInstances.instanceColor.needsUpdate = true;
    rootTopologyGroup.add(packetInstances);

    // Raycaster for hover + click selection (restricted to Layer 1 hit proxies)
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointer = new THREE.Vector2();
    let lastRaycastMs = 0;
    let pointerDownPos = { x: 0, y: 0 };

    const updatePointer = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerMove = (ev: PointerEvent) => {
      const now = performance.now();
      if (now - lastRaycastMs < 55) return;
      lastRaycastMs = now;
      updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(interactables, false);
      if (hits.length > 0) {
        const sid = hits[0].object.userData.serviceId as string;
        const svc = servicesRef.current.find((s) => s.id === sid);
        renderer.domElement.style.cursor = 'pointer';
        setHoveredName(svc ? `${svc.label} · ${svc.status.toUpperCase()}` : sid);
      } else {
        renderer.domElement.style.cursor = 'grab';
        setHoveredName(null);
      }
    };

    const onPointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
    };

    const onPointerUp = (ev: PointerEvent) => {
      const moved =
        Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y);
      if (moved > 6) return; // Ignore orbit drag
      updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(interactables, false);
      if (hits.length > 0) {
        const sid = hits[0].object.userData.serviceId as string;
        onSelectRef.current(sid);
      }
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const prefersReduced =
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let frameId = 0;
    let disposed = false;
    let elapsed = 0;
    let lastTime = performance.now();

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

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
      }

      // Sync latest reactive status colors without reconstructing geometry
      const currentServices = servicesRef.current;
      const currentLinks = linksRef.current;
      const activeSelected = selectedIdRef.current;

      for (let i = 0; i < currentServices.length; i++) {
        const svc = currentServices[i];
        const binding = nodeBindings.get(svc.id);
        if (!binding) continue;

        const hex = STATUS_HEX[svc.status];
        const isSelected = svc.id === activeSelected;
        const pulse =
          svc.status === 'critical'
            ? 0.65 + Math.sin(elapsed * 4.2 + i) * 0.35
            : svc.status === 'degraded'
              ? 0.55 + Math.sin(elapsed * 2.5 + i) * 0.25
              : 0.48 + Math.sin(elapsed * 1.4 + i) * 0.12;

        binding.coreMat.color.setHex(hex);
        binding.coreMat.emissive.setHex(hex);
        binding.coreMat.emissiveIntensity = isSelected ? 1.15 : pulse;
        binding.spireMat.color.setHex(hex);
        binding.spireMat.emissive.setHex(hex);
        binding.haloMat.color.setHex(hex);
        binding.haloMat.opacity = isSelected ? 0.95 : 0.42 + pulse * 0.25;

        const targetScale =
          (svc.cluster === 'core' ? 1.18 : 0.92) * (isSelected ? 1.18 : 1.0);
        binding.group.scale.x = THREE.MathUtils.damp(
          binding.group.scale.x,
          targetScale,
          8,
          dt,
        );
        binding.group.scale.y = binding.group.scale.x;
        binding.group.scale.z = binding.group.scale.x;

        if (!pausedRef.current && !prefersReduced) {
          binding.group.position.y =
            binding.baseY + Math.sin(elapsed * 1.3 + i * 0.7) * 0.08;
          binding.bezel.rotation.z = elapsed * (0.45 + (i % 3) * 0.14);
          binding.core.rotation.y = elapsed * 0.55;
        }
      }

      // Update conduit materials & energy packets
      for (let i = 0; i < conduitBindings.length; i++) {
        const cb = conduitBindings[i];
        const linkData = currentLinks.find((l) => l.id === cb.linkId);
        if (linkData) {
          const hex = STATUS_HEX[linkData.status];
          cb.mat.color.setHex(hex);
          cb.mat.emissive.setHex(hex);
          cb.mat.emissiveIntensity = linkData.isMitigated ? 0.1 : 0.52;
          cb.mat.opacity = linkData.isMitigated ? 0.24 : 0.85;
        }
      }

      if (conduitBindings.length > 0) {
        for (let i = 0; i < packetCount; i++) {
          const cb = conduitBindings[i % conduitBindings.length];
          const linkData = currentLinks.find((l) => l.id === cb.linkId);
          if (linkData?.isMitigated) {
            _scale.set(0, 0, 0);
            _mat4.compose(_vecA, _quat, _scale);
            packetInstances.setMatrixAt(i, _mat4);
            continue;
          }
          const speed = linkData?.status === 'critical' ? 0.58 : 0.34;
          const t = (elapsed * speed + (i * 0.37)) % 1;
          cb.curve.getPointAt(t, _vecA);
          _scale.set(1, 1, 1);
          _mat4.compose(_vecA, _quat, _scale);
          packetInstances.setMatrixAt(i, _mat4);
        }
        packetInstances.instanceMatrix.needsUpdate = true;
      }

      // Smooth exponential camera glide toward preset / selected node
      if (transitionActiveRef.current) {
        camera.position.x = THREE.MathUtils.damp(
          camera.position.x,
          _camGoalPos.x,
          6,
          dt,
        );
        camera.position.y = THREE.MathUtils.damp(
          camera.position.y,
          _camGoalPos.y,
          6,
          dt,
        );
        camera.position.z = THREE.MathUtils.damp(
          camera.position.z,
          _camGoalPos.z,
          6,
          dt,
        );
        controls.target.x = THREE.MathUtils.damp(
          controls.target.x,
          _camGoalTarget.x,
          6,
          dt,
        );
        controls.target.y = THREE.MathUtils.damp(
          controls.target.y,
          _camGoalTarget.y,
          6,
          dt,
        );
        controls.target.z = THREE.MathUtils.damp(
          controls.target.z,
          _camGoalTarget.z,
          6,
          dt,
        );

        if (
          camera.position.distanceTo(_camGoalPos) < 0.04 &&
          controls.target.distanceTo(_camGoalTarget) < 0.04
        ) {
          transitionActiveRef.current = false;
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
      const w = container.clientWidth || 960;
      const h = container.clientHeight || 540;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      disposed = true;
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      controls.dispose();
      gridTex.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      ringMat.dispose();
      orbitRingGeos.forEach((g) => g.dispose());
      pedestalGeo.dispose();
      coreGeo.dispose();
      bezelGeo.dispose();
      haloGeo.dispose();
      spireGeo.dispose();
      shadowDiscGeo.dispose();
      hitProxyGeo.dispose();
      pedestalMat.dispose();
      bezelMat.dispose();
      shadowDiscMat.dispose();
      hitProxyMat.dispose();
      nodeBindings.forEach((b) => {
        b.coreMat.dispose();
        b.haloMat.dispose();
        b.spireMat.dispose();
      });
      conduitBindings.forEach((c) => {
        c.geo.dispose();
        c.mat.dispose();
      });
      packetGeo.dispose();
      packetMat.dispose();
      renderer.dispose();
    };
  }, []);

  if (webglUnsupported) {
    return (
      <div className="rounded-2xl border border-[#22D3EE]/30 bg-[#06090D] p-10 text-center space-y-2">
        <p className="text-sm font-display font-semibold text-[#E9E7DF]">
          3D Service Topology Fallback View
        </p>
        <p className="text-xs text-[#A3B1AC]">
          WebGL context unavailable in this environment. Inspect live service status and performance telemetry in the deck below.
        </p>
      </div>
    );
  }

  return (
    <div
      className="relative rounded-2xl border border-[#22D3EE]/30 bg-[#06090D] overflow-hidden shadow-[0_0_50px_rgba(6,182,212,0.08)]"
      data-testid="service-topology-3d"
      data-selected-service={selectedServiceId ?? 'none'}
    >
      {/* Dedicated unobstructed WebGL mount container */}
      <div ref={mountRef} className="w-full h-[460px] sm:h-[520px] lg:h-[560px]" />

      {/* Minimal Top-Left Spec Overlay (solid dark rgba, NO backdrop-blur over WebGL) */}
      <div className="pointer-events-none absolute top-4 left-4 flex flex-col gap-1 rounded-xl border border-[#22D3EE]/25 bg-[#06090D]/90 px-3.5 py-2.5 max-w-[320px]">
        <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#22D3EE]">
          3D Service Mesh · {services.length} Glowing Nodes
        </div>
        <div className="text-xs font-medium text-[#E9E7DF] truncate">
          {hoveredName ?? 'Click any glowing pylon to focus & inspect'}
        </div>
      </div>

      {/* Top-Right Static Color Legend (NO pulsing dots) */}
      <div className="pointer-events-none hidden sm:flex absolute top-4 right-4 items-center gap-3 rounded-xl border border-[#293638] bg-[#06090D]/90 px-3.5 py-2 text-[11px] font-mono">
        <span className="inline-flex items-center gap-1.5 text-[#22D3EE]">
          <span className="w-2 h-2 rounded-sm bg-[#22D3EE]" /> Nominal
        </span>
        <span className="inline-flex items-center gap-1.5 text-[#FBBF24]">
          <span className="w-2 h-2 rounded-sm bg-[#FBBF24]" /> Degraded
        </span>
        <span className="inline-flex items-center gap-1.5 text-[#FB7185]">
          <span className="w-2 h-2 rounded-sm bg-[#FB7185]" /> Critical
        </span>
        <span className="inline-flex items-center gap-1.5 text-[#34D399]">
          <span className="w-2 h-2 rounded-sm bg-[#34D399]" /> Isolated
        </span>
      </div>

      {/* Collapsible Unified Bottom Control Dock */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-col items-center w-max max-w-[calc(100%-1.5rem)]">
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          className="mb-1.5 inline-flex items-center gap-1.5 rounded-t-lg border border-[#293638] bg-[#06090D]/95 px-3 py-1 text-[11px] font-mono text-[#A3B1AC] hover:text-[#22D3EE] transition-colors whitespace-nowrap"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="w-3 h-3" /> Show Camera Dock
            </>
          ) : (
            <>
              <ChevronDown className="w-3 h-3" /> Hide Controls
            </>
          )}
        </button>

        {!dockCollapsed && (
          <div className="flex flex-wrap lg:flex-nowrap items-center justify-center gap-1.5 rounded-xl border border-[#22D3EE]/30 bg-[#06090D]/92 px-2.5 py-1.5 text-xs">
            <div className="flex items-center gap-1" role="group" aria-label="3D camera presets">
              {(
                [
                  { id: 'orbital', label: 'Orbital View' },
                  { id: 'core', label: 'Crown Core' },
                  { id: 'perimeter', label: 'Top Telemetry' },
                ] as Array<{ id: TelemetryCameraPreset; label: string }>
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyCameraFocus(preset.id, null)}
                  className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                    cameraPreset === preset.id
                      ? 'bg-[#22D3EE] text-[#061014] font-semibold'
                      : 'text-[#A3B1AC] hover:text-[#E9E7DF] hover:bg-[#11191B]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <span className="hidden sm:inline h-4 w-px bg-[#293638]" />

            {selectedServiceId && (
              <button
                type="button"
                onClick={() => {
                  const s = services.find((item) => item.id === selectedServiceId);
                  if (s) applyCameraFocus(cameraPreset, s);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#293638] bg-[#11191B] text-[11px] text-[#22D3EE] hover:border-[#22D3EE] whitespace-nowrap"
              >
                <Crosshair className="w-3 h-3" />
                Refocus Selected
              </button>
            )}

            <button
              type="button"
              onClick={() => applyCameraFocus('orbital', null)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#293638] bg-[#11191B] text-[11px] text-[#E9E7DF] hover:border-[#86C7CF] whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" />
              Reset Orbit
            </button>

            <button
              type="button"
              onClick={onTogglePause}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#293638] bg-[#11191B] text-[11px] text-[#E9E7DF] hover:border-[#E99A65] whitespace-nowrap"
            >
              {paused ? (
                <>
                  <Play className="w-3 h-3 text-[#34D399]" /> Resume Live
                </>
              ) : (
                <>
                  <Pause className="w-3 h-3 text-[#E99A65]" /> Pause Live
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
