/**
 * Space-Time XR input orchestration — OpenNexus parity (controller bindings).
 *
 * Galaxy controllers: Left X cycles forward, Left grip cycles back, Left Y opens the menu,
 * Right grip toggles God mode, Right stick down teleports (64 m).
 * Pico controllers: Left X cycles forward, Left grip cycles back (same reverse as Galaxy),
 * Left Y unbound from mode cycle, menu button opens the menu, Right grip toggles God mode.
 * Hands (either headset): left palm leaves God mode for third follow, left fist enters God mode,
 * left point moves, right point aims teleport, right fist commits teleport, right pinch selects the menu.
 */
import * as THREE from 'three';
import { SceneManagerXrInput } from './sceneManagerXrInput.js';
import {
  applyDeadzone,
  readLeftThumbstickAxes,
} from './sceneManagerXrAxes.js';
import {
  createSceneManagerXrControllerVisuals,
} from './sceneManagerXrControllerVisuals.js';
import {
  readButtonEdge,
  readSqueezePressed,
} from './sceneManagerXrGamepadButtons.js';
import {
  labelSpacetimeXrControlMode,
  SPACETIME_XR_CONTROL_THIRD_FOLLOW,
  SpacetimeXrAvatarView,
} from './spacetimeXrAvatarView.js';
import { SpacetimeXrFreeFlight } from './spacetimeXrFreeFlight.js';
import { SpacetimeXrLocomotion } from './spacetimeXrLocomotion.js';
import { SpacetimeXrMenu } from './spacetimeXrMenu.js';
import { SpacetimeXrModeHud } from './spacetimeXrModeHud.js';
import { SpacetimeXrTeleport } from './spacetimeXrTeleport.js';
import { XrAvatarLocomotionAnims } from './xrAvatarLocomotionAnims.js';
import { resolveSpacetimeControllerProfile } from './spacetimeXrControllerProfile.js';
import {
  classifyHandPose,
  pointStickAxes,
  readHandJoints,
} from './spacetimeXrHandPoses.js';

/** Galaxy XR / Quest — left controller face buttons. */
const TOGGLE_VIEW_BUTTON_X = 4;
const TOGGLE_LOCO_BUTTON = 3;
/** Left Y — Galaxy opens the menu. Pico cycles the view backward. */
const DROP_OR_MENU_BUTTON_Y = 5;
/** Pico system menu button on the standard gamepad map. */
const PICO_MENU_BUTTON = 6;

export class SpacetimeXrInteraction {
  /**
   * @param {{ scene: import('three').Scene, renderer: import('three').WebGLRenderer, locomotionRig: import('three').Group, playerRoot: import('three').Group, camera: import('three').Camera, getVrm: () => import('@pixiv/three-vrm').VRM|null, onPickAvatar?: () => void, onControlModeChange?: (mode: string, label: string) => void }} ctx
   */
  constructor(ctx) {
    this.input = new SceneManagerXrInput();
    this.controllerVisuals = createSceneManagerXrControllerVisuals({
      scene: ctx.scene,
      renderer: ctx.renderer,
      alwaysShowTargetRay: true,
    });
    this.controllerVisuals.prepare(ctx.renderer);
    this.locomotion = new SpacetimeXrLocomotion({
      locomotionRig: ctx.locomotionRig,
      camera: ctx.camera,
      playerRoot: ctx.playerRoot,
    });
    this.freeFlight = new SpacetimeXrFreeFlight({
      locomotionRig: ctx.locomotionRig,
      camera: ctx.camera,
    });
    this.avatarView = new SpacetimeXrAvatarView({
      locomotionRig: ctx.locomotionRig,
      playerRoot: ctx.playerRoot,
      camera: ctx.camera,
      getVrm: ctx.getVrm,
      locomotion: this.locomotion,
    });
    this.teleport = new SpacetimeXrTeleport({
      scene: ctx.scene,
      locomotionRig: ctx.locomotionRig,
      camera: ctx.camera,
      playerRoot: ctx.playerRoot,
    });
    this.menu = new SpacetimeXrMenu({
      scene: ctx.scene,
      avatarView: this.avatarView,
      locomotion: this.locomotion,
      onPickAvatar: ctx.onPickAvatar,
      onControlModeChange: (mode, label) => this._emitControlMode(mode, label),
      shouldIgnoreY: () => this._controllerProfile !== 'galaxy' || this._handsLead,
    });
    this.modeHud = new SpacetimeXrModeHud({ camera: ctx.camera });
    this.locoAnims = new XrAvatarLocomotionAnims();
    this._getVrm = ctx.getVrm || null;
    this._locoBoundVrm = null;
    this._moveSample = null;
    this.onControlModeChange = ctx.onControlModeChange || null;
    this._prevLeftX = false;
    this._prevLeftStick = false;
    this._prevLeftGrip = false;
    this._prevLeftY = false;
    this._prevRightGrip = false;
    this._prevPicoMenu = false;
    this._poseLeft = 'none';
    this._poseRight = 'none';
    this._controllerProfile = 'galaxy';
    this._handsLead = false;
    /** First XR frame after sessionstart: seed button edges (held X must not cycle). */
    this._primeButtons = false;
    this._emitControlMode(this.avatarView.controlMode);
  }

