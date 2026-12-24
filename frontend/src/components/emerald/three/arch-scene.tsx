'use client';

import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/**
 * The storefront's 3D moment: real product photographs set in gilded mehrab arches, turning in
 * light. The jewellery itself is never modelled or recoloured (the photo is shown unlit, exactly
 * as taken); only the gold frame is 3D, so what the shopper sees stays true to the piece.
 *
 * Loaded only on demand (see arch-stage.tsx and the product gallery): three.js never ships with
 * a page's first download.
 */

export interface ArchPhoto {
  /** A same-origin or CORS-enabled URL (see texture-url.ts). */
  readonly url: string;
}

interface ArchSceneProps {
  /** 'hero': three arches that lean towards the pointer. 'turn': one arch the shopper turns. */
  readonly mode: 'hero' | 'turn';
  readonly photos: readonly ArchPhoto[];
  /** Called once every texture has loaded and the first frame is drawn. */
  readonly onReady?: () => void;
  /** Turning angle in radians for 'turn' mode, driven by the caller (drag or keys). */
  readonly turn?: React.RefObject<number>;
  readonly className?: string;
}

const GOLD = new THREE.Color('#c6a15b');
const EMERALD = new THREE.Color('#0e3b2e');

/** An arch outline (flat bottom, semicircular top) centred on the origin. */
function archShape(width: number, height: number): THREE.Shape {
  const r = width / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-r, -height / 2);
  shape.lineTo(r, -height / 2);
  shape.lineTo(r, height / 2 - r);
  shape.absarc(0, height / 2 - r, r, 0, Math.PI, false);
  shape.lineTo(-r, -height / 2);
  return shape;
}

/** A ShapeGeometry whose UVs span the arch's bounding box (0..1), for a photo cut to its shape. */
function archPlane(width: number, height: number): THREE.ShapeGeometry {
  const geometry = new THREE.ShapeGeometry(archShape(width, height), 48);
  const position = geometry.attributes.position;
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i += 1) {
    uv[i * 2] = (position.getX(i) + width / 2) / width;
    uv[i * 2 + 1] = (position.getY(i) + height / 2) / height;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geometry;
}

/** The gold frame: an arch ring, extruded and bevelled so it catches the light. */
function archFrame(width: number, height: number, thickness: number): THREE.ExtrudeGeometry {
  const outer = archShape(width + thickness * 2, height + thickness * 2);
  const hole = archShape(width + thickness * 0.6, height + thickness * 0.6);
  outer.holes.push(new THREE.Path(hole.getPoints(48)));
  return new THREE.ExtrudeGeometry(outer, {
    depth: thickness * 0.9,
    bevelEnabled: true,
    bevelThickness: thickness * 0.35,
    bevelSize: thickness * 0.25,
    bevelSegments: 3,
    curveSegments: 48,
  });
}

/** Crops a texture like CSS object-fit: cover for a plane of the given aspect ratio. */
function cover(texture: THREE.Texture, planeAspect: number): THREE.Texture {
  const image = texture.image as { width: number; height: number } | undefined;
  const t = texture.clone();
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (image && image.width && image.height) {
    const imageAspect = image.width / image.height;
    if (imageAspect > planeAspect) {
      t.repeat.set(planeAspect / imageAspect, 1);
      t.offset.set((1 - t.repeat.x) / 2, 0);
    } else {
      t.repeat.set(1, imageAspect / planeAspect);
      t.offset.set(0, (1 - t.repeat.y) / 2);
    }
  }
  t.needsUpdate = true;
  return t;
}

function Arch({
  width,
  height,
  front,
  back,
  position = [0, 0, 0],
}: {
  width: number;
  height: number;
  front: THREE.Texture;
  back?: THREE.Texture;
  position?: [number, number, number];
}) {
  const plane = useMemo(() => archPlane(width, height), [width, height]);
  const frame = useMemo(() => archFrame(width, height, 0.06), [width, height]);
  const frontMap = useMemo(() => cover(front, width / height), [front, width, height]);
  const backMap = useMemo(() => (back ? cover(back, width / height) : null), [back, width, height]);
  useEffect(() => () => {
    plane.dispose();
    frame.dispose();
    frontMap.dispose();
    backMap?.dispose();
  }, [plane, frame, frontMap, backMap]);

  return (
    <group position={position}>
      {/* The photograph, unlit so its colours are exactly the photo's */}
      <mesh geometry={plane} position={[0, 0, 0.012]}>
        <meshBasicMaterial map={frontMap} toneMapped={false} />
      </mesh>
      {/* Back: the second photograph, or emerald lacquer */}
      <mesh geometry={plane} position={[0, 0, -0.012]} rotation={[0, Math.PI, 0]}>
        {backMap ? <meshBasicMaterial map={backMap} toneMapped={false} /> : <meshStandardMaterial color={EMERALD} roughness={0.6} />}
      </mesh>
      <mesh geometry={frame} position={[0, 0, -0.05]}>
        <meshStandardMaterial color={GOLD} metalness={1} roughness={0.28} envMapIntensity={1.15} />
      </mesh>
    </group>
  );
}

