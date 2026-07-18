import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { WhaleRig } from '../../src/render/WhaleRig.js';

describe('WhaleRig root pose', () => {
  it.each([
    { yaw: 0, pitch: 0 },
    { yaw: 0.4, pitch: 0 },
    { yaw: -0.8, pitch: 0 },
    { yaw: 1.2, pitch: 0.35 },
    { yaw: -1.1, pitch: -0.45 },
  ])('keeps the model head axis aligned with motor forward ($yaw, $pitch)', ({ yaw, pitch }) => {
    const quaternion = WhaleRig.composePoseQuaternion(yaw, pitch, 0.25, new THREE.Quaternion());
    const modelForward = new THREE.Vector3(1, 0, 0).applyQuaternion(quaternion);
    const expectedForward = new THREE.Vector3(
      Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch),
      Math.cos(yaw) * Math.cos(pitch),
    );

    expect(modelForward.distanceTo(expectedForward)).toBeLessThan(1e-6);
  });
});
