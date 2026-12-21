import * as THREE from "three";
import {
  LS_COMMON,
  SKY_PLATFORM_ARENA,
  floorAt,
  terrainTriangles,
  getArena,
  parseDds,
  parseMaterialTxt,
  parseMsh,
  type RailingState,
} from "@san-saga/shared";
import {
  buildThreeDdsTexture,
  buildThreeMultiMaterialMesh,
} from "./io3d/io3dThreeBridge";

export class ArenaRenderer {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;

  private shakeTimer = 0;
  private shakeIntensity = 0;
  private shakeStepTimer = 0;
  private shakeOffsetX = 0;
  private shakeOffsetY = 0;
  private shakeSign = 1;
  // ioPlayStage.cpp defaults: fov=45, height=400, dist=1000, lookat_height=200, shakeGap=60ms
  private baseFov = LS_COMMON.camera.fov;
  private chargeZoom = 1;
  private hitZoomOffset = 0;
  private hitZoomTimer = 0;
  private hitZoomDuration = 0.22;
  private camTarget = new THREE.Vector3(0, 1.25, 0);
  private camDistance = 0;
  private arenaBounds = new THREE.Box3();
  private desiredTarget = new THREE.Vector3();
  private proceduralSlabGroup = new THREE.Group();
  private arenaPropsGroup = new THREE.Group();
  private originMapGroup = new THREE.Group();
  private buildOriginLoadToken = 0;
  private floatingPillars: THREE.Mesh[] = [];
  private jumpPadRings: THREE.Mesh[] = [];
  private railingMeshes = new Map<string, THREE.Group>();
  private container: HTMLElement;

  private readonly handleResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  constructor(container: HTMLElement) {
    this.container = container;
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;

    // Bright Lost Saga daytime sky atmosphere
    this.scene.background = new THREE.Color("#7dd3fc");
    this.scene.fog = new THREE.FogExp2("#bae6fd", 0.008);

    this.camera = new THREE.PerspectiveCamera(this.baseFov, w / h, 0.2, 240);
    this.camera.position.set(0, 5.8, 10.6);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    container.appendChild(this.renderer.domElement);

    this.scene.add(this.proceduralSlabGroup);
    this.scene.add(this.arenaPropsGroup);
    this.scene.add(this.originMapGroup);

    this.setupLighting();
    this.buildSkyArena();
    this.rebuildArenaProps("sky_platform", false);

    window.addEventListener("resize", this.handleResize);
  }