/**
 * A soft studio light for the gold to reflect, generated in the scene (no file is fetched). Set
 * once the canvas exists; its textures go with the canvas's WebGL context when the stage unmounts.
 */
function addStudioLight({ gl, scene }: { gl: THREE.WebGLRenderer; scene: THREE.Scene }) {
  const pmrem = new THREE.PMREMGenerator(gl);
  const room = new RoomEnvironment();
  scene.environment = pmrem.fromScene(room, 0.04).texture;
  room.dispose();
  pmrem.dispose();
}

function HeroArches({ photos, onReady }: { photos: readonly ArchPhoto[]; onReady?: () => void }) {
  const textures = useLoader(THREE.TextureLoader, photos.map((p) => p.url));
  const group = useRef<THREE.Group>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const readyCalled = useRef(false);
  const { size } = useThree();

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      pointer.current.x = (event.clientX / window.innerWidth) * 2 - 1;
      pointer.current.y = (event.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  useFrame((state, delta) => {
    const g = group.current;
    if (!g) return;
    const t = state.clock.elapsedTime;
    // Lean towards the pointer, with a slow breathing turn when it is still
    const targetY = pointer.current.x * 0.32 + Math.sin(t * 0.35) * 0.08;
    const targetX = pointer.current.y * 0.12 + Math.cos(t * 0.3) * 0.03;
    g.rotation.y = THREE.MathUtils.damp(g.rotation.y, targetY, 3, delta);
    g.rotation.x = THREE.MathUtils.damp(g.rotation.x, targetX, 3, delta);
    if (!readyCalled.current) {
      readyCalled.current = true;
      onReady?.();
    }
  });

  // The DOM triptych's proportions (globals: hero arches 200x330, 250x460, 200x330)
  const scale = size.width < 480 ? 0.92 : 1;
  const [a, b, c] = [textures[0], textures[1] ?? textures[0], textures[2] ?? textures[0]];
  return (
    <group ref={group} scale={scale}>
      <Arch width={1.2} height={1.98} front={b} position={[-1.15, -0.3, -0.25]} />
      <Arch width={1.5} height={2.76} front={a} position={[0, 0, 0.15]} />
      <Arch width={1.2} height={1.98} front={c} position={[1.15, -0.3, -0.25]} />
    </group>
  );
}

function TurningArch({ photos, onReady, turn }: { photos: readonly ArchPhoto[]; onReady?: () => void; turn?: React.RefObject<number> }) {
  const textures = useLoader(THREE.TextureLoader, photos.slice(0, 2).map((p) => p.url));
  const group = useRef<THREE.Group>(null);
  const readyCalled = useRef(false);

  useFrame((state, delta) => {
    const g = group.current;
    if (!g) return;
    const target = turn?.current ?? 0;
    g.rotation.y = THREE.MathUtils.damp(g.rotation.y, target, 6, delta);
    g.rotation.x = Math.sin(state.clock.elapsedTime * 0.6) * 0.025;
    g.position.y = Math.sin(state.clock.elapsedTime * 0.8) * 0.03;
    if (!readyCalled.current) {
      readyCalled.current = true;
      onReady?.();
    }
  });

  return (
    <group ref={group}>
      <Arch width={1.9} height={2.6} front={textures[0]} back={textures[1]} />
    </group>
  );
}

export default function ArchScene({ mode, photos, onReady, turn, className }: ArchSceneProps) {
  return (
    <Canvas
      className={className}
      dpr={[1, 1.75]}
      camera={{ position: [0, 0, mode === 'hero' ? 5.3 : 5.6], fov: 38 }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      frameloop="always"
      aria-hidden="true"
      onCreated={addStudioLight}
    >
      <ambientLight intensity={0.35} />
      <directionalLight position={[2.5, 3, 4]} intensity={1.4} />
      <Suspense fallback={null}>
        {mode === 'hero' ? (
          <HeroArches photos={photos} onReady={onReady} />
        ) : (
          <TurningArch photos={photos} onReady={onReady} turn={turn} />
        )}
      </Suspense>
    </Canvas>
  );
}
