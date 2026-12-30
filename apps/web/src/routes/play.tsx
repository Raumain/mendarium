import type { PublicState } from "@enquete/protocol";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { errorText } from "../new-game";
import { buildJoinRoomMessage, buildResumePlayerMessage, normalizePlayCode } from "../play";
import {
  clearPlayerSession,
  loadPlayerSession,
  type PlayerSession,
  type Storage,
  savePlayerSession,
} from "../session";
import { connectWs, type WsConnection } from "../ws/client";

const PHASE_LABELS: Record<PublicState["phase"], string> = {
  lobby: "Salle d'attente",
  investigation: "Enquête en cours",
  reveal: "Révélation",
};

function browserStorage(): Storage {
  return window.localStorage;
}

export function PlayPage() {
  const [initialSession] = useState<PlayerSession | null>(() =>
    loadPlayerSession(browserStorage()),
  );
  const [session, setSession] = useState<PlayerSession | null>(initialSession);
  const [codeInput, setCodeInput] = useState("");
  const [state, setState] = useState<PublicState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const connectionRef = useRef<WsConnection | null>(null);

  useEffect(() => {
    let active = true;
    const connection = connectWs({
      onOpen: () => {
        if (initialSession !== null) {
          connection.send(buildResumePlayerMessage(initialSession));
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
        } else if (message.type === "player_joined") {
          const next: PlayerSession = {
            roomCode: message.roomCode,
            playerToken: message.playerToken,
          };
          savePlayerSession(browserStorage(), next);
          setSession(next);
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
          }
          setError(errorText(message.code, message.message));
        }
      },
      onConnectionError: () => {
        if (active) {
          setJoining(false);
          setError("Connexion au serveur impossible.");
        }
      },
      onClose: () => {
        if (active) {
          setJoining(false);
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
  }, [initialSession]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const connection = connectionRef.current;
    if (connection === null || joining || normalizePlayCode(codeInput) === "") {
      return;
    }
    setJoining(true);
    setError(null);
    connection.send(buildJoinRoomMessage(codeInput));
  };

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
            {state.phase === "lobby" ? <p>En attente du lancement de l'enquête…</p> : null}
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
            <button type="submit" disabled={joining || normalizePlayCode(codeInput) === ""}>
              {joining ? "Connexion…" : "Rejoindre la partie"}
            </button>
          </form>
        ) : null}
      </section>
    </main>
  );
}
