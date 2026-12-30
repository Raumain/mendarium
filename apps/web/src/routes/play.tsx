import type {
  ActionFamily,
  ConvocationResponse,
  PrivateReading,
  PublicState,
} from "@enquete/protocol";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { errorText } from "../new-game";
import {
  addPrivateReading,
  adjacentDestinations,
  buildDropRoleCardMessage,
  buildJoinRoomMessage,
  buildLockAccusationMessage,
  buildMoveMessage,
  buildPassTurnMessage,
  buildPhoneAccusationView,
  buildPhoneConvocationView,
  buildPhoneFriseEntries,
  buildPhoneLocationViews,
  buildPhoneNotebookEntries,
  buildPhoneResourcesView,
  buildPhoneRoleCardViews,
  buildPhoneSuspectViews,
  buildProposeConvocationMessage,
  buildPublishReadingMessage,
  buildRespondConvocationMessage,
  buildResumePlayerMessage,
  buildTakeRoleCardMessage,
  canSubmitJoinCode,
  currentPlayerLocation,
  formatPhoneConvocationStatus,
  formatPhoneLocationRow,
  formatPhoneSuspectRow,
  isReadingPublished,
  type PhoneAccusationView,
  singleLineText,
} from "../play";
import {
  clearPlayerSession,
  loadPlayerSession,
  type PlayerSession,
  savePlayerSession,
} from "../session";
import { browserStorage, PHASE_LABELS } from "../ui";
import { connectWs, type WsConnection } from "../ws/client";
import { reconnectDelayMs } from "../ws/reconnect";

export interface PhoneSectionsProps {
  readonly state: PublicState;
  readonly readings: readonly PrivateReading[];
  readonly playerId: string | undefined;
  readonly onMove: (destinationId: string) => void;
  readonly onPassTurn: () => void;
  readonly onTakeCard: (family: ActionFamily) => void;
  readonly onDropCard: (family: ActionFamily) => void;
  readonly onPublishReading: (readingId: string) => void;
  readonly onProposeConvocation: () => void;
  readonly onRespondConvocation: (response: ConvocationResponse) => void;
  readonly lockedAccusation?: { readonly suspectId: string; readonly mobileId: string } | null;
  readonly onLockAccusation?: (suspectId: string, mobileId: string) => void;
}

function NarrativeText({ children }: { readonly children: string }) {
  return <span className="phone-narrative">{singleLineText(children)}</span>;
}

function AccusationLockForm({
  accusationView,
  onLock,
}: {
  readonly accusationView: PhoneAccusationView;
  readonly onLock: (suspectId: string, mobileId: string) => void;
}) {
  const [suspectId, setSuspectId] = useState("");
  const [mobileId, setMobileId] = useState("");
  const canLock = suspectId !== "" && mobileId !== "";
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (canLock) {
          onLock(suspectId, mobileId);
        }
      }}
    >
      <label htmlFor="accusation-suspect">Suspect</label>
      <select
        id="accusation-suspect"
        value={suspectId}
        onChange={(event) => setSuspectId(event.target.value)}
      >
        <option value="">Choisir un suspect</option>
        {accusationView.suspects.map((suspect) => (
          <option key={suspect.id} value={suspect.id}>
            {suspect.name} — {suspect.role}
          </option>
        ))}
      </select>
      <label htmlFor="accusation-mobile">Mobile</label>
      <select
        id="accusation-mobile"
        value={mobileId}
        onChange={(event) => setMobileId(event.target.value)}
      >
        <option value="">Choisir un mobile</option>
        {accusationView.mobiles.map((mobile) => (
          <option key={mobile.id} value={mobile.id}>
            {mobile.label}
          </option>
        ))}
      </select>
      <button type="submit" disabled={!canLock}>
        Verrouiller mon accusation
      </button>
    </form>
  );
}

