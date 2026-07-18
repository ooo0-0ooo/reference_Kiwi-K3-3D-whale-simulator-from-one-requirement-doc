/** yuka 0.7.x 未附带 TS 类型；这里声明本项目用到的最小 API 面。 */
declare module 'yuka' {
  export class Vector3 {
    x: number;
    y: number;
    z: number;
    constructor(x?: number, y?: number, z?: number);
    set(x: number, y: number, z: number): this;
    copy(v: Vector3): this;
    clone(): Vector3;
    add(v: Vector3): this;
    sub(v: Vector3): this;
    multiplyScalar(s: number): this;
    normalize(): this;
    length(): number;
    squaredLength(): number;
    distanceTo(v: Vector3): number;
    squaredDistanceTo(v: Vector3): number;
    dot(v: Vector3): number;
  }

  export class SteeringBehavior {
    weight: number;
    active: boolean;
    calculate(vehicle: Vehicle, force: Vector3, delta: number): Vector3;
  }

  export class AlignmentBehavior extends SteeringBehavior {}
  export class CohesionBehavior extends SteeringBehavior {}
  export class SeparationBehavior extends SteeringBehavior {}

  export class SteeringManager {
    behaviors: SteeringBehavior[];
    add(behavior: SteeringBehavior): this;
    remove(behavior: SteeringBehavior): this;
    calculate(force: Vector3, delta: number): Vector3;
  }

  export class Vehicle {
    position: Vector3;
    velocity: Vector3;
    rotation: unknown;
    mass: number;
    maxSpeed: number;
    maxForce: number;
    maxTurnRate: number;
    neighbors: Vehicle[];
    steering: SteeringManager;
    boundingRadius: number;
    update(delta: number): void;
  }

  export class EntityManager {
    entities: unknown[];
    add(entity: unknown): this;
    remove(entity: unknown): this;
    update(delta: number): void;
  }
}
