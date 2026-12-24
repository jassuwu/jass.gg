import {
  ACESFilmicToneMapping,
  BackSide,
  BoxGeometry,
  Color,
  Mesh,
  MeshBasicMaterial,
  NeutralToneMapping,
  PMREMGenerator,
  Scene,
  VSMShadowMap,
  WebGLRenderer,
  type WebGLRenderTarget,
} from "three";

/** A white page or a dark one. */
export type Look = "day" | "night";

/** The half of three.js that talks to the card, by itself, because it's the big half. */
export function card(gl: WebGL2RenderingContext, look: Look): WebGLRenderer {
  const renderer = new WebGLRenderer({
    canvas: gl.canvas as HTMLCanvasElement,
    context: gl,
  });
  const day = look === "day";
  /* Film for the dark. In daylight wood is the colour wood is. */
  renderer.toneMapping = day ? NeutralToneMapping : ACESFilmicToneMapping;
  renderer.toneMappingExposure = day ? 1 : 1.05;
  renderer.setClearColor(0x050506, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.type = VSMShadowMap;
  return renderer;
}

/**
 * What the metal and the varnish reflect. In the dark, a black room with a few
 * long lamps in it. By day a pale one with a tall window up on the left, and
 * something dark behind you, or brass has nothing to be bright against.
 */
export function light(renderer: WebGLRenderer, look: Look): WebGLRenderTarget {
  const scene = new Scene();
  const box = new BoxGeometry();
  const lamp = (
    color: number,
    power: number,
    at: [number, number, number],
    size: [number, number, number],
  ): void => {
    const m = new Mesh(
      box,
      new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power) }),
    );
    m.position.set(...at);
    m.scale.set(...size);
    scene.add(m);
  };
  const walls = (...colors: number[]): void => {
    const mats = colors.map(
      (color) => new MeshBasicMaterial({ color, side: BackSide }),
    );
    scene.add(new Mesh(new BoxGeometry(30, 30, 30), mats));
  };
  if (look === "day") {
    /* right, left, above, below, behind you, behind the page */
    walls(0xa39d94, 0xd9e0e8, 0xf2f5fa, 0x6e6256, 0x3f3933, 0xffffff);
    lamp(0xfff6e8, 9, [-8, 7, 7], [5, 8, 0.3]);
    lamp(0xeaf2ff, 5, [2, 13, 3], [12, 0.3, 7]);
    lamp(0xffffff, 3, [12, 2, 5], [0.3, 9, 2.5]);
    lamp(0xffe9cf, 1.6, [3, -11, 6], [9, 0.3, 4]);
  } else {
    walls(0x07070a, 0x07070a, 0x07070a, 0x07070a, 0x07070a, 0x07070a);
    lamp(0xffe3bd, 16, [0, 9, -4], [9, 0.2, 3]);
    lamp(0xffc98a, 9, [-9, 3, -3], [0.2, 6, 1.4]);
    lamp(0xbfd0ff, 5, [10, 2, 1], [0.2, 9, 1.2]);
    lamp(0xf6ffdc, 8, [0, 0, 11], [3.4, 5, 0.2]);
    lamp(0xfff0dd, 3, [0, -9, 3], [8, 0.2, 1]);
  }
  const oven = new PMREMGenerator(renderer);
  const made = oven.fromScene(scene);
  oven.dispose();
  return made;
}
