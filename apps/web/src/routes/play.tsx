import type { PrivateReading, PublicState } from "@enquete/protocol";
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
  isReadingPublished,
} from "../play";
import {
  clearPlayerSession,
  loadPlayerSession,
  type PlayerSession,
  savePlayerSession,
} from "../session";
import { browserStorage, PHASE_LABELS } from "../ui";
import { connectWs, type WsConnection } from "../ws/client";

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

  const resources = state !== null ? buildPhoneResourcesView(state) : null;
  const playerId = session?.playerId;
  const roleCards = state !== null ? buildPhoneRoleCardViews(state, playerId) : [];
  const suspectViews = state !== null ? buildPhoneSuspectViews(state) : [];
  const locationViews = state !== null ? buildPhoneLocationViews(state, playerId) : [];
  const friseEntries = state !== null ? buildPhoneFriseEntries(state) : [];
  const notebookEntries = state !== null ? buildPhoneNotebookEntries(state, readings) : [];
  const accusationView = state !== null ? buildPhoneAccusationView(state) : null;
  const currentLocation = state !== null ? currentPlayerLocation(state, playerId) : null;
  const destinations = state !== null ? adjacentDestinations(state, playerId) : [];

  return (
    <main className="page">
      <section className="card">
        <h1>Mendarium</h1>
        {state !== null && resources !== null ? (
          <>
            <p className="room-code">{state.roomCode}</p>
            <dl className="details">
              <dt>Phase</dt>
              <dd>{PHASE_LABELS[state.phase]}</dd>
              <dt>Joueurs connectés</dt>
              <dd>{state.connectedPlayers}</dd>
            </dl>
            <section className="phone-section">
              <h2>Carte de rôle</h2>
              <p>
                Manches restantes : {resources.turns.remaining} / {resources.turns.total}
              </p>
              {roleCards.length === 0 ? (
                <p>Aucune carte de rôle.</p>
              ) : (
                <ul className="evidence-list">
                  {roleCards.map((card) => (
                    <li key={card.family}>
                      {card.family} — {card.creditsRemaining}{" "}
                      {card.creditsRemaining === 1 ? "crédit" : "crédits"} — {card.holderLabel}
                      {state.phase !== "reveal" && playerId !== undefined ? (
                        card.heldByMe ? (
                          <button type="button" onClick={() => dropCard(card.family)}>
                            Déposer
                          </button>
                        ) : (
                          <button type="button" onClick={() => takeCard(card.family)}>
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
                      <ul className="evidence-list">
                        {destinations.map((destination) => (
                          <li key={destination.id}>
                            <button type="button" onClick={() => moveTo(destination.id)}>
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
                    <ul className="evidence-list">
                      {suspectViews.map((suspect) => (
                        <li key={suspect.id}>
                          <strong>{suspect.name}</strong> — {suspect.role} — {suspect.locationName}
                          <br />
                          Alibi déclaré :{" "}
                          {suspect.declaredAlibi.length === 0
                            ? "aucun"
                            : suspect.declaredAlibi
                                .map((slot) => `créneau ${slot.slot} : ${slot.locationName}`)
                                .join(" ; ")}
                          <br />
                          Faits objectifs :{" "}
                          {suspect.objectiveFacts.length === 0
                            ? "aucun"
                            : suspect.objectiveFacts.join(" ; ")}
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
                    <ul className="evidence-list">
                      {locationViews.map((location) => (
                        <li key={location.id}>
                          {location.name}
                          {location.isCurrent ? " (lieu actuel)" : ""}
                          {location.lockedPois.length > 0
                            ? ` — Verrous : ${location.lockedPois.join(", ")}`
                            : ""}
                          {location.discoveredPois.length > 0
                            ? ` — POIs découverts : ${location.discoveredPois.join(", ")}`
                            : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
                <section className="phone-section">
                  <h2>Dossier de preuves</h2>
                  {readings.length === 0 ? (
                    <p>Aucune lecture privée pour l'instant.</p>
                  ) : (
                    <ul className="evidence-list">
                      {readings.map((reading) => (
                        <li key={reading.id}>
                          {reading.text}
                          {state.phase === "investigation" ? (
                            isReadingPublished(state, reading.id) ? (
                              <span> Versée au dossier</span>
                            ) : (
                              <button type="button" onClick={() => publishReading(reading.id)}>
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
                    <ol className="notebook-list">
                      {notebookEntries.map((entry) => (
                        <li key={entry.id}>
                          {entry.kind === "private"
                            ? "Lecture privée"
                            : entry.kind === "annotation"
                              ? "Annotation"
                              : "Fait public"}{" "}
                          — manche {entry.round} — {entry.text}
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
                <section className="phone-section">
                  <h2>Frise</h2>
                  {friseEntries.length === 0 ? (
                    <p>Aucun événement dans la frise pour l'instant.</p>
                  ) : (
                    <ol className="frise-list">
                      {friseEntries.map((entry) => (
                        <li key={entry.factId}>
                          Manche {entry.round} — {entry.text}
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
                {accusationView !== null ? (
                  <section className="phone-section">
                    <h2>Accusation</h2>
                    <p>Verrouillage individuel : un suspect et un mobile, sans correction.</p>
                    <h3>Suspects</h3>
                    {accusationView.suspects.length === 0 ? (
                      <p>Aucun suspect.</p>
                    ) : (
                      <ul className="evidence-list">
                        {accusationView.suspects.map((suspect) => (
                          <li key={suspect.id}>
                            {suspect.name} — {suspect.role}
                          </li>
                        ))}
                      </ul>
                    )}
                    <h3>Mobiles</h3>
                    {accusationView.mobiles.length === 0 ? (
                      <p>Aucun mobile.</p>
                    ) : (
                      <ul className="evidence-list">
                        {accusationView.mobiles.map((mobile) => (
                          <li key={mobile.id}>{mobile.label}</li>
                        ))}
                      </ul>
                    )}
                  </section>
                ) : null}
              </div>
            )}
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