  /** @param {string} mode @param {string} [label] */
  _emitControlMode(mode, label) {
    const resolved = label || labelSpacetimeXrControlMode(mode);
    this.modeHud.setMode(mode, resolved);
    this.onControlModeChange?.(mode, resolved);
  }

  onSessionStart(session) {
    this.input.reset();
    this.locomotion.reset();
    this.freeFlight.reset();
    this.avatarView.onSessionStart();
    this.teleport.reset();
    this.menu.reset();
    this.controllerVisuals.onSessionStart(session);
    this.modeHud.setPresenting(true);
    if (this.freeFlight.active) {
      this.modeHud.setMode('free_flight', 'God mode');
    } else {
      this._emitControlMode(this.avatarView.controlMode);
    }
    this._prevLeftX = false;
    this._prevLeftStick = false;
    this._prevLeftGrip = false;
    this._prevLeftY = false;
    // Galaxy often reports Left X already pressed on the first WebXR frames after
    // sessionstart; priming avoids an accidental third_free → first_person cycle
    // (~300–500 ms) that looks like a VR freeze when the headset slides into the avatar.
    this._primeButtons = true;
  }

  onSessionEnd() {
    this.input.reset();
    this.locomotion.reset();
    this.freeFlight.reset();
    this.avatarView.reset();
    this.teleport.reset();
    this.menu.reset();
    this.controllerVisuals.onSessionEnd();
    this.modeHud.setPresenting(false);
    this.locoAnims.reset();
    this._moveSample = null;
    this._prevLeftX = false;
    this._prevLeftStick = false;
    this._prevLeftGrip = false;
    this._prevLeftY = false;
    this._primeButtons = false;
  }

  /** @param {THREE.Vector3|null|undefined} [spawnFocus] */
  applyEntryStandoff(spawnFocus = null) {
    this.avatarView.applyEntryStandoff(spawnFocus);
  }

  /**
   * Re-plant a first-person embodied avatar at the live viewpoint so sessionend
   * persist captures the walked pose. Call before reading playerRoot for persist
   * and before onSessionEnd() resets the control mode.
   * @returns {boolean} true when the avatar was re-planted
   */
  replantFirstPersonAvatarForSessionExit() {
    return this.avatarView.replantFirstPersonAvatarForSessionExit();
  }

