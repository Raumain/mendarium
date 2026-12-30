import { expect, test } from "bun:test";
import { getTheme } from "@enquete/content";
import { generateInvestigation } from "@enquete/engine";
import { ACCUSATION_COUNTDOWN_SECONDS, type Viewer } from "@enquete/protocol";
import { publicStateFor } from "../src/privacy/filter";
import { RoomManager } from "../src/rooms/manager";

const THEME_ID = "mendarium-manoir";
const SEED = "mendarium-confidentialite";

const investigation = structuredClone(generateInvestigation(SEED, getTheme(THEME_ID)));
const EXACT_SUSPECT_ID = investigation.culpritId;
const EXACT_MOBILE_ID = investigation.mobileId;
function requireId(value: string | undefined, label: string): string {
  if (value === undefined) {
    throw new Error(label);
  }
  return value;
}

const WRONG_SUSPECT_ID = requireId(
  investigation.suspects.find((suspect) => suspect.id !== investigation.culpritId)?.id,
  "l'enquête de test doit fournir un suspect erroné",
);
const WRONG_MOBILE_ID = requireId(
  investigation.mobiles.find((mobile) => mobile.id !== investigation.mobileId)?.id,
  "l'enquête de test doit fournir un mobile erroné",
);

const HOST: Viewer = { role: "host" };
const PLAYER_1: Viewer = { role: "player", playerId: "player-1" };

interface ArmedTimer {
  readonly handle: number;
  readonly callback: () => void;
  readonly delayMs: number;
  cleared: boolean;
}

function createClock() {
  let currentNow = 1_000_000;
  let nextHandle = 1;
  const timers: ArmedTimer[] = [];
  const manager = new RoomManager({
    now: () => currentNow,
    setTimer: (callback, delayMs) => {
      const handle = nextHandle;
      nextHandle += 1;
      timers.push({ handle, callback, delayMs, cleared: false });
      return handle;
    },
    clearTimer: (handle) => {
      if (typeof handle !== "number") {
        return;
      }
      const timer = timers.find((candidate) => candidate.handle === handle);
      if (timer !== undefined) {
        timer.cleared = true;
      }
    },
  });
  return {
    manager,
    timers,
    now: () => currentNow,
    advance(ms: number) {
      currentNow += ms;
    },
    expire() {
      for (const timer of [...timers]) {
        if (!timer.cleared) {
          timer.callback();
        }
      }
    },
  };
}

function startRoom(manager: RoomManager, playerCount: number) {
  const created = manager.createRoom({ themeId: THEME_ID, seed: SEED });
  if (!created.ok) {
    throw new Error("la partie de test doit être créée");
  }
  const roomCode = created.room.roomCode;
  const players = [];
  for (let index = 0; index < playerCount; index += 1) {
    const joined = manager.joinRoom({ roomCode });
    if (!joined.ok) {
      throw new Error("les joueurs de test doivent rejoindre la partie");
    }
    players.push(joined.player);
  }
  const started = manager.startGame({ roomCode, hostToken: created.room.hostToken });
  if (!started.ok) {
    throw new Error("la partie de test doit démarrer");
  }
  return { roomCode, hostToken: created.room.hostToken, players, room: started.room };
}

function lockWrong(manager: RoomManager, roomCode: string, playerId: string) {
  const result = manager.lockAccusation({
    roomCode,
    playerId,
    suspectId: WRONG_SUSPECT_ID,
    mobileId: WRONG_MOBILE_ID,
  });
  if (!result.ok) {
    throw new Error(`le verrou de ${playerId} doit être accepté`);
  }
  return result.room;
}

test("aucun décompte tant qu'un joueur connecté n'a pas verrouillé ou que personne n'est connecté", () => {
  const clock = createClock();
  const { roomCode } = startRoom(clock.manager, 2);

  lockWrong(clock.manager, roomCode, "player-1");
  expect(clock.manager.getRoom(roomCode)?.accusationCountdown).toBeNull();
  expect(clock.timers).toHaveLength(0);

  const emptyClock = createClock();
  const { roomCode: emptyRoomCode } = startRoom(emptyClock.manager, 2);
  emptyClock.manager.disconnectPlayer({ roomCode: emptyRoomCode, playerId: "player-1" });
  emptyClock.manager.disconnectPlayer({ roomCode: emptyRoomCode, playerId: "player-2" });
  lockWrong(emptyClock.manager, emptyRoomCode, "player-1");
  expect(emptyClock.manager.getRoom(emptyRoomCode)?.accusationCountdown).toBeNull();
  expect(emptyClock.timers).toHaveLength(0);
});

