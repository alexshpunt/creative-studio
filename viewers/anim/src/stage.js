// The plain stage of the pages: a floor with a grid, the sun and a soft light.
import * as THREE from 'three/webgpu';

export const PLAIN = {
  fog: { color: 0xe9e7e1, near: 12, far: 32 }, ambient: { sky: 0xffffff, ground: 0xc4c1ba, intensity: 1.7 },
  sun: { color: 0xfffaf2, intensity: 2.2 }, brightness: 1,
};

export function stage(renderer) {
  const scene = new THREE.Scene();
  const ambient = new THREE.HemisphereLight(), sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 4;
  sun.shadow.normalBias = 0.01;
  scene.add(ambient, sun, sun.target);
  function light({ center, radius }) {
    const size = radius + 0.3;
    sun.target.position.copy(center);
    sun.position.set(2.5, 5, 3).setLength(size + 5).add(center);
    Object.assign(sun.shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: 1, far: size * 4 + 10 });
    sun.shadow.camera.updateProjectionMatrix();
  }

  // One tile is one metre, with a line every 25 cm.
  const tile = Object.assign(document.createElement('canvas'), { width: 512, height: 512 });
  const ink = tile.getContext('2d');
  ink.fillStyle = '#d9d7d0';
  ink.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4; i++) {
    ink.fillStyle = i ? '#c9c6be' : '#98958d';
    const width = i ? 3 : 6;
    ink.fillRect(i * 128, 0, width, 512);
    ink.fillRect(0, i * 128, 512, width);
  }
  const ground = new THREE.CanvasTexture(tile);
  ground.colorSpace = THREE.SRGBColorSpace;
  ground.wrapS = ground.wrapT = THREE.RepeatWrapping;
  ground.repeat.set(200, 200);
  ground.anisotropy = renderer.getMaxAnisotropy();
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ map: ground, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  return { scene, ambient, sun, light, ground, floor };
}