  /**
   * @param {number} deltaSeconds
   * @param {XRFrame|null} frame
   * @param {XRReferenceSpace|null} referenceSpace
   * @param {XRInputSource[]} inputSources
   */
  update(deltaSeconds, frame, referenceSpace, inputSources) {
    const pointers = this.input.update(frame, referenceSpace, inputSources);
    const hands = this._readHands(frame, referenceSpace, pointers);
    this._applyHandPoses(hands, pointers, frame, referenceSpace);
    this.menu.update(pointers, frame, referenceSpace);
    if (!this._handsLead) this._updateButtons(pointers);
    this.avatarView.updateTransition(deltaSeconds);
    this.avatarView.finishDeferredFollowYawAlign(frame, referenceSpace);
    this.controllerVisuals.updateTargetReticles(
      pointers,
      (pointer) => this.menu.raycastDistance(pointer),
    );
    this.controllerVisuals.update(frame, referenceSpace, pointers);

    const pinch = {
      left: hands.left === 'pinch',
      right: hands.right === 'pinch',
    };
    if (this.freeFlight.active) {
      this._updateLocoAnims(deltaSeconds, pointers);
      this.freeFlight.update(deltaSeconds, pointers, pinch);
      this.teleport.reset();
      this._publishGodHud();
      return;
    }

    const right = pointers.find((p) => p.handedness === 'right') || null;
    this.teleport.update(right, frame, referenceSpace, this._handTeleport(hands, right));

    const firstPersonEmbody = this.avatarView.isFirstPerson();
    const preferAvatarMove = this.avatarView.prefersAvatarStickMove();

    const leftStick = pointers.find((p) => p.handedness === 'left') || null;
    const moveAxes = leftStick ? readLeftThumbstickAxes(leftStick) : { x: 0, y: 0 };
    const followStickActive =
      this.avatarView.isThirdPersonFollow() &&
      (applyDeadzone(moveAxes.x) !== 0 || applyDeadzone(moveAxes.y) !== 0);
    if (followStickActive) {
      // Release entry hold so standoff leash can keep the avatar ~2 m ahead.
      this.avatarView.releaseFollowAvatarWorldHold();
    }

    const handMove =
      hands.left === 'point' && hands.leftJoints
        ? this._pointAxes(hands.leftJoints)
        : null;
    const sprintMultiplier = this._handsLead ? this._handSprint(hands.right) : undefined;
    const handTurn = this._handsLead ? this._handTurn(hands.right) : undefined;
    this.locomotion.update(deltaSeconds, pointers, {
      skipRightTurn: this.teleport.isAiming() || this.menu.open,
      preferAvatarMove,
      handMove,
      sprintMultiplier,
      handTurn,
      turnViewportOnly: this.avatarView.turnsViewportOnRightStick(),
      faceAvatarOnWalk: this.avatarView.facesAvatarOnWalk(),
      firstPersonEmbody,
      thirdPersonFollowLead: this.avatarView.usesThirdPersonFollowLead(),
      syncAvatarToViewpoint: this.avatarView.shouldSyncAvatarToViewpoint(),
      lockAvatarFacingOnTurn: this.avatarView.locksAvatarFacingOnTurn(),
      groundFollow: true,
      frame,
      referenceSpace,
    });

    this.avatarView.applyPendingFollowFromAvatarSnap(frame, referenceSpace);

    if (this.avatarView.isThirdPersonFollow()) {
      this.avatarView.refreshThirdPersonFollowOffset(frame, referenceSpace);
    }

    this._updateLocoAnims(deltaSeconds, pointers);
  }

  /**
   * Idle / walk / run / wave on the visible walker.
   * First person hides the body, so clips stay on idle underneath.
   * @param {number} deltaSeconds
   * @param {import('./sceneManagerXrInput.js').XrPointerState[]} pointers
   */
  _updateLocoAnims(deltaSeconds, pointers) {
    this._ensureLocoAnimsBound();
    const handsOnly = pointers.some((p) => p.preferHand);
    const bodyVisible =
      this.avatarView.hasAvatar() && !this.avatarView.isFirstPerson();
    const travel =
      bodyVisible && !this.freeFlight.active ? this._travelSpeed(deltaSeconds) : 0;
    this.locoAnims.updateFromPointers(pointers, {
      enabled: bodyVisible,
      moving: handsOnly ? travel > 0.2 : undefined,
      sprint: handsOnly ? travel > 1.2 : undefined,
    });
    this.locoAnims.tickMixer(deltaSeconds);
  }

  /** Pico Idle / Walk / Run / Wave on the Space-Time walker. */
  _ensureLocoAnimsBound() {
    const vrm = this._getVrm?.() || null;
    if (!vrm) return;
    if (this._locoBoundVrm === vrm && this.locoAnims.animationManager) return;
    if (this.locoAnims.bindVrm(vrm)) this._locoBoundVrm = vrm;
  }