test("arme le décompte au dernier verrou connecté avec l'échéance et le délai de 60 s", () => {
  const clock = createClock();
  const { roomCode } = startRoom(clock.manager, 2);

  lockWrong(clock.manager, roomCode, "player-1");
  const lockedAt = clock.now();
  lockWrong(clock.manager, roomCode, "player-2");

  const room = clock.manager.getRoom(roomCode);
  expect(room?.accusationCountdown).toEqual({
    endsAt: lockedAt + ACCUSATION_COUNTDOWN_SECONDS * 1000,
    durationSeconds: ACCUSATION_COUNTDOWN_SECONDS,
  });
  expect(ACCUSATION_COUNTDOWN_SECONDS).toBe(60);
  expect(clock.timers).toHaveLength(1);
  expect(clock.timers[0]?.delayMs).toBe(60_000);
  expect(clock.timers[0]?.cleared).toBe(false);
});

test("un joueur déconnecté non verrouillé n'empêche pas l'armement du décompte", () => {
  const clock = createClock();
  const { roomCode } = startRoom(clock.manager, 3);
  clock.manager.disconnectPlayer({ roomCode, playerId: "player-3" });

  lockWrong(clock.manager, roomCode, "player-1");
  lockWrong(clock.manager, roomCode, "player-2");

  expect(clock.manager.getRoom(roomCode)?.accusationCountdown).toEqual({
    endsAt: clock.now() + 60_000,
    durationSeconds: 60,
  });
  expect(clock.timers).toHaveLength(1);
});

test("un joueur reconnecté pendant le décompte voit son verrou compté sans réarmer le timer", () => {
  const clock = createClock();
  const { roomCode, players } = startRoom(clock.manager, 3);
  const third = players[2];
  if (third === undefined) {
    throw new Error("le troisième joueur de test est attendu");
  }
  clock.manager.disconnectPlayer({ roomCode, playerId: third.playerId });
  lockWrong(clock.manager, roomCode, "player-1");
  lockWrong(clock.manager, roomCode, "player-2");
  const armed = clock.manager.getRoom(roomCode);
  if (armed?.accusationCountdown === null || armed?.accusationCountdown === undefined) {
    throw new Error("le décompte doit être armé");
  }
  const endsAt = armed.accusationCountdown.endsAt;
  expect(clock.timers).toHaveLength(1);

  clock.advance(10_000);
  const resumed = clock.manager.resumePlayer({ roomCode, playerToken: third.playerToken });
  expect(resumed.ok).toBe(true);
  lockWrong(clock.manager, roomCode, third.playerId);

  const room = clock.manager.getRoom(roomCode);
  expect(room?.accusationCountdown).toEqual({ endsAt, durationSeconds: 60 });
  expect(room?.locks[third.playerId]).toEqual({
    suspectId: WRONG_SUSPECT_ID,
    mobileId: WRONG_MOBILE_ID,
  });
  expect(clock.timers).toHaveLength(1);
  expect(clock.timers[0]?.delayMs).toBe(60_000);
  expect(clock.timers[0]?.cleared).toBe(false);
});

test("verrouiller le couple exact pendant le décompte révèle immédiatement et annule le timer", () => {
  const clock = createClock();
  const { roomCode, players } = startRoom(clock.manager, 3);
  const third = players[2];
  if (third === undefined) {
    throw new Error("le troisième joueur de test est attendu");
  }
  clock.manager.disconnectPlayer({ roomCode, playerId: third.playerId });
  lockWrong(clock.manager, roomCode, "player-1");
  lockWrong(clock.manager, roomCode, "player-2");
  expect(clock.timers).toHaveLength(1);

  const listenerCalls: string[] = [];
  clock.manager.setRoomUpdateListener((code) => {
    listenerCalls.push(code);
  });
  clock.advance(5_000);
  clock.manager.resumePlayer({ roomCode, playerToken: third.playerToken });
  const exact = clock.manager.lockAccusation({
    roomCode,
    playerId: third.playerId,
    suspectId: EXACT_SUSPECT_ID,
    mobileId: EXACT_MOBILE_ID,
  });
  expect(exact.ok).toBe(true);

  const room = clock.manager.getRoom(roomCode);
  expect(room?.phase).toBe("reveal");
  expect(room?.accusationCountdown).toBeNull();
  expect(room?.accusations).toEqual([
    {
      playerId: "player-1",
      status: "locked",
      suspectId: WRONG_SUSPECT_ID,
      mobileId: WRONG_MOBILE_ID,
    },
    {
      playerId: "player-2",
      status: "locked",
      suspectId: WRONG_SUSPECT_ID,
      mobileId: WRONG_MOBILE_ID,
    },
    {
      playerId: third.playerId,
      status: "locked",
      suspectId: EXACT_SUSPECT_ID,
      mobileId: EXACT_MOBILE_ID,
    },
  ]);
  expect(clock.timers[0]?.cleared).toBe(true);

  const snapshot = structuredClone(room);
  clock.expire();
  expect(clock.manager.getRoom(roomCode)).toEqual(snapshot);
  expect(listenerCalls).toHaveLength(0);
});

