// Loads a scene in the browser. A scene is the folder scenes/NAME: scene.js has the size and the names of the layers, and every layer is a file of its own.

/** The scenes on the disk: { name: [its files] }. */
export const scenesOnDisk = async () => (await fetch('/scenes')).json();

/**
 * Gives { size, seed, layers: [{ name, paint }], missing } for `describe` in `picture.js`. `missing` are the layers of the list that have no file yet,
 * so a picture shows from its first layer on. Another `version` reads all files of the scene again.
 */
export async function loadScene(scene, version = 0) {
  const files = (await scenesOnDisk())[scene];
  if (!files) throw new Error(`There is no scenes/${scene}/scene.js`);
  const load = async (file) => {
    try {
      return (await import(`/v${version}/scenes/${scene}/${file}`)).default;
    } catch (error) {
      throw new Error(`${file} or a file that it imports: ${error.message}`, { cause: error });
    }
  };
  const { size, seed, layers } = await load('scene.js') ?? {};
  if (!Array.isArray(size) || !Array.isArray(layers)) throw new Error("scene.js exports { size: [width, height], layers: ['sky', 'sea'] }");
  const written = layers.filter((name) => files.includes(`${name}.js`));
  const paints = await Promise.all(written.map((name) => load(`${name}.js`)));
  return { size, seed, layers: written.map((name, i) => ({ name, paint: paints[i] })), missing: layers.filter((name) => !written.includes(name)) };
}
