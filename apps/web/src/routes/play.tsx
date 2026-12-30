import type { ActionFamily, PrivateReading, PublicState } from "@enquete/protocol";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { errorText } from "../new-game";
import {
  addPrivateReading,
  adjacentDestinations,
  buildDropRoleCardMessage,
  buildJoinRoomMessage,
  buildMoveMessage,
  buildPhoneAccusationView,
  buildPhoneFriseEntries,
  buildPhoneLocationViews,
  buildPhoneNotebookEntries,
  buildPhoneResourcesView,
  buildPhoneRoleCardViews,
  buildPhoneSuspectViews,
  buildPublishReadingMessage,
  buildResumePlayerMessage,
  buildTakeRoleCardMessage,
  canSubmitJoinCode,
  currentPlayerLocation,
  formatPhoneLocationRow,
  formatPhoneSuspectRow,
  isReadingPublished,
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

export interface PhoneSectionsProps {
  readonly state: PublicState;
  readonly readings: readonly PrivateReading[];
  readonly playerId: string | undefined;
  readonly onMove: (destinationId: string) => void;
  readonly onTakeCard: (family: ActionFamily) => void;
  readonly onDropCard: (family: ActionFamily) => void;
  readonly onPublishReading: (readingId: string) => void;
}

function NarrativeText({ children }: { readonly children: string }) {
  return <span className="phone-narrative">{singleLineText(children)}</span>;
}

export function PhoneSections({
  state,
  readings,
  playerId,
  onMove,
  onTakeCard,
  onDropCard,
  onPublishReading,
}: PhoneSectionsProps) {
  const resources = buildPhoneResourcesView(state);
  const roleCards = buildPhoneRoleCardViews(state, playerId);
  const suspectViews = buildPhoneSuspectViews(state);
  const locationViews = buildPhoneLocationViews(state, playerId);
  const friseEntries = buildPhoneFriseEntries(state);
  const notebookEntries = buildPhoneNotebookEntries(state, readings);
  const accusationView = buildPhoneAccusationView(state);
  const currentLocation = currentPlayerLocation(state, playerId);
  const destinations = adjacentDestinations(state, playerId);

  return (
    <>
      <section className="phone-section">
        <h2>Carte de rôle</h2>
        <p className="phone-narrative">
          Manches restantes : {resources.turns.remaining} / {resources.turns.total}
        </p>
        {roleCards.length === 0 ? (
          <p>Aucune carte de rôle.</p>
        ) : (
          <ul className="phone-list">
            {roleCards.map((card) => (
              <li key={card.family} className="phone-list-row">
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
              {currentLocation !== null ? (
                <p className="phone-narrative">Lieu actuel : {currentLocation.name}</p>
              ) : null}
              {destinations.length === 0 ? (
                <p>Aucun lieu adjacent disponible.</p>
              ) : (
                <ul className="phone-list">
                  {destinations.map((destination) => (
                    <li key={destination.id} className="phone-list-row">
                      <button type="button" onClick={() => onMove(destination.id)}>
                        Aller à {destination.name}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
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
                {suspectViews.map((suspect) => {
                  const row = formatPhoneSuspectRow(suspect);
                  return (
                    <li key={suspect.id} title={row}>
                      <span className="phone-list-text">
                        <NarrativeText>{row}</NarrativeText>
                      </span>
                    </li>
                  );
                })}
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
                    <li key={location.id} title={row}>
                      <span className="phone-list-text">{row}</span>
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
                  <li key={reading.id} className="phone-list-row" title={reading.text}>
                    <span className="phone-list-text">
                      <NarrativeText>{reading.text}</NarrativeText>
                    </span>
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
                    <li key={entry.id} title={row}>
                      <span className="phone-list-text">
                        <NarrativeText>{row}</NarrativeText>
                      </span>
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
                    <li key={entry.factId} title={row}>
                      <span className="phone-list-text">
                        <NarrativeText>{row}</NarrativeText>
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
          {accusationView !== null ? (
            <section className="phone-section">
              <h2>Accusation</h2>
              <p className="phone-narrative">
                Verrouillage individuel : un suspect et un mobile, sans correction.
              </p>
              <h3>Suspects</h3>
              {accusationView.suspects.length === 0 ? (
                <p>Aucun suspect.</p>
              ) : (
                <ul className="phone-list">
                  {accusationView.suspects.map((suspect) => (
                    <li key={suspect.id}>
                      <span className="phone-list-text">
                        {suspect.name} — {suspect.role}
                      </span>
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
                    <li key={mobile.id}>
                      <span className="phone-list-text">{mobile.label}</span>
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
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [connected, setConnected] = useState(false);
  const [connectionLost, setConnectionLost] = useState(false);
  const [reconnectKey, setReconnectKey] = useState(0);
  const connectionRef = useRef<WsConnection | null>(null);

  useEffect(() => {
    if (reconnectKey > 0) {
      setConnected(false);
      setJoining(false);
      setConnectionLost(false);
    }
    let active = true;
    const connection = connectWs({
      onOpen: () => {
        if (!active) {
          return;
        }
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
        } else if (message.type === "error") {
          setJoining(false);
          if (message.code === "ROOM_NOT_FOUND" || message.code === "INVALID_PLAYER_TOKEN") {
            clearPlayerSession(browserStorage());
            setSession(null);
            setState(null);
            setReadings([]);
          }
          setError(errorText(message.code, message.message));
        }
      },
      onConnectionError: () => {
        if (active) {
          setConnected(false);
          setJoining(false);
          setConnectionLost(true);
          setError("Connexion au serveur impossible.");
        }
      },
      onClose: () => {
        if (active) {
          setConnected(false);
          setJoining(false);
          setConnectionLost(true);
          setError("Connexion au serveur perdue.");
        }
      },
    });
    connectionRef.current = connection;
    return () => {
      active = false;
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
              onTakeCard={takeCard}
              onDropCard={dropCard}
              onPublishReading={publishReading}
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
