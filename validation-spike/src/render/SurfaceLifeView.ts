import * as THREE from 'three';
import type { OceanSurface } from '../ocean/OceanSurface.js';

interface Boat {
  group: THREE.Group;
  x: number;
  z: number;
  heading: number;
  speed: number;
  phase: number;
  pushX: number;
  pushZ: number;
  hitPitch: number;
  hitRoll: number;
  hitCooldown: number;
}

export interface SurfaceWhalePose {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  bodyRadius?: number;
}

export class SurfaceLifeView {
  private readonly boats: Boat[] = [];
  impactCount = 0;
  lastImpactStrength = 0;

  get count(): number {
    return this.boats.length;
  }

  positionOf(index: number): { x: number; z: number } {
    const boat = this.boats[index];
    return boat ? { x: boat.x, z: boat.z } : { x: 0, z: 0 };
  }

  constructor(private readonly scene: THREE.Scene, private readonly ocean: OceanSurface) {
    const starts: ReadonlyArray<readonly [number, number, number, number]> = [
      [12, 18, 0.65, 1.05],
      [-28, 18, -1.9, 0.82],
      [18, -31, 2.65, 0.95],
      [-42, -18, 1.2, 0.7],
    ];
    for (let i = 0; i < starts.length; i++) {
      const [x, z, heading, speed] = starts[i]!;
      const group = this.makeBoat(i);
      group.position.set(x, 0, z);
      scene.add(group);
      this.boats.push({
        group, x, z, heading, speed, phase: i * 1.73,
        pushX: 0, pushZ: 0, hitPitch: 0, hitRoll: 0, hitCooldown: 0,
      });
    }
  }

  private makeBoat(index: number): THREE.Group {
    const boat = new THREE.Group();
    const hullColor = [0xd84f3f, 0xf0eee5, 0x3f87a6, 0xe0b849][index % 4]!;
    const hull = new THREE.Mesh(
      new THREE.BoxGeometry(2.0, 0.72, 5.2),
      new THREE.MeshStandardMaterial({ color: hullColor, roughness: 0.68 }),
    );
    hull.position.y = 0.12;
    hull.scale.set(1, 1, 0.92);
    boat.add(hull);
    const bow = new THREE.Mesh(
      new THREE.ConeGeometry(1.0, 1.7, 4),
      new THREE.MeshStandardMaterial({ color: hullColor, roughness: 0.7 }),
    );
    bow.rotation.x = Math.PI / 2;
    bow.rotation.y = Math.PI / 4;
    bow.position.set(0, 0.12, 3.0);
    boat.add(bow);
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(1.65, 0.18, 3.3),
      new THREE.MeshStandardMaterial({ color: 0xf5f1dc, roughness: 0.8 }),
    );
    deck.position.y = 0.58;
    boat.add(deck);
    const consoleMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.9, 0.7, 0.7),
      new THREE.MeshStandardMaterial({ color: 0xdce9e7, roughness: 0.42, metalness: 0.08 }),
    );
    consoleMesh.position.set(0, 1.0, 0.55);
    boat.add(consoleMesh);
    boat.add(this.makePerson(-0.38, 0.15, index), this.makePerson(0.38, -0.55, index + 1));
    boat.scale.setScalar(0.9);
    return boat;
  }

  private makePerson(x: number, z: number, variant: number): THREE.Group {
    const person = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.23, 0.72, 8),
      new THREE.MeshStandardMaterial({ color: variant % 2 === 0 ? 0x315b75 : 0xd56b45, roughness: 0.88 }),
    );
    body.position.y = 1.16;
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.2, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xd9a77e, roughness: 0.92 }),
    );
    head.position.y = 1.73;
    person.position.set(x, 0, z);
    person.add(body, head);
    return person;
  }

  update(dt: number, time: number, whale: SurfaceWhalePose): void {
    for (const boat of this.boats) {
      boat.heading += Math.sin(time * 0.08 + boat.phase) * dt * 0.035;
      boat.x += Math.sin(boat.heading) * boat.speed * dt + boat.pushX * dt;
      boat.z += Math.cos(boat.heading) * boat.speed * dt + boat.pushZ * dt;
      let dx = boat.x - whale.x;
      let dz = boat.z - whale.z;
      let distance = Math.hypot(dx, dz);
      boat.hitCooldown = Math.max(0, boat.hitCooldown - dt);
      // 只在船体与鲸体真正重叠时响应，取消远距离“空气墙”。
      const contactRadius = (whale.bodyRadius ?? 2.25) + 2.05;
      if (distance < contactRadius && whale.y > -4.5) {
        if (distance < 0.1) {
          dx = Math.abs(whale.vz) > 0.1 ? -whale.vz : 1;
          dz = Math.abs(whale.vx) > 0.1 ? whale.vx : 0;
          distance = Math.hypot(dx, dz);
        }
        const inv = 1 / distance;
        const penetration = contactRadius - distance;
        const whaleSpeed = Math.hypot(whale.vx, whale.vz);
        const force = 2.6 + whaleSpeed * 1.15 + penetration * 1.4;
        boat.x += dx * inv * penetration * 0.72;
        boat.z += dz * inv * penetration * 0.72;
        boat.pushX += dx * inv * force + whale.vx * 0.28;
        boat.pushZ += dz * inv * force + whale.vz * 0.28;
        boat.hitPitch += Math.min(0.32, force * 0.035);
        boat.hitRoll += Math.sign(dx * Math.cos(boat.heading) - dz * Math.sin(boat.heading)) * Math.min(0.42, force * 0.045);
        if (boat.hitCooldown <= 0) {
          boat.hitCooldown = 0.65;
          this.impactCount++;
          this.lastImpactStrength = force;
        }
      }
      boat.pushX *= Math.max(0, 1 - dt * 0.9);
      boat.pushZ *= Math.max(0, 1 - dt * 0.9);
      boat.hitPitch *= Math.max(0, 1 - dt * 2.4);
      boat.hitRoll *= Math.max(0, 1 - dt * 2.0);
      if (Math.hypot(boat.x, boat.z) > 105) boat.heading += Math.PI * dt * 0.45;
      const waterY = this.ocean.sampleHeight(boat.x, boat.z, time);
      boat.group.position.set(boat.x, waterY + 0.18 + Math.sin(time * 1.1 + boat.phase) * 0.08, boat.z);
      boat.group.rotation.set(
        Math.sin(time * 0.72 + boat.phase) * 0.035 + boat.hitPitch,
        boat.heading,
        Math.sin(time * 0.58 + boat.phase * 1.4) * 0.045 + boat.hitRoll,
      );
    }
  }

  dispose(): void {
    for (const boat of this.boats) {
      boat.group.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        child.geometry.dispose();
        (child.material as THREE.Material).dispose();
      });
      boat.group.removeFromParent();
    }
    void this.scene;
  }
}
