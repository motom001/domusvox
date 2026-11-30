/**
 * Draws a HouseScene with three.js. Built for the wall tablet: simple shaded
 * blocks without shadows or textures, at most 1.5 device pixels per CSS pixel,
 * and a new picture only when something changes (no animation loop), so the
 * tablet stays cool and the battery is spared.
 */

import {
  AmbientLight,
  BoxGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  Color,
  DirectionalLight,
  DoubleSide,
  EdgesGeometry,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Material,
  Path,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshToonMaterial,
  PerspectiveCamera,
  Scene,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import type { Look } from "./looks.ts";
import { visibleUpTo, type HouseScene, type WallKind } from "./scene.ts";

export interface View {
  /** Rotation around the house in degrees; 0 looks from the bottom edge of the plan. */
  readonly azimuth: number;
  /** Angle above the ground in degrees. */
  readonly elevation: number;
  /** Distance as a multiple of the house size. */
  readonly zoom: number;
}

export const DEFAULT_VIEW: View = { azimuth: -30, elevation: 50, zoom: 1 };
const LIMITS = { elevation: [15, 89], zoom: [0.4, 2.5] } as const;

export function clampView(view: View): View {
  const clamp = (n: number, [min, max]: readonly [number, number]) =>
    Math.min(max, Math.max(min, n));
  return {
    azimuth: ((((view.azimuth + 180) % 360) + 360) % 360) - 180,
    elevation: clamp(view.elevation, LIMITS.elevation),
    zoom: clamp(view.zoom, LIMITS.zoom),
  };
}

/** Whether this browser can draw WebGL at all (some kiosk browsers cannot). */
export function webglAvailable(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return !!(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
  readonly visible: boolean;
}

export class HouseRenderer {
  readonly #renderer: WebGLRenderer;
  readonly #camera = new PerspectiveCamera(40, 1, 0.1, 500);
  readonly #scene = new Scene();
  readonly #content = new Group();
  readonly #canvas: HTMLCanvasElement;
  readonly #onRender: () => void;
  #house: HouseScene | undefined;
  #roofShown = true;
  #look: Look | undefined;
  #level: number | null = null;
  #view: View = DEFAULT_VIEW;
  #frame = 0;
  readonly #resize: ResizeObserver;

  constructor(canvas: HTMLCanvasElement, onRender: () => void = () => undefined) {
    this.#canvas = canvas;
    this.#onRender = onRender;
    this.#renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });
    this.#renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.#scene.add(new HemisphereLight(0xffffff, 0x8a8070, 1.6));
    this.#scene.add(new AmbientLight(0xffffff, 0.4));
    const sun = new DirectionalLight(0xffffff, 1.4);
    sun.position.set(-20, 40, 25);
    this.#scene.add(sun);
    this.#scene.add(this.#content);
    this.#resize = new ResizeObserver(() => {
      this.#requestRender();
    });
    this.#resize.observe(canvas);
  }

  get view(): View {
    return this.#view;
  }

  setView(view: View): void {
    this.#view = clampView(view);
    this.#requestRender();
  }

  /** Shows or hides the roof. */
  setRoof(shown: boolean): void {
    this.#roofShown = shown;
    this.#rebuild();
  }

  /** Shows the floors up to this level (the ones above are lifted off), or all with null. */
  setLevel(level: number | null): void {
    this.#level = level;
    this.#rebuild();
  }

  setScene(house: HouseScene, look: Look): void {
    this.#house = house;
    this.#look = look;
    this.#scene.background = new Color(look.palette.background);
    this.#rebuild();
  }

  /** Where a point of the plan appears on the canvas, in CSS pixels. */
  project(x: number, height: number, z: number): ScreenPoint {
    const v = new Vector3(x, height, z).project(this.#camera);
    return {
      x: ((v.x + 1) / 2) * this.#canvas.clientWidth,
      y: ((1 - v.y) / 2) * this.#canvas.clientHeight,
      visible: v.z > -1 && v.z < 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1,
    };
  }

  dispose(): void {
    cancelAnimationFrame(this.#frame);
    this.#resize.disconnect();
    this.#clear();
    this.#renderer.dispose();
  }

  #clear(): void {
    for (const child of [...this.#content.children]) {
      this.#content.remove(child);
      if (child instanceof Mesh || child instanceof LineSegments) {
        (child.geometry as BufferGeometry).dispose();
        (child.material as Material).dispose();
      }
    }
  }

  #rebuild(): void {
    const house = this.#house;
    const look = this.#look;
    if (!house || !look) return;
    const palette = look.palette;
    this.#clear();
    const level = this.#level;

    for (const area of visibleUpTo(house, house.areas, level)) {
      const shape = new Shape(area.outline.map((p) => new Vector2(p.x, p.y)));
      const geometry = new ShapeGeometry(shape);
      // The shape lies in x/y; turn it so the plan's y becomes z on the ground.
      geometry.rotateX(Math.PI / 2);
      geometry.translate(0, area.top, 0);
      const colour = area.roomId ? (area.lit ? palette.roomLit : palette.room) : palette.slab;
      const material = this.#material(colour);
      material.side = DoubleSide;
      if (area.faint) {
        material.transparent = true;
        material.opacity = 0.35;
        material.depthWrite = false;
      }
      const mesh = new Mesh(geometry, material);
      this.#content.add(mesh);
      if (!area.faint) this.#outline(mesh);
    }

    const colours: Record<WallKind, string> = {
      wall: palette.wall,
      shell: palette.shell,
      window: palette.window,
      door: palette.door,
      opening: palette.background,
    };
    for (const wall of visibleUpTo(house, house.walls, level)) {
      const dx = wall.end.x - wall.start.x;
      const dz = wall.end.y - wall.start.y;
      const length = Math.hypot(dx, dz);
      if (length < 0.01) continue;
      const geometry = new BoxGeometry(length, wall.height, wall.thickness);
      const material = this.#material(colours[wall.kind]);
      const opacity =
        wall.kind === "shell" ? 0.25 : wall.kind === "window" ? 0.6 : look.wallOpacity;
      if (opacity < 1) {
        material.transparent = true;
        material.opacity = opacity;
        material.depthWrite = false;
      }
      const mesh = new Mesh(geometry, material);
      mesh.position.set(
        (wall.start.x + wall.end.x) / 2,
        wall.bottom + wall.height / 2,
        (wall.start.y + wall.end.y) / 2,
      );
      mesh.rotation.y = -Math.atan2(dz, dx);
      this.#content.add(mesh);
      if (wall.kind !== "shell") this.#outline(mesh);
    }

    // The ground around the house, so a basement clearly lies below it.
    if (house.ground) {
      const shape = new Shape(house.ground.outline.map((p) => new Vector2(p.x, p.y)));
      shape.holes.push(new Path(house.ground.hole.map((p) => new Vector2(p.x, p.y))));
      const geometry = new ShapeGeometry(shape);
      geometry.rotateX(Math.PI / 2);
      geometry.translate(0, -0.03, 0);
      const material = new MeshLambertMaterial({
        color: palette.ground,
        side: DoubleSide,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      });
      this.#content.add(new Mesh(geometry, material));
    }

    // The roof only over the whole house; looking at one floor, it would hide the rooms.
    if (house.roof && level === null && this.#roofShown) {
      const positions = house.roof.triangles.flatMap((t) => t.flatMap((v) => [v.x, v.y, v.z]));
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
      geometry.computeVertexNormals();
      const material = new MeshLambertMaterial({
        color: palette.shell,
        side: DoubleSide,
        transparent: true,
        opacity: house.roof.subtle ? 0.18 : 0.55,
        depthWrite: false,
      });
      this.#content.add(new Mesh(geometry, material));
    }

    for (const marker of visibleUpTo(house, house.markers, level)) {
      const geometry =
        marker.kind === "light" ? new SphereGeometry(0.22, 12, 8) : new BoxGeometry(0.3, 0.3, 0.3);
      const mesh = new Mesh(
        geometry,
        look.shading === "flat"
          ? new MeshBasicMaterial({ color: palette.markers[marker.state] })
          : new MeshLambertMaterial({
              color: palette.markers[marker.state],
              emissive:
                marker.state === "on" && marker.kind === "light" ? palette.markers.on : "#000000",
            }),
      );
      mesh.position.set(marker.position.x, marker.height, marker.position.y);
      this.#content.add(mesh);
    }
    this.#requestRender();
  }

  /** A surface material in the shading of the current look. */
  #material(color: string): MeshLambertMaterial | MeshToonMaterial | MeshBasicMaterial {
    switch (this.#look?.shading) {
      case "toon":
        return new MeshToonMaterial({ color });
      case "flat":
        return new MeshBasicMaterial({ color });
      default:
        return new MeshLambertMaterial({ color });
    }
  }

  /** Dark or light lines along the edges of a block, for the comic, blueprint and contrast looks. */
  #outline(mesh: Mesh): void {
    const colour = this.#look?.outline;
    if (!colour) return;
    const lines = new LineSegments(
      new EdgesGeometry(mesh.geometry, 30),
      new LineBasicMaterial({ color: colour }),
    );
    lines.position.copy(mesh.position);
    lines.rotation.copy(mesh.rotation);
    this.#content.add(lines);
  }

  #placeCamera(): void {
    const house = this.#house;
    if (!house) return;
    const { minX, maxX, minY, maxY, minZ, maxZ } = house.bounds;
    const top =
      this.#level === null
        ? maxY
        : Math.min(maxY, (house.floors.find((f) => f.level === this.#level)?.elevation ?? 0) + 3);
    const centre = new Vector3((minX + maxX) / 2, (minY + top) / 2, (minZ + maxZ) / 2);
    const size = Math.max(maxX - minX, maxZ - minZ, top - minY, 4);
    const distance = size * 1.8 * this.#view.zoom;
    const az = (this.#view.azimuth * Math.PI) / 180;
    const el = (this.#view.elevation * Math.PI) / 180;
    this.#camera.position.set(
      centre.x + distance * Math.cos(el) * Math.sin(az),
      centre.y + distance * Math.sin(el),
      centre.z + distance * Math.cos(el) * Math.cos(az),
    );
    this.#camera.lookAt(centre);
  }

  #requestRender(): void {
    if (this.#frame) return;
    this.#frame = requestAnimationFrame(() => {
      this.#frame = 0;
      this.#draw();
    });
  }

  #draw(): void {
    const width = this.#canvas.clientWidth;
    const height = this.#canvas.clientHeight;
    if (width === 0 || height === 0) return;
    this.#renderer.setSize(width, height, false);
    this.#camera.aspect = width / height;
    this.#camera.updateProjectionMatrix();
    this.#placeCamera();
    this.#renderer.render(this.#scene, this.#camera);
    this.#onRender();
  }
}
