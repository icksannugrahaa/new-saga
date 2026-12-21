import { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import {
  parseAni,
  parseDds,
  parseMsh,
  parseSkl,
  type IoAnimationData,
  type IoDdsData,
  type IoMeshData,
  type IoSkeletonData,
} from "@san-saga/shared";
import {
  applyGearDesignTexture,
  buildThreeAnimationClip,
  buildThreeDdsTexture,
  buildThreeMesh,
  buildThreeSkeleton,
} from "../game/io3d/io3dThreeBridge";

type LoadedMesh = { name: string; data: IoMeshData };
type LoadedTexture = {
  name: string;
  dds?: IoDdsData;
  imageUrl?: string;
};

type Io3dLabModalProps = {
  onClose: () => void;
};

function disposeObjectTree(obj: THREE.Object3D) {
  obj.traverse((node) => {
    const mesh = node as THREE.Mesh | THREE.SkinnedMesh;
    if (mesh.isMesh) {
      mesh.geometry?.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (mat) mat.dispose();
      }
    }
  });
}

export function Io3dLabModal({ onClose }: Io3dLabModalProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [skl, setSkl] = useState<{ name: string; data: IoSkeletonData } | null>(
    null
  );
  const [meshes, setMeshes] = useState<LoadedMesh[]>([]);
  const [ani, setAni] = useState<{ name: string; data: IoAnimationData } | null>(
    null
  );
  const [textureInfo, setTextureInfo] = useState<LoadedTexture | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1.0);

  const orbitRef = useRef({
    yaw: 0.45,
    pitch: 0.28,
    distance: 2.8,
    targetY: 0.85,
    dragging: false,
    lastX: 0,
    lastY: 0,
  });
  const playingRef = useRef(playing);
  const speedRef = useRef(speed);
  const sceneHostRef = useRef<{
    scene: THREE.Scene;
    rootGroup: THREE.Group;
    mixer: THREE.AnimationMixer | null;
    activeTexture: THREE.Texture | null;
    skeletonHelper: THREE.SkeletonHelper | null;
  } | null>(null);

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  useEffect(() => {
    return () => {
      if (textureInfo?.imageUrl) {
        URL.revokeObjectURL(textureInfo.imageUrl);
      }
    };
  }, [textureInfo]);

  // Initialize embedded Three.js viewport once.
  useEffect(() => {
    const container = viewportRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1220);

    const camera = new THREE.PerspectiveCamera(
      42,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.01,
      200
    );

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);

    const ambient = new THREE.AmbientLight(0xdbeafe, 0.85);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
    keyLight.position.set(3, 5, 4);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.75);
    rimLight.position.set(-4, 2.5, -3);
    scene.add(rimLight);

    const grid = new THREE.GridHelper(6, 12, 0x334155, 0x1e293b);
    scene.add(grid);

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    sceneHostRef.current = {
      scene,
      rootGroup,
      mixer: null,
      activeTexture: null,
      skeletonHelper: null,
    };

    const handleResize = () => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(handleResize);
    ro.observe(container);

    const dom = renderer.domElement;
    const onPointerDown = (e: PointerEvent) => {
      orbitRef.current.dragging = true;
      orbitRef.current.lastX = e.clientX;
      orbitRef.current.lastY = e.clientY;
      dom.setPointerCapture(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!orbitRef.current.dragging) return;
      const dx = e.clientX - orbitRef.current.lastX;
      const dy = e.clientY - orbitRef.current.lastY;
      orbitRef.current.lastX = e.clientX;
      orbitRef.current.lastY = e.clientY;
      orbitRef.current.yaw -= dx * 0.008;
      orbitRef.current.pitch = Math.max(
        -0.45,
        Math.min(1.35, orbitRef.current.pitch + dy * 0.008)
      );
    };
    const onPointerUp = (e: PointerEvent) => {
      orbitRef.current.dragging = false;
      if (dom.hasPointerCapture(e.pointerId)) {
        dom.releasePointerCapture(e.pointerId);
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      orbitRef.current.distance = Math.max(
        0.4,
        Math.min(20, orbitRef.current.distance + e.deltaY * 0.0025)
      );
    };

    dom.addEventListener("pointerdown", onPointerDown);
    dom.addEventListener("pointermove", onPointerMove);
    dom.addEventListener("pointerup", onPointerUp);
    dom.addEventListener("pointercancel", onPointerUp);
    dom.addEventListener("wheel", onWheel, { passive: false });

    let rafId = 0;
    let lastTime = performance.now();
    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const host = sceneHostRef.current;
      if (host?.mixer && playingRef.current) {
        host.mixer.update(dt * speedRef.current);
      }

      const o = orbitRef.current;
      const cosP = Math.cos(o.pitch);
      camera.position.set(
        Math.sin(o.yaw) * cosP * o.distance,
        o.targetY + Math.sin(o.pitch) * o.distance,
        Math.cos(o.yaw) * cosP * o.distance
      );
      camera.lookAt(0, o.targetY, 0);

      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      dom.removeEventListener("pointerdown", onPointerDown);
      dom.removeEventListener("pointermove", onPointerMove);
      dom.removeEventListener("pointerup", onPointerUp);
      dom.removeEventListener("pointercancel", onPointerUp);
      dom.removeEventListener("wheel", onWheel);

      const host = sceneHostRef.current;
      if (host) {
        host.mixer?.stopAllAction();
        if (host.skeletonHelper) {
          host.scene.remove(host.skeletonHelper);
          host.skeletonHelper.dispose();
        }
        disposeObjectTree(host.rootGroup);
        host.activeTexture?.dispose();
      }
      sceneHostRef.current = null;

      renderer.dispose();
      if (dom.parentNode === container) {
        container.removeChild(dom);
      }
    };
  }, []);

  // Rebuild 3D object whenever parsed io3d assets change.
  useEffect(() => {
    const host = sceneHostRef.current;
    if (!host) return;

    if (host.mixer) {
      host.mixer.stopAllAction();
      host.mixer = null;
    }
    if (host.skeletonHelper) {
      host.scene.remove(host.skeletonHelper);
      host.skeletonHelper.dispose();
      host.skeletonHelper = null;
    }
    while (host.rootGroup.children.length > 0) {
      const child = host.rootGroup.children[0];
      host.rootGroup.remove(child);
      disposeObjectTree(child);
    }
    if (host.activeTexture) {
      host.activeTexture.dispose();
      host.activeTexture = null;
    }

    let builtSkeleton: ReturnType<typeof buildThreeSkeleton> | null = null;
    if (skl) {
      builtSkeleton = buildThreeSkeleton(skl.data);
      for (const rootBone of builtSkeleton.rootBones) {
        host.rootGroup.add(rootBone);
      }
      if (builtSkeleton.rootBones.length > 0) {
        const helper = new THREE.SkeletonHelper(builtSkeleton.rootBones[0]);
        helper.visible = meshes.length === 0;
        host.scene.add(helper);
        host.skeletonHelper = helper;
      }
    }

    for (const m of meshes) {
      const builtMesh = buildThreeMesh(m.data, builtSkeleton?.skeleton);
      builtMesh.name = m.name;
      host.rootGroup.add(builtMesh);
    }

    let cancelled = false;
    const applyTex = (tex: THREE.Texture) => {
      if (cancelled) {
        tex.dispose();
        return;
      }
      host.activeTexture = tex;
      applyGearDesignTexture(host.rootGroup, tex);
    };

    if (textureInfo?.dds) {
      applyTex(buildThreeDdsTexture(textureInfo.dds));
    } else if (textureInfo?.imageUrl) {
      const loader = new THREE.TextureLoader();
      loader.load(textureInfo.imageUrl, (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.flipY = true;
        applyTex(tex);
      });
    }

    if (ani && builtSkeleton && builtSkeleton.rootBones.length > 0) {
      const clip = buildThreeAnimationClip(ani.data, ani.name);
      const mixer = new THREE.AnimationMixer(builtSkeleton.rootBones[0]);
      const action = mixer.clipAction(clip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.play();
      host.mixer = mixer;
    }

    // Auto-frame camera to the loaded meshes (or skeleton).
    const box = new THREE.Box3().setFromObject(host.rootGroup);
    if (!box.isEmpty()) {
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);
      const maxDim = Math.max(size.x, size.y, size.z, 0.5);
      orbitRef.current.targetY = Math.max(0.2, center.y);
      orbitRef.current.distance = Math.min(18, Math.max(1.2, maxDim * 2.1));
    }

    return () => {
      cancelled = true;
    };
  }, [skl, meshes, ani, textureInfo]);

  const ingestFiles = useCallback(async (fileList: FileList | File[]) => {
    setError(null);
    const files = Array.from(fileList);
    for (const file of files) {
      const lower = file.name.toLowerCase();
      try {
        if (lower.endsWith(".skl")) {
          const buf = await file.arrayBuffer();
          const parsed = parseSkl(buf);
          setSkl({ name: file.name, data: parsed });
        } else if (lower.endsWith(".msh")) {
          const buf = await file.arrayBuffer();
          const parsed = parseMsh(buf);
          setMeshes((prev) => [
            ...prev.filter((item) => item.name !== file.name),
            { name: file.name, data: parsed },
          ]);
        } else if (lower.endsWith(".ani")) {
          const buf = await file.arrayBuffer();
          const parsed = parseAni(buf);
          setAni({ name: file.name, data: parsed });
        } else if (lower.endsWith(".dds")) {
          const buf = await file.arrayBuffer();
          const parsed = parseDds(buf);
          setTextureInfo((prev) => {
            if (prev?.imageUrl) URL.revokeObjectURL(prev.imageUrl);
            return { name: file.name, dds: parsed };
          });
        } else if (
          lower.endsWith(".png") ||
          lower.endsWith(".jpg") ||
          lower.endsWith(".jpeg") ||
          lower.endsWith(".webp")
        ) {
          const url = URL.createObjectURL(file);
          setTextureInfo((prev) => {
            if (prev?.imageUrl) URL.revokeObjectURL(prev.imageUrl);
            return { name: file.name, imageUrl: url };
          });
        } else {
          setError(`Format tidak didukung: ${file.name}`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setError(`Gagal parse ${file.name}: ${msg}`);
      }
    }
  }, []);

  const handleClear = () => {
    setSkl(null);
    setMeshes([]);
    setAni(null);
    setTextureInfo(null);
    setError(null);
  };

  return (
    <div
      data-ui-interactive
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-4 md:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-5xl h-[82vh] rounded-2xl bg-slate-900/95 border border-slate-700/80 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
          <div>
            <h2 className="text-base md:text-lg font-bold tracking-wider uppercase text-white">
              io3d Lab <span className="text-sky-400">Previewer</span>
            </h2>
            <p className="text-[11px] text-slate-400">
              Muat file lokal <span className="font-mono">.skl</span>,{" "}
              <span className="font-mono">.msh</span>,{" "}
              <span className="font-mono">.ani</span>, dan tekstur{" "}
              <span className="font-mono">.dds</span> / GD (
              <span className="font-mono">.png/.jpg</span>) langsung di browser.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleClear}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 transition cursor-pointer"
            >
              Clear
            </button>
            <button
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/45 text-xs font-semibold text-sky-200 transition cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[1fr_300px]">
          {/* 3D Viewport */}
          <div
            className={`relative min-h-[280px] bg-slate-950 ${
              isDragging ? "ring-2 ring-inset ring-sky-400" : ""
            }`}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (e.dataTransfer.files.length > 0) {
                void ingestFiles(e.dataTransfer.files);
              }
            }}
          >
            <div ref={viewportRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

            {!skl && meshes.length === 0 && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center p-6">
                <div className="rounded-xl bg-slate-900/80 border border-dashed border-slate-600 px-6 py-5 max-w-sm">
                  <p className="text-sm font-semibold text-slate-200">
                    Drop file io3d di sini
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    Atau gunakan tombol <strong>Load Files</strong> di panel kanan.
                    Drag mouse untuk orbit, scroll untuk zoom.
                  </p>
                </div>
              </div>
            )}

            {isDragging && (
              <div className="pointer-events-none absolute inset-0 bg-sky-500/15 flex items-center justify-center">
                <span className="px-4 py-2 rounded-lg bg-slate-950/90 border border-sky-400 text-sky-300 text-xs font-semibold uppercase tracking-widest">
                  Release to Load
                </span>
              </div>
            )}

            {/* Playback bar */}
            {ani && (
              <div className="absolute bottom-3 left-3 right-3 flex items-center gap-3 rounded-lg bg-slate-950/85 border border-slate-700/80 px-3 py-2 backdrop-blur-md">
                <button
                  onClick={() => setPlaying((p) => !p)}
                  className="px-2.5 py-1 rounded bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/40 text-[11px] font-semibold text-sky-200 cursor-pointer"
                >
                  {playing ? "Pause" : "Play"}
                </button>
                <span className="text-[11px] text-slate-400 font-mono shrink-0">
                  {speed.toFixed(2)}x
                </span>
                <input
                  type="range"
                  min={0.25}
                  max={2}
                  step={0.05}
                  value={speed}
                  onChange={(e) => setSpeed(Number(e.target.value))}
                  className="flex-1 accent-sky-400"
                />
              </div>
            )}
          </div>

          {/* Sidebar */}
          <div className="border-t md:border-t-0 md:border-l border-slate-800 p-4 overflow-y-auto space-y-4 text-xs">
            <div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".skl,.msh,.ani,.dds,.png,.jpg,.jpeg,.webp"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    void ingestFiles(e.target.files);
                    e.target.value = "";
                  }
                }}
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold tracking-wider uppercase transition cursor-pointer"
              >
                Load Files
              </button>
            </div>

            {error && (
              <div className="rounded-lg bg-rose-500/15 border border-rose-500/40 px-3 py-2 text-rose-200 break-words">
                {error}
              </div>
            )}

            <div className="space-y-3">
              {/* Skeleton */}
              <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-3">
                <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">
                  Skeleton (.skl)
                </div>
                {skl ? (
                  <div className="mt-1 space-y-0.5 text-slate-200">
                    <div className="font-mono text-sky-300 truncate">{skl.name}</div>
                    <div>
                      v{skl.data.version} · {skl.data.bipeds.length} bones
                    </div>
                  </div>
                ) : (
                  <div className="mt-1 text-slate-500">Belum dimuat</div>
                )}
              </div>

              {/* Meshes */}
              <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-3">
                <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">
                  Meshes (.msh) — {meshes.length}
                </div>
                {meshes.length > 0 ? (
                  <div className="mt-1.5 space-y-2">
                    {meshes.map((m) => (
                      <div
                        key={m.name}
                        className="flex items-start justify-between gap-2 text-slate-200"
                      >
                        <div className="min-w-0">
                          <div className="font-mono text-emerald-300 truncate">
                            {m.name}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {m.data.vertexCount} verts · {m.data.faceCount} faces ·{" "}
                            {m.data.subMeshes.length} sub
                          </div>
                        </div>
                        <button
                          onClick={() =>
                            setMeshes((prev) =>
                              prev.filter((item) => item.name !== m.name)
                            )
                          }
                          className="text-slate-500 hover:text-rose-300 cursor-pointer shrink-0"
                          title="Hapus mesh"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="mt-1 text-slate-500">Belum dimuat</div>
                )}
              </div>

              {/* Animation */}
              <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-3">
                <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">
                  Animation (.ani)
                </div>
                {ani ? (
                  <div className="mt-1 space-y-0.5 text-slate-200">
                    <div className="font-mono text-amber-300 truncate">{ani.name}</div>
                    <div>
                      v{ani.data.version} · {ani.data.totalTimeMs}ms ·{" "}
                      {ani.data.tracks.length} tracks · {ani.data.events.length} events
                    </div>
                  </div>
                ) : (
                  <div className="mt-1 text-slate-500">Belum dimuat</div>
                )}
              </div>

              {/* Texture */}
              <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-3">
                <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">
                  Texture (.dds / GD)
                </div>
                {textureInfo ? (
                  <div className="mt-1 space-y-0.5 text-slate-200">
                    <div className="font-mono text-purple-300 truncate">
                      {textureInfo.name}
                    </div>
                    {textureInfo.dds ? (
                      <div>
                        {textureInfo.dds.format} · {textureInfo.dds.width}×
                        {textureInfo.dds.height}
                      </div>
                    ) : (
                      <div>Custom GD Image</div>
                    )}
                  </div>
                ) : (
                  <div className="mt-1 text-slate-500">Belum dimuat</div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
