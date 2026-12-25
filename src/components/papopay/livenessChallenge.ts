export type FaceChallengeKind = 'blink_twice' | 'smile' | 'turn_head';
export type PalmChallengeKind = 'pinch_open' | 'open_hold';

export interface ActiveLivenessChallenge {
  mode: 'face' | 'palm';
  kind: FaceChallengeKind | PalmChallengeKind;
  promptSw: string;
  subHintSw: string;
  targetCount: number;
  progress: number;
  completed: boolean;
  lastPeakAt?: number;
  prevBlinkState?: boolean;
  prevPinchState?: boolean;
  seenLeft?: boolean;
  seenRight?: boolean;
}

const FACE_CHALLENGES: Array<Pick<ActiveLivenessChallenge, 'kind' | 'promptSw' | 'subHintSw' | 'targetCount'>> = [
  {
    kind: 'blink_twice',
    promptSw: 'Pepesa macho mara mbili (2x)',
    subHintSw: 'Funga na kufungua macho mara mbili kuthibitisha uhai',
    targetCount: 2,
  },
  {
    kind: 'smile',
    promptSw: 'Tabasamu mbele ya kamera',
    subHintSw: 'Onyesha tabasamu halisi kidogo kuthibitisha uso hai',
    targetCount: 1,
  },
  {
    kind: 'turn_head',
    promptSw: 'Geuza kichwa kidogo kulia au kushoto',
    subHintSw: 'Sogeza kichwa pembeni kisha rudi katikati',
    targetCount: 1,
  },
];

const PALM_CHALLENGES: Array<Pick<ActiveLivenessChallenge, 'kind' | 'promptSw' | 'subHintSw' | 'targetCount'>> = [
  {
    kind: 'pinch_open',
    promptSw: 'Kunja vidole kidogo kisha fumbua kiganja',
    subHintSw: 'Sogeza vidole mara 1 kuzuia picha ya simu',
    targetCount: 1,
  },
  {
    kind: 'open_hold',
    promptSw: 'Fumbua kiganja chako wazi mbele ya kamera',
    subHintSw: 'Elekeza ndani ya kiganja (sio mgongo) kwa uhakiki',
    targetCount: 2,
  },
];

export function createRandomLivenessChallenge(mode: 'face' | 'palm'): ActiveLivenessChallenge {
  const pool = mode === 'face' ? FACE_CHALLENGES : PALM_CHALLENGES;
  const pick = pool[Math.floor(Math.random() * pool.length)];
  return {
    mode,
    kind: pick.kind,
    promptSw: pick.promptSw,
    subHintSw: pick.subHintSw,
    targetCount: pick.targetCount,
    progress: 0,
    completed: false,
  };
}

export function evaluateFaceChallengeFrame(
  challenge: ActiveLivenessChallenge,
  frame: {
    detected: boolean;
    isBlinking?: boolean;
    ear?: number;
    isSmiling?: boolean;
    smileScore?: number;
    yawDeg?: number;
  }
): ActiveLivenessChallenge {
  if (!frame.detected || challenge.completed) return challenge;

  if (challenge.kind === 'blink_twice') {
    const blinkingNow = Boolean(frame.isBlinking || (typeof frame.ear === 'number' && frame.ear < 0.235));
    const wasBlinking = Boolean(challenge.prevBlinkState);
    let nextProgress = challenge.progress;
    // Count complete blink release (closed -> open) with small debounce
    const now = Date.now();
    if (wasBlinking && !blinkingNow && now - (challenge.lastPeakAt || 0) > 220) {
      nextProgress = Math.min(challenge.targetCount, challenge.progress + 1);
      return {
        ...challenge,
        progress: nextProgress,
        completed: nextProgress >= challenge.targetCount,
        prevBlinkState: false,
        lastPeakAt: now,
      };
    }
    return {
      ...challenge,
      prevBlinkState: blinkingNow,
    };
  }

  if (challenge.kind === 'smile') {
    const smiling = Boolean(frame.isSmiling || (typeof frame.smileScore === 'number' && frame.smileScore >= 0.42));
    if (smiling) {
      return {
        ...challenge,
        progress: challenge.targetCount,
        completed: true,
      };
    }
    return challenge;
  }

  if (challenge.kind === 'turn_head') {
    const yaw = Number(frame.yawDeg || 0);
    const seenLeft = Boolean(challenge.seenLeft || yaw <= -16);
    const seenRight = Boolean(challenge.seenRight || yaw >= 16);
    const turnedEnough = seenLeft || seenRight;
    const returnedCenter = turnedEnough && Math.abs(yaw) <= 8;
    if (returnedCenter) {
      return {
        ...challenge,
        seenLeft,
        seenRight,
        progress: challenge.targetCount,
        completed: true,
      };
    }
    if (seenLeft !== Boolean(challenge.seenLeft) || seenRight !== Boolean(challenge.seenRight)) {
      return {
        ...challenge,
        seenLeft,
        seenRight,
        subHintSw: 'Vizuri! Sasa rudisha uso katikati ya kamera',
      };
    }
    return challenge;
  }

  return challenge;
}

export function evaluatePalmChallengeFrame(
  challenge: ActiveLivenessChallenge,
  frame: {
    detected: boolean;
    isPalmFacing?: boolean;
    isPalmOpen?: boolean;
    opennessScore?: number;
    isPinching?: boolean;
    pinchCount?: number;
    livenessObserved?: boolean;
  }
): ActiveLivenessChallenge {
  if (!frame.detected || !frame.isPalmFacing || challenge.completed) return challenge;

  if (challenge.kind === 'pinch_open') {
    const pinchingNow = Boolean(frame.isPinching);
    const wasPinching = Boolean(challenge.prevPinchState);
    if ((wasPinching && !pinchingNow && Boolean(frame.isPalmOpen)) || Number(frame.pinchCount || 0) >= 1 || frame.livenessObserved) {
      return {
        ...challenge,
        progress: challenge.targetCount,
        completed: true,
        prevPinchState: pinchingNow,
      };
    }
    return {
      ...challenge,
      prevPinchState: pinchingNow,
    };
  }

  if (challenge.kind === 'open_hold') {
    const openEnough = Boolean(frame.isPalmOpen && Number(frame.opennessScore || 0) >= 58);
    if (openEnough) {
      const nextProgress = Math.min(challenge.targetCount, challenge.progress + 1);
      return {
        ...challenge,
        progress: nextProgress,
        completed: nextProgress >= challenge.targetCount,
      };
    }
  }

  return challenge;
}
