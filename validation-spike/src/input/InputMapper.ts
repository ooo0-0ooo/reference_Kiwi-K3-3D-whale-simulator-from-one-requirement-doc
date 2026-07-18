/**
 * InputMapper — 真实键鼠事件 → WhaleInput。
 *
 * W 尾拍 / S 减速 / A 左转 D 右转 / Space 上浮并高跃 / Ctrl 持续深潜（阻止浏览器默认行为）/
 * Shift 强拍 / E 发声（边沿）/ Q 吐泡（按住）/ F 张口突进（边沿）/ V 切换视角 / Esc 暂停。
 * 只产出意图，不直接改变鲸体朝向（转向率随速度缩放由 WhaleMotor 保证）。
 */

import { NEUTRAL_INPUT, type WhaleInput } from '../whale/WhaleMotor.js';

export class InputMapper {
  /** 持续态输入（每模拟步读取） */
  readonly input: WhaleInput = { ...NEUTRAL_INPUT };
  /** 边沿请求（Game 消费一次后清除） */
  lungeQueued = false;
  vocalizeQueued = false;
  cameraQueued = false;
  pauseQueued = false;

  private readonly keys = new Set<string>();
  private mouseDX = 0;
  private mouseDY = 0;
  private attached = false;

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.attached) return;
    // 阻止浏览器默认：Ctrl 组合键、空格滚动
    if (e.code === 'ControlLeft' || e.code === 'ControlRight' || e.code === 'Space') e.preventDefault();
    if (e.repeat) return;
    this.keys.add(e.code);
    if (e.code === 'KeyF') this.lungeQueued = true;
    if (e.code === 'KeyE') this.vocalizeQueued = true;
    if (e.code === 'KeyV') this.cameraQueued = true;
    if (e.code === 'Escape') this.pauseQueued = true;
    this.refresh();
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    this.refresh();
  };

  private readonly onMouseMove = (e: MouseEvent): void => {
    if (!this.attached) return;
    if (document.pointerLockElement) {
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    }
  };

  private readonly onBlur = (): void => {
    this.keys.clear();
    this.refresh();
  };

  attach(): void {
    if (this.attached) return;
    this.attached = true;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('blur', this.onBlur);
  }

  detach(): void {
    this.attached = false;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('blur', this.onBlur);
    this.onBlur();
  }

  /** 消费鼠标增量（返回后清零） */
  consumeMouseDelta(out: { dx: number; dy: number }): void {
    out.dx = this.mouseDX;
    out.dy = this.mouseDY;
    this.mouseDX = 0;
    this.mouseDY = 0;
  }

  private refresh(): void {
    const k = this.keys;
    this.input.stroke = k.has('KeyW') ? 1 : 0;
    this.input.brake = k.has('KeyS') ? 1 : 0;
    // 偏航意图直接表达鲸体转向：A 左转为正，D 右转为负。
    this.input.yaw = (k.has('KeyA') ? 1 : 0) + (k.has('KeyD') ? -1 : 0);
    this.input.pitch = (k.has('Space') ? 1 : 0) + (k.has('ControlLeft') || k.has('ControlRight') ? -1 : 0);
    this.input.powerStroke = k.has('ShiftLeft') || k.has('ShiftRight');
    this.input.bubble = k.has('KeyQ');
  }
}