export function PhoneSections({
  state,
  readings,
  playerId,
  onMove,
  onPassTurn,
  onTakeCard,
  onDropCard,
  onPublishReading,
  onProposeConvocation,
  onRespondConvocation,
  lockedAccusation,
  onLockAccusation,
}: PhoneSectionsProps) {
  const resources = buildPhoneResourcesView(state);
  const roleCards = buildPhoneRoleCardViews(state, playerId);
  const suspectViews = buildPhoneSuspectViews(state);
  const locationViews = buildPhoneLocationViews(state, playerId);
  const friseEntries = buildPhoneFriseEntries(state);
  const notebookEntries = buildPhoneNotebookEntries(state, readings);
  const accusationView = buildPhoneAccusationView(state);
  const convocationView = buildPhoneConvocationView(state, playerId);
  const currentLocation = currentPlayerLocation(state, playerId);
  const destinations = adjacentDestinations(state, playerId);

  return (
    <>
      <section className="phone-section">
        <h2>Carte de rôle</h2>
        <p>
          Manches restantes : {resources.turns.remaining} / {resources.turns.total}
        </p>
        {roleCards.length === 0 ? (
          <p>Aucune carte de rôle.</p>
        ) : (
          <ul className="phone-list">
            {roleCards.map((card) => (
              <li key={card.family} className="phone-list-line phone-list-row">
                <span className="phone-list-text">
                  {card.family} — {card.creditsRemaining}{" "}
                  {card.creditsRemaining === 1 ? "crédit" : "crédits"} — {card.holderLabel}
                </span>
                {state.phase !== "reveal" && playerId !== undefined ? (
                  card.heldByMe ? (
                    <button type="button" onClick={() => onDropCard(card.family)}>
                      Déposer
                    </button>
                  ) : (
                    <button type="button" onClick={() => onTakeCard(card.family)}>
                      Prendre
                    </button>
                  )
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      {state.phase === "investigation" ? (
        <section className="phone-section">
          <h2>Action contextuelle</h2>
          {playerId === undefined ? (
            <p>Identification du joueur…</p>
          ) : (
            <>
              {currentLocation !== null ? <p>Lieu actuel : {currentLocation.name}</p> : null}
              {destinations.length === 0 ? (
                <p>Aucun lieu adjacent disponible.</p>
              ) : (
                <ul className="phone-list">
                  {destinations.map((destination) => (
                    <li key={destination.id} className="phone-list-line phone-list-row">
                      <button type="button" onClick={() => onMove(destination.id)}>
                        Aller à {destination.name}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <button type="button" onClick={onPassTurn}>
                Passer la manche
              </button>
            </>
          )}
        </section>
      ) : null}
      {state.phase === "lobby" ? (
        <p>En attente du lancement de l'enquête…</p>
      ) : (
        <div className="phone-sections">
          <section className="phone-section">
            <h2>Suspects</h2>
            {suspectViews.length === 0 ? (
              <p>Aucun suspect.</p>
            ) : (
              <ul className="phone-list">
                {suspectViews.map((suspect) => (
                  <li key={suspect.id} className="phone-list-narrative">
                    <NarrativeText>{formatPhoneSuspectRow(suspect)}</NarrativeText>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="phone-section">
            <h2>Lieux connus</h2>
            {locationViews.length === 0 ? (
              <p>Aucun lieu connu.</p>
            ) : (
              <ul className="phone-list">
                {locationViews.map((location) => {
                  const row = formatPhoneLocationRow(location);
                  return (
                    <li key={location.id} className="phone-list-line" title={row}>
                      {row}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          <section className="phone-section">
            <h2>Dossier de preuves</h2>
            {readings.length === 0 ? (
              <p>Aucune lecture privée pour l'instant.</p>
            ) : (
              <ul className="phone-list">
                {readings.map((reading) => (
                  <li key={reading.id} className="phone-list-narrative">
                    <NarrativeText>{reading.text}</NarrativeText>
                    {state.phase === "investigation" ? (
                      isReadingPublished(state, reading.id) ? (
                        <span className="phone-list-status">Versée au dossier</span>
                      ) : (
                        <button type="button" onClick={() => onPublishReading(reading.id)}>
                          Verser au dossier
                        </button>
                      )
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="phone-section">
            <h2>Carnet</h2>
            {notebookEntries.length === 0 ? (
              <p>Aucune entrée dans le carnet pour l'instant.</p>
            ) : (
              <ol className="phone-list">
                {notebookEntries.map((entry) => {
                  const row = singleLineText(
                    `${
                      entry.kind === "private"
                        ? "Lecture privée"
                        : entry.kind === "annotation"
                          ? "Annotation"
                          : "Fait public"
                    } — manche ${entry.round} — ${entry.text}`,
                  );
                  return (
                    <li key={entry.id} className="phone-list-narrative">
                      <NarrativeText>{row}</NarrativeText>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
          <section className="phone-section">
            <h2>Frise</h2>
            {friseEntries.length === 0 ? (
              <p>Aucun événement dans la frise pour l'instant.</p>
            ) : (
              <ol className="phone-list">
                {friseEntries.map((entry) => {
                  const row = singleLineText(`Manche ${entry.round} — ${entry.text}`);
                  return (
                    <li key={entry.factId} className="phone-list-narrative">
                      <NarrativeText>{row}</NarrativeText>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
          {accusationView !== null ? (
            <section className="phone-section">
              <h2>Accusation</h2>
              <p>Verrouillage individuel : un suspect et un mobile, sans correction.</p>
              {state.phase === "investigation" ? (
                <div className="phone-convocation">
                  {convocationView === null ? (
                    playerId === undefined ? null : (
                      <button type="button" onClick={onProposeConvocation}>
                        Convoquer tout le monde
                      </button>
                    )
                  ) : (
                    <>
                      <p>{formatPhoneConvocationStatus(convocationView)}</p>
                      {convocationView.canRespond ? (
                        <div className="phone-convocation-actions">
                          <button type="button" onClick={() => onRespondConvocation("accept")}>
                            Accepter
                          </button>
                          <button type="button" onClick={() => onRespondConvocation("refuse")}>
                            Refuser
                          </button>
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
              ) : null}
              {state.phase === "investigation" ? (
                lockedAccusation !== undefined && lockedAccusation !== null ? (
                  <p>Accusation verrouillée.</p>
                ) : onLockAccusation === undefined ? null : (
                  <AccusationLockForm accusationView={accusationView} onLock={onLockAccusation} />
                )
              ) : null}
              <h3>Suspects</h3>
              {accusationView.suspects.length === 0 ? (
                <p>Aucun suspect.</p>
              ) : (
                <ul className="phone-list">
                  {accusationView.suspects.map((suspect) => (
                    <li key={suspect.id} className="phone-list-line">
                      {suspect.name} — {suspect.role}
                    </li>
                  ))}
                </ul>
              )}
              <h3>Mobiles</h3>
              {accusationView.mobiles.length === 0 ? (
                <p>Aucun mobile.</p>
              ) : (
                <ul className="phone-list">
                  {accusationView.mobiles.map((mobile) => (
                    <li key={mobile.id} className="phone-list-line">
                      {mobile.label}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}
        </div>
      )}
    </>
  );
}

export function PlayPage() {
  const [session, setSession] = useState<PlayerSession | null>(() =>
    loadPlayerSession(browserStorage()),
  );
  const [codeInput, setCodeInput] = useState("");
  const [state, setState] = useState<PublicState | null>(null);
  const [readings, setReadings] = useState<readonly PrivateReading[]>([]);
  const [lockedAccusation, setLockedAccusation] = useState<{
    readonly suspectId: string;
    readonly mobileId: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [connected, setConnected] = useState(false);
  const [connectionLost, setConnectionLost] = useState(false);
  const [reconnectKey, setReconnectKey] = useState(0);
  const connectionRef = useRef<WsConnection | null>(null);
  const connectedRef = useRef(false);
  const reconnectAttemptRef = useRef(0);

  useEffect(() => {
    if (reconnectKey > 0) {
      setConnected(false);
      setJoining(false);
      setConnectionLost(false);
    }
    let active = true;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let hiddenSinceOpen = false;
    connectedRef.current = false;

    const reconnectNow = () => {
      if (!active) {
        return;
      }
      if (retryTimer !== null) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      setReconnectKey((key) => key + 1);
    };

    const scheduleReconnect = () => {
      if (!active || retryTimer !== null) {
        return;
      }
      const delay = reconnectDelayMs(reconnectAttemptRef.current);
      reconnectAttemptRef.current += 1;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        if (active) {
          setReconnectKey((key) => key + 1);
        }
      }, delay);
    };

    const handleOnline = () => {
      if (!connectedRef.current) {
        reconnectNow();
      }
    };

    const handleVisibility = () => {
      if (typeof document === "undefined") {
        return;
      }
      if (document.visibilityState === "hidden") {
        hiddenSinceOpen = true;
        return;
      }
      if (document.visibilityState === "visible") {
        if (!connectedRef.current || hiddenSinceOpen) {
          hiddenSinceOpen = false;
          reconnectNow();
        }
      }
    };

    if (typeof window !== "undefined") {
      window.addEventListener("online", handleOnline);
    }
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibility);
    }

    const connection = connectWs({
      onOpen: () => {
        if (!active) {
          return;
        }
        connectedRef.current = true;
        reconnectAttemptRef.current = 0;
        setConnected(true);
        setConnectionLost(false);
        const stored = loadPlayerSession(browserStorage());
        if (stored !== null) {
          connection.send(buildResumePlayerMessage(stored));
        }
      },
      onMessage: (message) => {
        if (!active) {
          return;
        }
        if (message.type === "state") {
          setState(message.state);
          setError(null);
          setJoining(false);
        } else if (message.type === "private_reading") {
          setReadings((current) => addPrivateReading(current, message.reading));
        } else if (message.type === "player_joined") {
          const next: PlayerSession = {
            roomCode: message.roomCode,
            playerToken: message.playerToken,
            playerId: message.playerId,
          };
          savePlayerSession(browserStorage(), next);
          setSession(next);
          setReadings([]);
          setLockedAccusation(null);
          setError(null);
          setJoining(false);
        } else if (message.type === "player_resumed") {
          const stored = loadPlayerSession(browserStorage());
          if (stored !== null) {
            const next: PlayerSession = {
              roomCode: message.roomCode,
              playerToken: stored.playerToken,
              playerId: message.playerId,
            };
            savePlayerSession(browserStorage(), next);
            setSession(next);
          }
          setError(null);
          setJoining(false);
        } else if (message.type === "accusation_locked") {
          setLockedAccusation({ suspectId: message.suspectId, mobileId: message.mobileId });
        } else if (message.type === "error") {
          setJoining(false);
          if (message.code === "ROOM_NOT_FOUND" || message.code === "INVALID_PLAYER_TOKEN") {
            clearPlayerSession(browserStorage());
            setSession(null);
            setState(null);
            setReadings([]);
            setLockedAccusation(null);
          }
          setError(errorText(message.code, message.message));
        }
      },
      onConnectionError: () => {
        if (active) {
          connectedRef.current = false;
          setConnected(false);
          setJoining(false);
          setConnectionLost(true);
          setError("Connexion au serveur impossible.");
          scheduleReconnect();
        }
      },
      onClose: () => {
        if (active) {
          connectedRef.current = false;
          setConnected(false);
          setJoining(false);
          setConnectionLost(true);
          setError("Connexion au serveur perdue.");
          scheduleReconnect();
        }
      },
    });
    connectionRef.current = connection;
    return () => {
      active = false;
      if (retryTimer !== null) {
        clearTimeout(retryTimer);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("online", handleOnline);
      }
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibility);
      }
      connectedRef.current = false;
      connectionRef.current = null;
      connection.close();
    };
  }, [reconnectKey]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const connection = connectionRef.current;
    if (connection === null || !canSubmitJoinCode(codeInput, connected, joining)) {
      return;
    }
    setJoining(true);
    setError(null);
    connection.send(buildJoinRoomMessage(codeInput));
  };

  const moveTo = (destinationId: string) => {
    const connection = connectionRef.current;
    if (connection === null) {
      return;
    }
    setError(null);
    connection.send(buildMoveMessage(crypto.randomUUID(), destinationId));
  };

  const passTurn = () => {
    const connection = connectionRef.current;
    if (connection === null) {
      return;
    }
    setError(null);
    connection.send(buildPassTurnMessage(crypto.randomUUID()));
  };

  const takeCard = (family: Parameters<typeof buildTakeRoleCardMessage>[0]) => {
    const connection = connectionRef.current;
    if (connection === null) {
      return;
    }
    setError(null);
    connection.send(buildTakeRoleCardMessage(family));
  };

  const dropCard = (family: Parameters<typeof buildDropRoleCardMessage>[0]) => {
    const connection = connectionRef.current;
    if (connection === null) {
      return;
    }
    setError(null);
    connection.send(buildDropRoleCardMessage(family));
  };

  const publishReading = (readingId: string) => {
    const connection = connectionRef.current;
    if (connection === null) {
      return;
    }
    setError(null);
    connection.send(buildPublishReadingMessage(readingId));
  };

  const proposeConvocation = () => {
    const connection = connectionRef.current;
    if (connection === null) {
      return;
    }
    setError(null);
    connection.send(buildProposeConvocationMessage());
  };

  const respondConvocation = (response: ConvocationResponse) => {
    const connection = connectionRef.current;
    if (connection === null) {
      return;
    }
    setError(null);
    connection.send(buildRespondConvocationMessage(response));
  };

  const lockAccusation = (suspectId: string, mobileId: string) => {
    const connection = connectionRef.current;
    if (connection === null) {
      return;
    }
    setError(null);
    connection.send(buildLockAccusationMessage(suspectId, mobileId));
  };

  const playerId = session?.playerId;

  return (
    <main className="page">
      <section className="card">
        <h1>Mendarium</h1>
        {state !== null ? (
          <>
            <p className="room-code">{state.roomCode}</p>
            <dl className="details">
              <dt>Phase</dt>
              <dd>{PHASE_LABELS[state.phase]}</dd>
              <dt>Joueurs connectés</dt>
              <dd>{state.connectedPlayers}</dd>
            </dl>
            <PhoneSections
              state={state}
              readings={readings}
              playerId={playerId}
              onMove={moveTo}
              onPassTurn={passTurn}
              onTakeCard={takeCard}
              onDropCard={dropCard}
              onPublishReading={publishReading}
              onProposeConvocation={proposeConvocation}
              onRespondConvocation={respondConvocation}
              lockedAccusation={lockedAccusation}
              onLockAccusation={lockAccusation}
            />
          </>
        ) : session !== null ? (
          <p>Connexion à la partie {session.roomCode}…</p>
        ) : (
          <p>Rejoins une partie avec le code affiché sur l'écran hôte.</p>
        )}
        {error !== null ? (
          <p role="alert" className="error">
            {error}
          </p>
        ) : null}
        {connectionLost ? (
          <button
            type="button"
            onClick={() => {
              reconnectAttemptRef.current = 0;
              setError(null);
              setJoining(false);
              setReconnectKey((key) => key + 1);
            }}
          >
            Réessayer
          </button>
        ) : null}
        {session === null ? (
          <form onSubmit={submit}>
            <label htmlFor="play-code">Code de la partie</label>
            <input
              id="play-code"
              type="text"
              value={codeInput}
              maxLength={5}
              autoCapitalize="characters"
              autoComplete="off"
              onChange={(event) => {
                setCodeInput(event.target.value);
              }}
            />
            <button type="submit" disabled={!canSubmitJoinCode(codeInput, connected, joining)}>
              {!connected
                ? "Connexion au serveur…"
                : joining
                  ? "Connexion…"
                  : "Rejoindre la partie"}
            </button>
          </form>
        ) : null}
      </section>
    </main>
  );
}