  /**
   * @param {number} deltaSeconds
   * @returns {number} metres per second of the walker body
   */
  _travelSpeed(deltaSeconds) {
    const root = this.avatarView?.playerRoot;
    if (!root?.getWorldPosition) return 0;
    const now = new THREE.Vector3();
    root.getWorldPosition(now);
    const prev = this._moveSample;
    this._moveSample = now.clone();
    const dt = Math.max(0.001, deltaSeconds || 0.016);
    if (!prev) return 0;
    return now.distanceTo(prev) / dt;
  }

  _publishGodHud() {
    if (!this.freeFlight.active) return;
    this.modeHud.setMode('free_flight', 'God mode');
  }

  _enterGod() {
    if (this.freeFlight.active) return;
    this.freeFlight.active = true;
    if (this.freeFlight.locomotionRig) this.freeFlight.locomotionRig.position.y += 0.35;
    this._publishGodHud();
    console.info('[spacetime-xr] god mode on');
  }

  _exitGod() {
    if (!this.freeFlight.active) return;
    this.freeFlight.dropIntoScene();
    if (this.avatarView.hasAvatar()) {
      const mode = this.avatarView.setControlMode(SPACETIME_XR_CONTROL_THIRD_FOLLOW);
      this.avatarView.applyEntryStandoff();
      this._emitControlMode(mode);
    }
    console.info('[spacetime-xr] god mode off → third follow');
  }

  _toggleGod() {
    if (this.freeFlight.active) this._exitGod();
    else this._enterGod();
  }

  /**
   * @param {XRFrame|null} frame
   * @param {XRReferenceSpace|null} referenceSpace
   * @param {import('./sceneManagerXrInput.js').XrPointerState[]} pointers
   */
  _readHands(frame, referenceSpace, pointers) {
    this._handsLead = pointers.some((p) => p.preferHand);
    const sources = [];
    for (const pointer of pointers) {
      if (pointer?.inputSource) sources.push(pointer.inputSource);
    }
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    this._controllerProfile = resolveSpacetimeControllerProfile(sources, ua);
    const hands = { left: 'none', right: 'none', leftJoints: null, rightJoints: null };
    if (!this._handsLead) return hands;
    for (const pointer of pointers) {
      if (!pointer?.preferHand || (pointer.handedness !== 'left' && pointer.handedness !== 'right')) {
        continue;
      }
      const joints = readHandJoints(frame, referenceSpace, pointer.inputSource);
      if (!joints) continue;
      hands[pointer.handedness] = classifyHandPose(joints);
      hands[`${pointer.handedness}Joints`] = joints;
    }
    return hands;
  }

  /**
   * @param {{ left: string, right: string }} hands
   * @param {import('./sceneManagerXrInput.js').XrPointerState[]} pointers
   */
  _applyHandPoses(hands, pointers) {
    if (!this._handsLead) {
      this._poseLeft = 'none';
      this._poseRight = 'none';
      return;
    }
    const leftEdge = hands.left !== this._poseLeft ? hands.left : 'none';
    const rightEdge = hands.right !== this._poseRight ? hands.right : 'none';
    this._poseLeft = hands.left;
    this._poseRight = hands.right;

    if (leftEdge === 'fist') this._enterGod();
    if (leftEdge === 'palm') this._exitGod();
    if (leftEdge === 'spread') this.menu.toggle();
    if (leftEdge === 'thumb-up' && !this.freeFlight.active && this.avatarView.hasAvatar()) {
      this._emitControlMode(this.avatarView.cycleControl(1));
    }
    if (leftEdge === 'thumb-down' && !this.freeFlight.active && this.avatarView.hasAvatar()) {
      this._emitControlMode(this.avatarView.cycleControl(-1));
    }
    if (rightEdge === 'pinch' && this.menu.open) {
      const right = pointers.find((p) => p.handedness === 'right') || null;
      this.menu.selectPointer(right);
    }
  }