test("l'expiration passe en reveal avec les abstentions manquantes et notifie le listener", () => {
  const clock = createClock();
  const { roomCode } = startRoom(clock.manager, 3);
  clock.manager.disconnectPlayer({ roomCode, playerId: "player-3" });
  lockWrong(clock.manager, roomCode, "player-1");
  lockWrong(clock.manager, roomCode, "player-2");
  const listenerCalls: string[] = [];
  clock.manager.setRoomUpdateListener((code) => {
    listenerCalls.push(code);
  });

  clock.advance(60_000);
  clock.expire();

  const room = clock.manager.getRoom(roomCode);
  expect(room?.phase).toBe("reveal");
  expect(room?.accusationCountdown).toBeNull();
  expect(room?.accusations).toEqual([
    {
      playerId: "player-1",
      status: "locked",
      suspectId: WRONG_SUSPECT_ID,
      mobileId: WRONG_MOBILE_ID,
    },
    {
      playerId: "player-2",
      status: "locked",
      suspectId: WRONG_SUSPECT_ID,
      mobileId: WRONG_MOBILE_ID,
    },
    { playerId: "player-3", status: "abstention" },
  ]);
  expect(listenerCalls).toEqual([roomCode]);

  const snapshot = structuredClone(room);
  clock.expire();
  expect(clock.manager.getRoom(roomCode)).toEqual(snapshot);
  expect(listenerCalls).toEqual([roomCode]);
});

test("la 20e manche annule le décompte sans le toucher sur les manches précédentes", () => {
  const clock = createClock();
  const { roomCode } = startRoom(clock.manager, 2);
  lockWrong(clock.manager, roomCode, "player-1");
  lockWrong(clock.manager, roomCode, "player-2");
  const armed = clock.manager.getRoom(roomCode);
  if (armed?.accusationCountdown === null || armed?.accusationCountdown === undefined) {
    throw new Error("le décompte doit être armé");
  }
  const endsAt = armed.accusationCountdown.endsAt;
  expect(clock.timers).toHaveLength(1);

  const totalTurns = investigation.budget.totalTurns;
  for (let index = 1; index <= totalTurns; index += 1) {
    const result = clock.manager.submitTurn({
      roomCode,
      actionId: `pass-${index}`,
      turn: { kind: "pass", actorId: "player-1" },
    });
    if (!result.ok) {
      throw new Error(`la manche ${index} doit accepter un passage`);
    }
    const room = clock.manager.getRoom(roomCode);
    if (index < totalTurns) {
      expect(room?.phase).toBe("investigation");
      expect(room?.accusationCountdown).toEqual({ endsAt, durationSeconds: 60 });
    } else {
      expect(room?.phase).toBe("reveal");
      expect(room?.accusationCountdown).toBeNull();
    }
  }
  expect(clock.timers[0]?.cleared).toBe(true);
});

test("la déconnexion du dernier joueur non verrouillé arme le décompte et l'expiration révèle les abstentions", () => {
  const clock = createClock();
  const { roomCode } = startRoom(clock.manager, 2);
  lockWrong(clock.manager, roomCode, "player-1");
  expect(clock.manager.getRoom(roomCode)?.accusationCountdown).toBeNull();
  expect(clock.timers).toHaveLength(0);

  const disconnectedAt = clock.now();
  const disconnected = clock.manager.disconnectPlayer({ roomCode, playerId: "player-2" });
  expect(disconnected?.connectedPlayers).toBe(1);
  expect(disconnected?.accusationCountdown).toEqual({
    endsAt: disconnectedAt + 60_000,
    durationSeconds: 60,
  });
  expect(clock.timers).toHaveLength(1);
  expect(clock.timers[0]?.delayMs).toBe(60_000);
  expect(clock.timers[0]?.cleared).toBe(false);

  const room = clock.manager.getRoom(roomCode);
  if (room === undefined) {
    throw new Error("la partie mise à jour doit exister");
  }
  for (const viewer of [HOST, PLAYER_1]) {
    expect(publicStateFor(room, viewer).accusationCountdown).toEqual(room.accusationCountdown);
  }

  const listenerCalls: string[] = [];
  clock.manager.setRoomUpdateListener((code) => {
    listenerCalls.push(code);
  });
  clock.advance(60_000);
  clock.expire();

  const revealed = clock.manager.getRoom(roomCode);
  expect(revealed?.phase).toBe("reveal");
  expect(revealed?.accusationCountdown).toBeNull();
  expect(revealed?.accusations).toEqual([
    {
      playerId: "player-1",
      status: "locked",
      suspectId: WRONG_SUSPECT_ID,
      mobileId: WRONG_MOBILE_ID,
    },
    { playerId: "player-2", status: "abstention" },
  ]);
  expect(listenerCalls).toEqual([roomCode]);
});

