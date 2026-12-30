import type { PrivateReading, PublicState } from "@enquete/protocol";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { errorText } from "../new-game";
import {
  addPrivateReading,
  buildJoinRoomMessage,
  buildPhoneResourcesView,
  buildResumePlayerMessage,
  canSubmitJoinCode,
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
          };
          savePlayerSession(browserStorage(), next);
          setSession(next);
          setReadings([]);
          setError(null);
          setJoining(false);
        } else if (message.type === "player_resumed") {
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

  const resources = state !== null ? buildPhoneResourcesView(state) : null;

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
              <h2>Manches et crédits</h2>
              <p>
                Manches restantes : {resources.turns.remaining} / {resources.turns.total}
              </p>
              {resources.credits.length === 0 ? (
                <p>Aucune carte de rôle.</p>
              ) : (
                <ul className="evidence-list">
                  {resources.credits.map((credit) => (
                    <li key={credit.family}>
                      {credit.family} — {credit.creditsRemaining}{" "}
                      {credit.creditsRemaining === 1 ? "crédit" : "crédits"}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {state.phase === "lobby" ? (
              <p>En attente du lancement de l'enquête…</p>
            ) : (
              <div className="phone-sections">
                <section className="phone-section">
                  <h2>Dossier de preuves</h2>
                  {readings.length === 0 ? (
                    <p>Aucune lecture privée pour l'instant.</p>
                  ) : (
                    <ul className="evidence-list">
                      {readings.map((reading) => (
                        <li key={reading.id}>{reading.text}</li>
                      ))}
                    </ul>
                  )}
                </section>
                <section className="phone-section">
                  <h2>Carnet</h2>
                  {readings.length === 0 ? (
                    <p>Aucune lecture privée pour l'instant.</p>
                  ) : (
                    <ol className="notebook-list">
                      {readings.map((reading) => (
                        <li key={reading.id}>{reading.text}</li>
                      ))}
                    </ol>
                  )}
                </section>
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