  /**
   * @param {{ left: string, right: string }} hands
   * @param {import('./sceneManagerXrInput.js').XrPointerState|null} right
   */
  _handTeleport(hands, right) {
    if (!this._handsLead) return null;
    if (this.menu.open) return { active: false, cancel: true };
    if (hands.right === 'point') return { active: true };
    if (hands.right === 'fist' && this.teleport.isAiming()) return { active: false, commit: true };
    return { active: false, cancel: true };
  }

  /** @param {Record<string, { x: number, y: number, z: number }>} joints */
  _pointAxes(joints) {
    const cam = this.avatarView?.camera;
    const forward = new THREE.Vector3();
    cam?.getWorldDirection?.(forward);
    forward.y = 0;
    if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1);
    else forward.normalize();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
    return pointStickAxes(joints, forward, right);
  }

  /** @param {string} rightPose */
  _handSprint(rightPose) {
    if (rightPose === 'spread') return 4;
    if (rightPose === 'palm') return 2;
    return 1;
  }

  /** @param {string} rightPose */
  _handTurn(rightPose) {
    if (rightPose === 'thumb-up' && this._poseRight === 'thumb-up') return 0.9;
    if (rightPose === 'thumb-down' && this._poseRight === 'thumb-down') return -0.9;
    return 0;
  }

  /**
   * @param {import('./sceneManagerXrInput.js').XrPointerState[]} pointers
   */
  _updateButtons(pointers) {
    const left = pointers.find((p) => p.handedness === 'left');
    if (!left?.connected || !left.inputSource?.gamepad) return;

    const buttons = left.inputSource.gamepad.buttons || [];
    const xPressed = !!(
      buttons[TOGGLE_VIEW_BUTTON_X]?.pressed || buttons[TOGGLE_VIEW_BUTTON_X]?.value > 0.5
    );
    const stickPressed = !!(
      buttons[TOGGLE_LOCO_BUTTON]?.pressed || buttons[TOGGLE_LOCO_BUTTON]?.value > 0.5
    );
    const yPressed = !!(
      buttons[DROP_OR_MENU_BUTTON_Y]?.pressed || buttons[DROP_OR_MENU_BUTTON_Y]?.value > 0.5
    );
    const gripPressed = readSqueezePressed(left.inputSource);
    const right = pointers.find((p) => p.handedness === 'right');
    const rightGrip = readSqueezePressed(right?.inputSource);
    const picoMenu = !!(
      buttons[PICO_MENU_BUTTON]?.pressed || buttons[PICO_MENU_BUTTON]?.value > 0.5
    );
    const pico = this._controllerProfile === 'pico';

    if (this._primeButtons) {
      this._prevLeftX = xPressed;
      this._prevLeftStick = stickPressed;
      this._prevLeftGrip = gripPressed;
      this._prevLeftY = yPressed;
      this._prevRightGrip = rightGrip;
      this._prevPicoMenu = picoMenu;
      this._primeButtons = false;
      return;
    }

    const { start: xStart } = readButtonEdge(xPressed, this._prevLeftX);
    const { start: gripStart } = readButtonEdge(gripPressed, this._prevLeftGrip);
    const { start: rightGripStart } = readButtonEdge(rightGrip, this._prevRightGrip);
    const { start: menuStart } = readButtonEdge(picoMenu, this._prevPicoMenu);

    // Galaxy + Pico: left stick click opens the menu (unbinds Galaxy loco/follow snap).
    if (stickPressed && !this._prevLeftStick) this.menu.toggle();

    if (rightGripStart) this._toggleGod();
    if (pico && menuStart) this.menu.toggle();

    if (!this.freeFlight.active) {
      if (xStart && this.avatarView.hasAvatar()) {
        const mode = this.avatarView.cycleControl(1);
        this._emitControlMode(mode);
      }

      // Galaxy left grip + Pico left grip: reverse cycle. Pico Y unbound.
      if (gripStart && this.avatarView.hasAvatar()) {
        const mode = this.avatarView.cycleControl(-1);
        this._emitControlMode(mode);
      }
    }

    this._prevLeftX = xPressed;
    this._prevLeftStick = stickPressed;
    this._prevLeftGrip = gripPressed;
    this._prevLeftY = yPressed;
    this._prevRightGrip = rightGrip;
    this._prevPicoMenu = picoMenu;
  }
}
