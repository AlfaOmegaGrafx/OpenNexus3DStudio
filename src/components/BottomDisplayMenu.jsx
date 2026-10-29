import React, { useEffect, useState, useContext, useRef, useLayoutEffect } from 'react';
import styles from './BottomDisplayMenu.module.css';
import { SceneContext } from '../context/SceneContext';
import {
  syncAnimationBarDock,
  subscribeViewportLayoutSync,
} from '../library/viewportLayoutSync';
import randomizeIcon from '../images/randomize-green.png';
import wireframeIcon from '../images/wireframe.png';
import solidIcon from '../images/solid.png';
import mouseFollowIcon from '../images/eye.png';
import mouseNoFollowIcon from '../images/no-eye.png';
import playIcon from '../images/play.png';
import reverseIcon from '../images/reverse.png';
import pauseIcon from '../images/pause.png';
import fastForwardIcon from '../images/fast-forward.png';
import fastBackwardIcon from '../images/fast-backward.png';
import KimodoMotionPromptBar from './KimodoMotionPromptBar';
import { ensureStudioAnimationEntries, loadStudioAnimationAtIndex } from '../library/studioAnimations';
import { detectPicoWebRuntime, isPicoWebAppRuntime } from '../library/picoWebAppRuntime.js';

export default function BottomDisplayMenu({ loadedAnimationName, randomize }) {
  const {
    toggleDebugMode,
    debugMode,
    lookAtManager,
    animationManager,
    webcamAvatarActive,
    webcamError,
    startWebcamControl,
    stopWebcamControl,
    isInitialized,
  } = useContext(SceneContext);
  const containerRef = useRef(null);
  const [hasMouseLook, setHasMouseLook] = useState(lookAtManager?.userActivated || false);
  const [animationName, setAnimationName] = useState(
    animationManager?.getCurrentAnimationName() || '',
  );
  const [webcamStarting, setWebcamStarting] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [isPaused, setIsPaused] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [viewportDocked, setViewportDocked] = useState(false);

  // Parent hint only when explicitly provided — never coerce undefined → T-Pose
  // (main App mounts <BottomDisplayMenu /> with no prop; that used to pin the label).
  useEffect(() => {
    if (typeof loadedAnimationName === 'string' && loadedAnimationName !== '') {
      setAnimationName(loadedAnimationName);
    }
  }, [loadedAnimationName]);

  useEffect(() => {
    if (!animationManager) return undefined;
    const syncName = (name) => {
      const next = name || animationManager.getCurrentAnimationName?.() || '';
      if (next) setAnimationName(next);
    };
    syncName();
    const unsubscribe = animationManager.subscribeAnimationName?.(syncName);
    return () => {
      unsubscribe?.();
    };
  }, [animationManager, isInitialized]);

  useEffect(() => {
    if (!animationManager) return;
    setPlaybackSpeed(animationManager.getSpeed?.() ?? 1);
    setIsPaused(animationManager.isPaused());
  }, [animationManager, isInitialized, loadedAnimationName]);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const syncDock = () => {
      setViewportDocked(Boolean(container.closest('.main-viewport')));
      syncAnimationBarDock(container);
    };

    const unsubscribe = subscribeViewportLayoutSync(syncDock);
    const observer = new ResizeObserver(syncDock);
    observer.observe(container);
    const viewport = container.closest('.main-viewport');
    if (viewport) observer.observe(viewport);
    const overlay = container.closest('.bottom-menu-overlay');
    if (overlay) observer.observe(overlay);
    const appRoot = viewport?.closest('.app');
    const appContent = viewport?.closest('.app-content');
    const sidebar = appRoot?.querySelector('.opennexus-sidebar');
    if (sidebar) observer.observe(sidebar);

    const classObserver = new MutationObserver(syncDock);
    if (appContent) {
      classObserver.observe(appContent, { attributes: true, attributeFilter: ['class'] });
    }
    if (sidebar) {
      classObserver.observe(sidebar, { attributes: true, attributeFilter: ['class'] });
    }

    syncDock();
    return () => {
      unsubscribe();
      observer.disconnect();
      classObserver.disconnect();
    };
  }, [isMinimized]);

  const isStopped = playbackSpeed === 0;

  const syncPlaybackFromManager = () => {
    if (!animationManager) return;
    setPlaybackSpeed(animationManager.getSpeed?.() ?? 0);
    setIsPaused(animationManager.isPaused());
  };

  const clickDebugMode = () => {
    if (toggleDebugMode) toggleDebugMode();
  };

  const toggleDirectionalPlayback = (speed) => {
    if (!animationManager) return;
    const sameDirection = playbackSpeed === speed;
    if (sameDirection && !animationManager.isPaused()) {
      animationManager.pause();
      animationManager.setSpeed(0);
      setIsPaused(true);
      return;
    }
    animationManager.play();
    animationManager.setSpeed(speed);
    setPlaybackSpeed(speed);
    setIsPaused(false);
  };

  const togglePlayStop = () => {
    if (!animationManager) return;
    if (isStopped || animationManager.isPaused()) {
      animationManager.setTime(0);
      animationManager.play();
      animationManager.setSpeed(1);
      setPlaybackSpeed(1);
      setIsPaused(false);
      return;
    }
    animationManager.stop();
    setPlaybackSpeed(0);
    setIsPaused(true);
  };

  const directionalButtonIcon = (speed, directionIcon) => {
    if (playbackSpeed === speed && !isPaused) return pauseIcon;
    return directionIcon;
  };

  const handleMouseLookEnable = () => {
    if (!lookAtManager || !animationManager) return;
    lookAtManager.setActive(!hasMouseLook);
    animationManager.enableMouseLook(!hasMouseLook);
    setHasMouseLook(!hasMouseLook);
  };

  const nextAnimation = async () => {
    if (!animationManager) return;
    try {
      ensureStudioAnimationEntries(animationManager);
      const entries = animationManager._studioAnimationEntries;
      if (entries?.length) {
        const next =
          animationManager.curLoadAnim >= entries.length - 1 ? 0 : animationManager.curLoadAnim + 1;
        await loadStudioAnimationAtIndex(animationManager, next);
      } else {
        await animationManager.loadNextAnimation();
      }
      animationManager.triggerPrimarySync?.();
      if (!/t-?pose/i.test(animationManager.getCurrentAnimationName() || '')) {
        animationManager.play();
        animationManager.setSpeed(1);
      }
      setAnimationName(animationManager.getCurrentAnimationName());
      syncPlaybackFromManager();
    } catch (err) {
      console.error('[BottomDisplayMenu] Failed to load next animation:', err?.message || err);
    }
  };

  const prevAnimation = async () => {
    if (!animationManager) return;
    try {
      ensureStudioAnimationEntries(animationManager);
      const entries = animationManager._studioAnimationEntries;
      if (entries?.length) {
        const prev =
          animationManager.curLoadAnim <= 0 ? entries.length - 1 : animationManager.curLoadAnim - 1;
        await loadStudioAnimationAtIndex(animationManager, prev);
      } else {
        await animationManager.loadPreviousAnimation();
      }
      animationManager.triggerPrimarySync?.();
      if (!/t-?pose/i.test(animationManager.getCurrentAnimationName() || '')) {
        animationManager.play();
        animationManager.setSpeed(1);
      }
      setAnimationName(animationManager.getCurrentAnimationName());
      syncPlaybackFromManager();
    } catch (err) {
      console.error('[BottomDisplayMenu] Failed to load previous animation:', err?.message || err);
    }
  };

  const handleWebcamToggle = async () => {
    if (webcamAvatarActive) {
      stopWebcamControl?.();
      return;
    }
    if (webcamStarting) return;
    setWebcamStarting(true);
    try {
      await startWebcamControl?.();
    } finally {
      setWebcamStarting(false);
    }
  };

  const hasAnimationBar = Boolean(animationManager);
  const hasLookAt = Boolean(lookAtManager);
  const hasWebcamControl = typeof startWebcamControl === 'function';
  const showBar = isInitialized || hasAnimationBar || hasWebcamControl;
  if (!showBar) {
    return null;
  }

  const containerClass = [
    styles.Container,
    viewportDocked ? styles.ContainerViewportDocked : '',
    isMinimized ? styles.ContainerMinimized : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div ref={containerRef} className={containerClass} data-viewport-anchored="true">
      {isMinimized ? (
        <button
          type="button"
          className={styles.minimizedChip}
          data-animation-bar-chip="true"
          onClick={() => setIsMinimized(false)}
          title="Expand animation panel"
          aria-label="Expand animation panel"
        >
          <span className={styles.minimizedChipIcon} aria-hidden="true">
            ▶
          </span>
          <span className={styles.minimizedChipLabel} data-animation-name={animationName || ''}>{animationName || 'Animation'}</span>
        </button>
      ) : (
        <div className={styles.bottomBarStack} data-animation-bar="true">
          {hasAnimationBar && (
            <div className={styles.ContainerPositionTop}>
              <div className={styles.flexButtonsTop}>
                <button
                  type="button"
                  className={styles.optionButtonsSmall}
                  onClick={() => toggleDirectionalPlayback(-2)}
                  title={
                    playbackSpeed === -2 && !isPaused ? 'Pause fast reverse' : 'Play fast reverse'
                  }
                  aria-label={
                    playbackSpeed === -2 && !isPaused ? 'Pause fast reverse' : 'Play fast reverse'
                  }
                >
                  <img src={directionalButtonIcon(-2, fastBackwardIcon)} alt="" />
                </button>
                <button
                  type="button"
                  className={styles.optionButtonsSmall}
                  onClick={() => toggleDirectionalPlayback(-1)}
                  title={playbackSpeed === -1 && !isPaused ? 'Pause reverse' : 'Play reverse'}
                  aria-label={playbackSpeed === -1 && !isPaused ? 'Pause reverse' : 'Play reverse'}
                >
                  <img src={directionalButtonIcon(-1, reverseIcon)} alt="" />
                </button>
                <button
                  type="button"
                  className={`${styles.optionButtonsSmall} ${styles.playStopButton}`}
                  onClick={togglePlayStop}
                  title={isStopped ? 'Play animation' : 'Stop animation'}
                  aria-label={isStopped ? 'Play animation' : 'Stop animation'}
                >
                  {isStopped ? (
                    <img src={playIcon} alt="" />
                  ) : (
                    <span className={styles.stopIcon} aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  className={styles.optionButtonsSmall}
                  onClick={() => toggleDirectionalPlayback(1)}
                  title={playbackSpeed === 1 && !isPaused ? 'Pause forward' : 'Play forward'}
                  aria-label={playbackSpeed === 1 && !isPaused ? 'Pause forward' : 'Play forward'}
                >
                  <img src={directionalButtonIcon(1, playIcon)} alt="" />
                </button>
                <button
                  type="button"
                  className={styles.optionButtonsSmall}
                  onClick={() => toggleDirectionalPlayback(2)}
                  title={
                    playbackSpeed === 2 && !isPaused ? 'Pause fast forward' : 'Play fast forward'
                  }
                  aria-label={
                    playbackSpeed === 2 && !isPaused ? 'Pause fast forward' : 'Play fast forward'
                  }
                >
                  <img src={directionalButtonIcon(2, fastForwardIcon)} alt="" />
                </button>
              </div>
            </div>
          )}
          {hasAnimationBar && (
            <KimodoMotionPromptBar
              embedded
              onMotionPlayed={(name) => {
                setAnimationName(name);
                if (animationManager) {
                  animationManager.play();
                  animationManager.setSpeed(1);
                  syncPlaybackFromManager();
                }
              }}
            />
          )}
          <div className={styles.ContainerPosition}>
            <div className={styles.topLine} />
            {hasAnimationBar && (
              <div className={styles.flexSelect}>
                <button
                  type="button"
                  className={`${styles['arrow-button']} ${styles['left-button']}`}
                  onClick={prevAnimation}
                  title="Previous animation"
                  aria-label="Previous animation"
                />
                <div className={styles.traitInfoTitle} data-animation-name={animationName || ''}>{animationName}</div>
                <button
                  type="button"
                  className={`${styles['arrow-button']} ${styles['right-button']}`}
                  onClick={nextAnimation}
                  title="Next animation"
                  aria-label="Next animation"
                />
              </div>
            )}
            <div className={styles.barFooter}>
              <div className={styles.flexButtons}>
                {hasAnimationBar && randomize && (
                  <div className={styles.optionButtons} onClick={randomize} role="presentation">
                    <img src={randomizeIcon} alt="" />
                  </div>
                )}
                {hasLookAt && (
                  <div className={styles.optionButtons} onClick={handleMouseLookEnable} role="presentation">
                    <img src={hasMouseLook ? mouseNoFollowIcon : mouseFollowIcon} alt="" />
                  </div>
                )}
                {hasWebcamControl && (
                  <div
                    className={`${styles.optionButtons} ${styles.optionButtonsWebcam} ${webcamAvatarActive ? styles.optionButtonsActive : ''}`}
                    onClick={handleWebcamToggle}
                    title={
                      webcamAvatarActive
                        ? 'Stop webcam avatar control'
                        : 'Start webcam avatar control (face tracking)'
                    }
                    role="presentation"
                  >
                    <span className={styles.webcamLabel}>
                      {webcamStarting ? '…' : webcamAvatarActive ? 'Cam on' : 'Cam'}
                    </span>
                  </div>
                )}
                {isPicoWebAppRuntime(detectPicoWebRuntime()) && webcamError ? (
                  <span className={styles.webcamLabel}>{webcamError}</span>
                ) : null}
                {toggleDebugMode && (
                  <div className={styles.optionButtons} onClick={clickDebugMode} role="presentation">
                    <img src={debugMode ? solidIcon : wireframeIcon} alt="" />
                  </div>
                )}
              </div>
              <button
                type="button"
                className={styles.minimizeButton}
                onClick={() => setIsMinimized(true)}
                title="Minimize to bottom-right of viewport"
                aria-label="Minimize animation panel to bottom-right of viewport"
              >
                <span className={styles.minimizeButtonIcon} aria-hidden="true">
                  −
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