test("resumePlayer arme le décompte quand un joueur déjà verrouillé revient seul connecté", () => {
  const clock = createClock();
  const { roomCode, players } = startRoom(clock.manager, 3);
  const first = players[0];
  if (first === undefined) {
    throw new Error("le premier joueur de test est attendu");
  }
  lockWrong(clock.manager, roomCode, "player-1");
  lockWrong(clock.manager, roomCode, "player-2");
  expect(clock.manager.getRoom(roomCode)?.accusationCountdown).toBeNull();

  clock.manager.disconnectPlayer({ roomCode, playerId: "player-1" });
  clock.manager.disconnectPlayer({ roomCode, playerId: "player-2" });
  clock.manager.disconnectPlayer({ roomCode, playerId: "player-3" });
  expect(clock.manager.getRoom(roomCode)?.connectedPlayers).toBe(0);
  expect(clock.manager.getRoom(roomCode)?.accusationCountdown).toBeNull();
  expect(clock.timers).toHaveLength(0);

  const resumedAt = clock.now();
  const resumed = clock.manager.resumePlayer({ roomCode, playerToken: first.playerToken });
  expect(resumed.ok).toBe(true);
  if (!resumed.ok) {
    throw new Error("la reconnexion du joueur doit réussir");
  }
  expect(resumed.room.connectedPlayers).toBe(1);
  expect(resumed.room.accusationCountdown).toEqual({
    endsAt: resumedAt + 60_000,
    durationSeconds: 60,
  });
  expect(clock.timers).toHaveLength(1);
  expect(clock.timers[0]?.delayMs).toBe(60_000);
  expect(clock.timers[0]?.cleared).toBe(false);
});

test("une déconnexion ou reconnexion pendant un décompte actif ne change ni l'échéance ni le timer", () => {
  const clock = createClock();
  const { roomCode, players } = startRoom(clock.manager, 2);
  const first = players[0];
  if (first === undefined) {
    throw new Error("le premier joueur de test est attendu");
  }
  lockWrong(clock.manager, roomCode, "player-1");
  lockWrong(clock.manager, roomCode, "player-2");
  const armed = clock.manager.getRoom(roomCode);
  if (armed?.accusationCountdown === null || armed?.accusationCountdown === undefined) {
    throw new Error("le décompte doit être armé");
  }
  const endsAt = armed.accusationCountdown.endsAt;
  expect(clock.timers).toHaveLength(1);

  clock.advance(10_000);
  clock.manager.disconnectPlayer({ roomCode, playerId: "player-1" });
  const afterDisconnect = clock.manager.getRoom(roomCode);
  expect(afterDisconnect?.connectedPlayers).toBe(1);
  expect(afterDisconnect?.accusationCountdown).toEqual({ endsAt, durationSeconds: 60 });
  expect(clock.timers).toHaveLength(1);
  expect(clock.timers[0]?.cleared).toBe(false);

  clock.advance(5_000);
  const resumed = clock.manager.resumePlayer({ roomCode, playerToken: first.playerToken });
  expect(resumed.ok).toBe(true);
  const afterResume = clock.manager.getRoom(roomCode);
  expect(afterResume?.connectedPlayers).toBe(2);
  expect(afterResume?.accusationCountdown).toEqual({ endsAt, durationSeconds: 60 });
  expect(clock.timers).toHaveLength(1);
  expect(clock.timers[0]?.cleared).toBe(false);
});

test("publicStateFor expose le décompte sans fuiter les verrous ni les accusations", () => {
  const clock = createClock();
  const { roomCode } = startRoom(clock.manager, 2);
  lockWrong(clock.manager, roomCode, "player-1");
  lockWrong(clock.manager, roomCode, "player-2");
  const room = clock.manager.getRoom(roomCode);
  if (room === undefined) {
    throw new Error("la partie mise à jour doit exister");
  }
  expect(room.accusationCountdown).not.toBeNull();

  for (const viewer of [HOST, PLAYER_1]) {
    const state = publicStateFor(room, viewer);
    expect(state.accusationCountdown).toEqual(room.accusationCountdown);
    expect(Object.keys(state)).not.toContain("locks");
    expect(Object.keys(state)).not.toContain("accusations");
    const serialized = JSON.stringify(state);
    expect(serialized).not.toContain("locks");
    expect(serialized).not.toContain("accusations");
  }
});