  private setupLighting(): void {
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x94a3b8, 1.15);
    hemi.position.set(0, 30, 0);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfffbeb, 1.75);
    sun.position.set(16, 28, 18);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 70;
    const d = 16;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0x7dd3fc, 0.55);
    rim.position.set(-14, 12, -16);
    this.scene.add(rim);
  }

  private buildSkyArena(): void {
    const arena = SKY_PLATFORM_ARENA;
    const w = arena.halfWidth * 2;
    const d = arena.halfDepth * 2;

    // Main floating stone slab (brighter sandstone palette for daytime readability)
    const slabGeom = new THREE.BoxGeometry(w, 1.4, d);
    const slabMat = new THREE.MeshStandardMaterial({
      color: "#cbd5e1",
      roughness: 0.78,
      metalness: 0.08,
    });
    const slab = new THREE.Mesh(slabGeom, slabMat);
    slab.position.set(0, -0.7, 0);
    slab.receiveShadow = true;
    this.proceduralSlabGroup.add(slab);

    // Subtle underside bevel
    const baseGeom = new THREE.BoxGeometry(w - 2.4, 2.2, d - 2.4);
    const baseMat = new THREE.MeshStandardMaterial({
      color: "#64748b",
      roughness: 0.85,
      metalness: 0.15,
    });
    const base = new THREE.Mesh(baseGeom, baseMat);
    base.position.set(0, -2.5, 0);
    this.proceduralSlabGroup.add(base);

    // Subtle tactical grid on surface
    const grid = new THREE.GridHelper(w, 11, 0x0284c7, 0x94a3b8);
    grid.position.y = 0.015;
    const gridMats = Array.isArray(grid.material) ? grid.material : [grid.material];
    for (const m of gridMats) {
      m.transparent = true;
      m.opacity = 0.28;
    }
    this.proceduralSlabGroup.add(grid);

    // Classic Lost Saga arena corner braziers/pillars (leaving wide open drop-zone edges!)
    const cornerMat = new THREE.MeshStandardMaterial({
      color: "#475569",
      roughness: 0.6,
      metalness: 0.35,
    });
    const beaconMat = new THREE.MeshStandardMaterial({
      color: "#f97316",
      emissive: "#ea580c",
      emissiveIntensity: 1.8,
    });
    const cOff = arena.halfWidth - 0.8;
    for (const [cx, cz] of [
      [-cOff, -cOff],
      [cOff, -cOff],
      [-cOff, cOff],
      [cOff, cOff],
    ]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.8, 1.1), cornerMat);
      col.position.set(cx, 0.9, cz);
      col.castShadow = true;
      col.receiveShadow = true;
      const flame = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), beaconMat);
      flame.position.y = 1.25;
      col.add(flame);
      this.proceduralSlabGroup.add(col);
    }

    // Corner decorative obelisks
    const pillarMat = new THREE.MeshStandardMaterial({
      color: "#334155",
      roughness: 0.55,
      metalness: 0.35,
    });
    const capMat = new THREE.MeshStandardMaterial({
      color: "#38bdf8",
      emissive: "#0284c7",
      emissiveIntensity: 1.5,
    });
    const offsets = [
      [-15, -6, -13],
      [15, -4, -14],
      [-16, -2, 8],
      [16, -7, 10],
      [0, -9, -18],
    ];
    for (const [x, y, z] of offsets) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(2.2, 8, 2.2), pillarMat);
      pillar.position.set(x, y, z);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.25, 2.3), capMat);
      cap.position.y = 4.1;
      pillar.add(cap);
      this.proceduralSlabGroup.add(pillar);
      this.floatingPillars.push(pillar);
    }

    // Cloud abyss plane far below for daytime drop-zone reference
    const voidPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 240),
      new THREE.MeshBasicMaterial({
        color: "#e0f2fe",
        transparent: true,
        opacity: 0.72,
      })
    );
    voidPlane.rotation.x = -Math.PI / 2;
    voidPlane.position.y = -12;
    this.scene.add(voidPlane);
  }

  private rebuildArenaProps(
    arenaId: string,
    hideSyntheticGeometry: boolean
  ): void {
    // Dispose existing dynamic props
    this.arenaPropsGroup.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry?.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) m?.dispose();
    });
    while (this.arenaPropsGroup.children.length > 0) {
      this.arenaPropsGroup.remove(this.arenaPropsGroup.children[0]);
    }
    this.jumpPadRings = [];
    this.railingMeshes.clear();

    const arena = getArena(arenaId);
    const w = arena.halfWidth * 2;
    const d = arena.halfDepth * 2;

    const triangles = terrainTriangles[arena.id];
    if (!hideSyntheticGeometry && triangles) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(triangles, 3));
      geometry.computeVertexNormals();
      const floor = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
        color: 0x527793, side: THREE.DoubleSide,
      }));
      floor.receiveShadow = true;
      this.arenaPropsGroup.add(floor);
    } else if (!hideSyntheticGeometry) {
      // Drop-zone border strips
      const borderMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
      const thickness = 0.24;
      const edges = [
        { pos: [0, 0.025, -arena.halfDepth + thickness * 0.5], size: [w, 0.05, thickness] },
        { pos: [0, 0.025, arena.halfDepth - thickness * 0.5], size: [w, 0.05, thickness] },
        { pos: [-arena.halfWidth + thickness * 0.5, 0.025, 0], size: [thickness, 0.05, d] },
        { pos: [arena.halfWidth - thickness * 0.5, 0.025, 0], size: [thickness, 0.05, d] },
      ];
      for (const e of edges) {
        const m = new THREE.Mesh(
          new THREE.BoxGeometry(e.size[0], e.size[1], e.size[2]),
          borderMat.clone()
        );
        m.position.set(e.pos[0], e.pos[1], e.pos[2]);
        this.arenaPropsGroup.add(m);
      }
      borderMat.dispose();

      // Center duel circle
      const centerRing = new THREE.Mesh(
        new THREE.RingGeometry(2.6, 2.8, 48),
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.45,
          side: THREE.DoubleSide,
        })
      );
      centerRing.rotation.x = -Math.PI / 2;
      centerRing.position.y = 0.02;
      this.arenaPropsGroup.add(centerRing);

      // Synthetic elevated platforms (hidden when authentic origin .msh is active)
      for (const plat of arena.platforms) {
        const pw = plat.halfWidth * 2;
        const pd = plat.halfDepth * 2;
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(pw, 0.36, pd),
          new THREE.MeshStandardMaterial({
            color: "#a8a29e",
            roughness: 0.72,
            metalness: 0.1,
          })
        );
        mesh.position.set(plat.x, plat.topY - 0.18, plat.z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const trim = new THREE.Mesh(
          new THREE.BoxGeometry(pw + 0.08, 0.07, pd + 0.08),
          new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
        );
        trim.position.y = 0.16;
        mesh.add(trim);
        this.arenaPropsGroup.add(mesh);
      }
    }

    // Always render interactive Jump Pads so players clearly see launch zones
    for (const pad of arena.jumpPads) {
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(pad.radius, pad.radius * 1.08, 0.14, 24),
        new THREE.MeshStandardMaterial({
          color: "#0f172a",
          roughness: 0.4,
          metalness: 0.6,
        })
      );
      const padY = floorAt(arena, pad.x, pad.z) ?? 0;
      base.position.set(pad.x, padY + 0.07, pad.z);
      base.receiveShadow = true;
      this.arenaPropsGroup.add(base);

      const glowRing = new THREE.Mesh(
        new THREE.RingGeometry(pad.radius * 0.74, pad.radius * 0.84, 32),
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
        })
      );
      glowRing.rotation.x = -Math.PI / 2;
      glowRing.position.set(pad.x, padY + 0.16, pad.z);
      this.arenaPropsGroup.add(glowRing);
      this.jumpPadRings.push(glowRing);
      for (const row of [-0.18, 0.16]) {
        for (const side of [-1, 1]) {
          const mark = new THREE.Mesh(
            new THREE.BoxGeometry(0.48, 0.02, 0.1),
            new THREE.MeshBasicMaterial({ color: 0xa5f3fc })
          );
          mark.rotation.y = -side * 0.5;
          mark.position.set(pad.x + side * 0.19, padY + 0.16, pad.z + row);
          this.arenaPropsGroup.add(mark);
        }
      }
    }

    // Always render Breakable Railings
    for (const rail of arena.railings) {
      const fence = new THREE.Group();
      const timber = arena.id === "coalmine01";
      const length = Math.max(rail.halfWidth, rail.halfDepth) * 2;
      fence.position.set(rail.x, floorAt(arena, rail.x, rail.z) ?? 0, rail.z);
      if (rail.halfDepth > rail.halfWidth) fence.rotation.y = Math.PI / 2;
      const beam = (x: number, y: number, w: number, h: number, depth: number, color: number) => {
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(w, h, depth),
          new THREE.MeshStandardMaterial({ color, roughness: timber ? 0.92 : 0.52 })
        );
        mesh.position.set(x, y, 0);
        mesh.castShadow = mesh.receiveShadow = true;
        fence.add(mesh);
      };
      const spans = Math.ceil(length / 2.5);
      for (let i = 0; i <= spans; i++) {
        const x = (length - 0.24) * (i / spans - 0.5);
        beam(x, rail.height / 2, 0.24, rail.height, 0.3, timber ? 0x743717 : 0x475569);
        beam(x, rail.height - 0.12, 0.27, 0.11, 0.33, timber ? 0xffb838 : 0x38bdf8);
      }
      for (const fraction of [0.32, 0.74]) {
        beam(0, rail.height * fraction, length, 0.18, 0.16, timber ? 0xc3783f : 0x94a3b8);
      }
      this.arenaPropsGroup.add(fence);
      this.railingMeshes.set(rail.id, fence);
    }
  }

  private clearMap(): void {
    for (const mesh of this.originMapGroup.children) {
      if (!(mesh instanceof THREE.Mesh)) continue;
      mesh.geometry.dispose();
      for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        mat.map?.dispose();
        mat.lightMap?.dispose();
        mat.dispose();
      }
    }
    this.originMapGroup.clear();
  }

  setArenaTheme(
    theme: "colosseum01" | "cube_agora" | "coalmine01" | "procedural"
  ): void {
    const token = ++this.buildOriginLoadToken;
    this.clearMap();
    this.proceduralSlabGroup.visible = theme === "procedural";
    if (theme === "procedural") {
      this.rebuildArenaProps("sky_platform", false);
      return;
    }
    this.rebuildArenaProps(theme, false);
    void this.tryLoadOriginMapVisual(theme, token);
  }

  /**
   * Attempts to mount a locally extracted Lost Saga map bundle (`.msh`, `.txt`, `.dds`)
   * from `/assets/origin/maps/<mapName>/` (gitignored). Keeps the collision surface when running without local origin assets.
   */
  async tryLoadOriginMapVisual(
    mapName = "colosseum01",
    loadToken?: number
  ): Promise<boolean> {
    const token = loadToken ?? ++this.buildOriginLoadToken;
    try {
      const baseUrl = `/assets/origin/maps/${mapName}`;
      const manifestRes = await fetch(`${baseUrl}/manifest.json`);
      if (!manifestRes.ok) return false;
      const contentType = manifestRes.headers.get("content-type") ?? "";
      if (contentType.includes("text/html")) return false;

      const manifest = (await manifestRes.json()) as {
        meshFile: string;
        materialFile: string;
        floorYCm?: number;
        floorCenterCm?: [number, number];
        textures: string[];
      };

      const [mshBuf, matText] = await Promise.all([
        fetch(`${baseUrl}/${manifest.meshFile}`).then((r) => {
          if (!r.ok) throw new Error("msh fetch failed");
          return r.arrayBuffer();
        }),
        fetch(`${baseUrl}/${manifest.materialFile}`).then((r) => {
          if (!r.ok) throw new Error("mat fetch failed");
          return r.text();
        }),
      ]);

      const msh = parseMsh(mshBuf);
      const materials = parseMaterialTxt(matText);
      const texturesByName = new Map<string, THREE.Texture>();

      await Promise.all(
        manifest.textures.map(async (texName) => {
          try {
            const res = await fetch(`${baseUrl}/textures/${texName}`);
            if (!res.ok) return;
            const buf = await res.arrayBuffer();
            const dds = parseDds(buf);
            texturesByName.set(texName.toLowerCase(), buildThreeDdsTexture(dds));
          } catch {
            // Skip unreadable texture silently
          }
        })
      );

      if (token !== this.buildOriginLoadToken) return false;
      this.clearMap();

      // True 1:1 Lost Saga scale (0.0124 m/cm matches hero height & camera inside open arena)
      const mapScale = 0.0124;
      const mapMesh = buildThreeMultiMaterialMesh(msh, materials, texturesByName, {
        scale: mapScale,
        flipZ: true,
      });
      const floorYCm = manifest.floorYCm ?? 0;
      const floorCenterCm = manifest.floorCenterCm ?? [0, 0];
      // flipZ negated mesh Z, so shift by +floorCenterCm[1] to re-center on arena (0, 0, 0)
      mapMesh.position.set(
        -floorCenterCm[0] * mapScale,
        -floorYCm * mapScale - 0.02,
        floorCenterCm[1] * mapScale
      );

      this.originMapGroup.add(mapMesh);
      this.proceduralSlabGroup.visible = false;
      this.rebuildArenaProps(mapName, true);
      return true;
    } catch {
      return false;
    }
  }

  addShake(intensity: number, duration = 0.14): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeTimer = Math.max(this.shakeTimer, duration);
  }

  addHitZoom(fovDelta = 5.5, duration = 0.22): void {
    this.hitZoomOffset = Math.max(this.hitZoomOffset, fovDelta);
    this.hitZoomDuration = Math.max(0.08, duration);
    this.hitZoomTimer = Math.max(this.hitZoomTimer, this.hitZoomDuration);
  }

  syncRailings(railings: Record<string, RailingState>): void {
    for (const [id, mesh] of this.railingMeshes) {
      const state = railings[id];
      if (!state) continue;
      mesh.visible = !state.broken;
      for (const part of mesh.children) {
        const mat = (part as THREE.Mesh).material as THREE.MeshStandardMaterial;
        const damaged = state.hp < state.maxHp;
        mat.emissive.setHex(damaged ? 0xea580c : 0x000000);
        mat.emissiveIntensity = damaged ? 0.35 : 0;
      }
    }
  }

  resetCamera(): void {
    this.camDistance = 0;
    this.chargeZoom = 1;
    this.shakeTimer = this.shakeIntensity = this.shakeStepTimer = 0;
    this.shakeOffsetX = this.shakeOffsetY = this.hitZoomTimer = this.hitZoomOffset = 0;
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
  }

  updateCamera(
    fighters: THREE.Vector3[],
    dt: number,
    elapsed: number,
    zoom = 1
  ): void {
    // Smooth micro hit-zoom FOV punch
    if (this.hitZoomTimer > 0) {
      this.hitZoomTimer = Math.max(0, this.hitZoomTimer - dt);
      const t = this.hitZoomTimer / this.hitZoomDuration;
      this.camera.fov = this.baseFov - this.hitZoomOffset * Math.sin(t * Math.PI * 0.5);
      this.camera.updateProjectionMatrix();
      if (this.hitZoomTimer === 0) {
        this.hitZoomOffset = 0;
        this.camera.fov = this.baseFov;
        this.camera.updateProjectionMatrix();
      }
    }

    // Fit both feet and nameplates in perspective, including after a FOV punch.
    // Keep the pitch fixed so movement along the depth axis stays predictable.
    const { height, distance: baseDistance } = LS_COMMON.camera;
    const pitch = Math.atan(height / baseDistance);
    const sin = Math.sin(pitch);
    const cos = Math.cos(pitch);
    const halfHeight = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    const halfWidth = halfHeight * this.camera.aspect;
    if (fighters.length) {
      const bounds = this.arenaBounds.setFromPoints(fighters);
      const center = bounds.getCenter(this.desiredTarget);
      center.y += 1.05;
      // Near-side fighters appear larger in perspective.
      center.z += (bounds.max.z - bounds.min.z) * 0.13;
      this.camTarget.lerp(center, this.camDistance ? 1 - Math.exp(-10 * dt) : 1);
      this.chargeZoom = THREE.MathUtils.lerp(this.chargeZoom, zoom, 1 - Math.exp(-6 * dt));
      let distance = Math.hypot(height, baseDistance) * this.chargeZoom;
      for (const pos of fighters) {
        const x = Math.abs(pos.x - this.camTarget.x) + 0.8;
        const z = pos.z - this.camTarget.z;
        for (const y of [pos.y - this.camTarget.y - 0.25, pos.y - this.camTarget.y + 2.65]) {
          const depth = y * sin + z * cos;
          const screenY = y * cos - z * sin;
          const verticalMargin = screenY > 0 ? 0.58 : 0.51;
          distance = Math.max(distance,
            depth + x / (halfWidth * 0.80),
            depth + Math.abs(screenY) / (halfHeight * verticalMargin));
        }
      }
      // Pull back immediately for a launch. Ease back into close combat.
      this.camDistance = Math.max(distance, THREE.MathUtils.lerp(
        this.camDistance, distance, 1 - Math.exp(-5 * dt)
      ));
    }

    // Stepped 60ms directional hit-shake matching ioPlayStage.cpp
    if (this.shakeTimer > 0) {
      this.shakeTimer -= dt;
      this.shakeStepTimer -= dt;
      if (this.shakeStepTimer <= 0) {
        this.shakeStepTimer = 0.06;
        this.shakeSign = -this.shakeSign;
        const decay = Math.max(0, this.shakeTimer / 0.14);
        this.shakeOffsetX = this.shakeSign * this.shakeIntensity * 0.65 * decay;
        this.shakeOffsetY = Math.abs(this.shakeIntensity) * 0.25 * decay;
      }
      if (this.shakeTimer <= 0) {
        this.shakeIntensity = 0;
        this.shakeOffsetX = 0;
        this.shakeOffsetY = 0;
        this.shakeStepTimer = 0;
      }
    }

    this.camera.position.set(
      this.camTarget.x + this.shakeOffsetX,
      this.camTarget.y + sin * this.camDistance + this.shakeOffsetY,
      this.camTarget.z + cos * this.camDistance
    );
    this.camera.lookAt(this.camTarget);

    // Pulse Jump Pads
    for (let i = 0; i < this.jumpPadRings.length; i++) {
      const s = 0.92 + Math.sin(elapsed * 6 + i * Math.PI) * 0.12;
      this.jumpPadRings[i].scale.setScalar(s);
    }

    // Subtle float on distant monoliths
    for (let i = 0; i < this.floatingPillars.length; i++) {
      this.floatingPillars[i].position.y += Math.sin(elapsed * 0.5 + i * 1.3) * 0.004;
    }
  }

  projectToScreen(worldPos: { x: number; y: number; z: number }): {
    x: number;
    y: number;
    visible: boolean;
  } {
    const v = new THREE.Vector3(worldPos.x, worldPos.y, worldPos.z);
    v.project(this.camera);
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    return {
      x: (v.x * 0.5 + 0.5) * w,
      y: (-v.y * 0.5 + 0.5) * h,
      visible: Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 && Math.abs(v.z) < 1,
    };
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    window.removeEventListener("resize", this.handleResize);
    this.buildOriginLoadToken++;
    this.clearMap();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
