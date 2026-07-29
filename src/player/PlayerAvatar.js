import {
  BoxGeometry,
  CapsuleGeometry,
  Color,
  Group,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PlayerState } from './Player.js';
import { clamp, damp } from '../core/MathUtils.js';

/**
 * The player's visible body, plus the parachute canopy.
 *
 * Third person needs something to look at, and the canopy needs to be seen for
 * the skydiving sequence to read at all. Both are drawn in *world* space and
 * positioned from the player's cached world transform, rather than being
 * parented into a vehicle's frame — that way one object works identically
 * whether the player is on a hillside or walking through a moving carriage,
 * and there is no re-parenting to go wrong.
 *
 * The body is hidden in first person so it cannot intersect the near plane.
 */

export class PlayerAvatar {
  constructor(scene) {
    this.group = new Group();
    this.group.name = 'PlayerAvatar';
    scene.add(this.group);

    const cloth = new MeshStandardMaterial({ color: new Color(0x2f3b4a), roughness: 0.85 });
    const skin = new MeshStandardMaterial({ color: new Color(0xc99b74), roughness: 0.7 });
    const accent = new MeshStandardMaterial({ color: new Color(0xd4b483), roughness: 0.5, metalness: 0.3 });

    // Body: torso, limbs and head, merged into two meshes.
    const clothParts = [];
    const torso = new CapsuleGeometry(0.19, 0.42, 4, 8);
    torso.translate(0, 1.16, 0);
    clothParts.push(torso);
    for (const side of [-1, 1]) {
      const arm = new CapsuleGeometry(0.065, 0.44, 3, 6);
      arm.translate(side * 0.26, 1.16, 0);
      clothParts.push(arm);
      const leg = new CapsuleGeometry(0.085, 0.5, 3, 6);
      leg.translate(side * 0.11, 0.5, 0);
      clothParts.push(leg);
    }
    this.bodyMesh = new Mesh(mergeGeometries(clothParts, false), cloth);
    this.bodyMesh.castShadow = true;
    this.group.add(this.bodyMesh);

    const head = new SphereGeometry(0.115, 10, 8);
    head.translate(0, 1.55, 0);
    this.headMesh = new Mesh(head, skin);
    this.headMesh.castShadow = true;
    this.group.add(this.headMesh);

    // Harness, visible whenever the rig is worn.
    const harness = new BoxGeometry(0.42, 0.3, 0.22);
    harness.translate(0, 1.2, 0.16);
    this.packMesh = new Mesh(harness, accent);
    this.group.add(this.packMesh);

    this._buildCanopy();

    this.visible = false;
    this.group.visible = false;
    this._swing = 0;
  }

  /**
   * A ram-air canopy: a curved wing built from spanwise cells, with lines
   * running down to the harness.
   */
  _buildCanopy() {
    this.canopyGroup = new Group();
    this.canopyGroup.visible = false;
    this.group.add(this.canopyGroup);

    const fabric = new MeshStandardMaterial({
      color: new Color(0xd94f3d),
      roughness: 0.88,
      side: 2,
    });
    const fabricAlt = new MeshStandardMaterial({ color: new Color(0xf2f0e6), roughness: 0.88, side: 2 });
    const lineMat = new MeshStandardMaterial({ color: new Color(0x2a2a2a), roughness: 0.9 });

    const cells = 9;
    const span = 6.4;
    const chord = 2.5;
    const primary = [];
    const secondary = [];

    for (let i = 0; i < cells; i++) {
      const t = i / (cells - 1);
      const x = (t - 0.5) * span;
      // Elliptical planform, with the tips swept down into an arc.
      const droop = Math.pow(Math.abs(t - 0.5) * 2, 2) * 1.15;
      const cellChord = chord * (0.72 + 0.28 * Math.cos((t - 0.5) * Math.PI));
      const cell = new BoxGeometry(span / cells + 0.02, 0.36, cellChord);
      cell.rotateZ((t - 0.5) * 0.5);
      cell.translate(x, 5.4 - droop, 0);
      (i % 2 === 0 ? primary : secondary).push(cell);
    }

    this.canopyGroup.add(new Mesh(mergeGeometries(primary, false), fabric));
    this.canopyGroup.add(new Mesh(mergeGeometries(secondary, false), fabricAlt));

    // Rigging lines: thin boxes from the canopy down to the shoulders.
    const lines = [];
    for (let i = 0; i < 6; i++) {
      const t = i / 5;
      const x = (t - 0.5) * span * 0.82;
      const droop = Math.pow(Math.abs(t - 0.5) * 2, 2) * 1.15;
      const top = 5.4 - droop - 0.2;
      const bottom = 1.35;
      const height = top - bottom;
      const line = new BoxGeometry(0.02, height, 0.02);
      line.translate(x * 0.55, bottom + height / 2, 0);
      // Splay the lines outward toward the canopy.
      const skew = new BoxGeometry(0.02, 0.02, 0.02);
      skew.translate(x, top, 0);
      lines.push(line, skew);
    }
    this.canopyGroup.add(new Mesh(mergeGeometries(lines, false), lineMat));
  }

  /**
   * @param {import('./Player.js').Player} player
   * @param {boolean} showBody whether the body should be drawn (third person)
   */
  update(dt, player, showBody) {
    const skydiving = player.state === PlayerState.FREEFALL || player.state === PlayerState.PARACHUTE;
    const wantVisible = showBody || skydiving;

    this.group.visible = wantVisible;
    if (!wantVisible) return;

    // The world transform is already computed by the player each frame, so
    // this works the same inside a vehicle as it does out in the open.
    this.group.position.copy(player.worldPosition);
    this.group.rotation.y = player.getWorldYaw();

    const underCanopy = player.state === PlayerState.PARACHUTE;
    this.canopyGroup.visible = underCanopy;
    this.packMesh.visible = !underCanopy;

    if (underCanopy) {
      // The canopy leads the turn and the pilot swings beneath it.
      const lateral = clamp(player.velocity.x * Math.cos(player.yaw) - player.velocity.z * Math.sin(player.yaw), -12, 12);
      this._swing = damp(this._swing, lateral * 0.02, 3, dt);
      this.canopyGroup.rotation.z = this._swing;
      this.canopyGroup.rotation.x = clamp(-player.velocity.y * 0.012, -0.25, 0.25);
      this.bodyMesh.rotation.z = this._swing * 0.6;
    } else if (player.state === PlayerState.FREEFALL) {
      // Belly to earth.
      this.bodyMesh.rotation.x = -1.1;
      this.headMesh.position.y = 1.35;
      this.bodyMesh.rotation.z = 0;
    } else {
      this.bodyMesh.rotation.x = damp(this.bodyMesh.rotation.x, 0, 8, dt);
      this.bodyMesh.rotation.z = damp(this.bodyMesh.rotation.z, 0, 8, dt);
      this.headMesh.position.y = 1.55;
    }
  }

  dispose() {
    this.group.parent?.remove(this.group);
  }
}
