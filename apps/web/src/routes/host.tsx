import type { PublicState, ThemeSummary } from "@enquete/protocol";
import { useNavigate } from "@tanstack/react-router";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { buildStartGameMessage, canStartGame, MIN_CONNECTED_PLAYERS } from "../lobby";
import { buildCreateRoomMessage, errorText } from "../new-game";
import {
  clearHostSession,
  loadHostSession,
  resolveHostEntry,
  type Storage,
  saveHostSession,
} from "../session";
import { connectWs, type WsConnection } from "../ws/client";

const PHASE_LABELS: Record<PublicState["phase"], string> = {
  lobby: "Salle d'attente",
  investigation: "Enquête en cours",
  reveal: "Révélation",
};

const NOT_ENOUGH_PLAYERS_HINT = "Il faut au moins 2 joueurs connectés pour lancer l'enquête.";

function hostTokenFor(roomCode: string): string {
  const session = loadHostSession(browserStorage());
  return session !== null && session.roomCode === roomCode ? session.hostToken : "";
}

export interface HostPageProps {
  readonly urlCode: string | undefined;
  readonly urlTheme: string | undefined;
  readonly urlSeed: string | undefined;
}

function browserStorage(): Storage {
  return window.localStorage;
}

export function HostPage({ urlCode, urlTheme, urlSeed }: HostPageProps) {
  const entry = resolveHostEntry({ urlCode, storage: browserStorage() });
  if (entry.mode === "room") {
    return <RoomScreen key={entry.roomCode} roomCode={entry.roomCode} />;
  }
  return <NewGameScreen themeId={urlTheme} seed={urlSeed} resume={entry.resume} />;
}

interface NewGameScreenProps {
  readonly themeId: string | undefined;
  readonly seed: string | undefined;
  readonly resume: { readonly roomCode: string } | null;
}

function NewGameScreen({ themeId, seed, resume }: NewGameScreenProps) {
  const navigate = useNavigate();
  const [themes, setThemes] = useState<readonly ThemeSummary[] | null>(null);
  const [selectedThemeId, setSelectedThemeId] = useState(themeId ?? "");
  const [seedInput, setSeedInput] = useState(seed ?? "");
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const connectionRef = useRef<WsConnection | null>(null);

  useEffect(() => {
    let active = true;
    const connection = connectWs({
      onOpen: () => {
        connection.send({ type: "list_themes" });
      },
      onMessage: (message) => {
        if (!active) {
          return;
        }
        if (message.type === "themes") {
          setThemes(message.themes);
          setSelectedThemeId((current) => {
            if (current !== "") {
              return current;
            }
            return message.themes[0]?.themeId ?? "";
          });
        } else if (message.type === "room_created") {
          saveHostSession(browserStorage(), {
            roomCode: message.roomCode,
            hostToken: message.hostToken,
          });
          void navigate({ to: "/host", search: { code: message.roomCode } });
        } else if (message.type === "error") {
          setCreating(false);
          setError(errorText(message.code, message.message));
        }
      },
      onConnectionError: () => {
        if (active) {
          setCreating(false);
          setError("Connexion au serveur impossible.");
        }
      },
      onClose: () => {
        if (active) {
          setCreating(false);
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
  }, [navigate]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const connection = connectionRef.current;
    if (connection === null || selectedThemeId === "" || creating) {
      return;
    }
    setCreating(true);
    setError(null);
    connection.send(buildCreateRoomMessage(selectedThemeId, seedInput));
  };

  return (
    <main className="page">
      <section className="card">
        <h1>Nouvelle partie</h1>
        {resume !== null ? (
          <div className="resume">
            <h2>Reprendre la partie</h2>
            <p>
              Une partie est enregistrée sur cet appareil : <strong>{resume.roomCode}</strong>
            </p>
            <button
              type="button"
              onClick={() => {
                void navigate({ to: "/host", search: { code: resume.roomCode } });
              }}
            >
              Reprendre la partie {resume.roomCode}
            </button>
          </div>
        ) : null}
        <form onSubmit={submit}>
          <label htmlFor="theme">Thème</label>
          <select
            id="theme"
            value={selectedThemeId}
            disabled={themes === null}
            onChange={(event) => {
              setSelectedThemeId(event.target.value);
            }}
          >
            {themes === null ? (
              <option value="">Chargement des thèmes…</option>
            ) : (
              themes.map((theme) => (
                <option key={theme.themeId} value={theme.themeId}>
                  {theme.title}
                </option>
              ))
            )}
          </select>
          <label htmlFor="seed">Seed (optionnelle)</label>
          <input
            id="seed"
            type="text"
            value={seedInput}
            autoComplete="off"
            onChange={(event) => {
              setSeedInput(event.target.value);
            }}
          />
          {error !== null ? (
            <p role="alert" className="error">
              {error}
            </p>
          ) : null}
          <button type="submit" disabled={themes === null || selectedThemeId === "" || creating}>
            Créer la partie
          </button>
        </form>
      </section>
    </main>
  );
}

function RoomScreen({ roomCode }: { readonly roomCode: string }) {
  const navigate = useNavigate();
  const [state, setState] = useState<PublicState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [codeInput, setCodeInput] = useState(roomCode);
  const [starting, setStarting] = useState(false);
  const [hostToken] = useState(() => hostTokenFor(roomCode));
  const connectionRef = useRef<WsConnection | null>(null);

  useEffect(() => {
    let active = true;
    const connection = connectWs({
      onOpen: () => {
        connection.send({ type: "resume_host", roomCode, hostToken });
      },
      onMessage: (message) => {
        if (!active) {
          return;
        }
        if (message.type === "state") {
          setState(message.state);
          setError(null);
          setStarting(false);
        } else if (message.type === "error") {
          setStarting(false);
          if (message.code === "ROOM_NOT_FOUND" || message.code === "INVALID_HOST_TOKEN") {
            clearHostSession(browserStorage());
          }
          setError(errorText(message.code, message.message));
        }
      },
      onConnectionError: () => {
        if (active) {
          setStarting(false);
          setError("Connexion au serveur impossible.");
        }
      },
      onClose: () => {
        if (active) {
          setStarting(false);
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
  }, [roomCode, hostToken]);

  const startGame = () => {
    const connection = connectionRef.current;
    if (connection === null || starting || state === null || !canStartGame(state)) {
      return;
    }
    setStarting(true);
    setError(null);
    connection.send(buildStartGameMessage(roomCode, hostToken));
  };

  const copyCode = async () => {
    if (typeof navigator === "undefined" || navigator.clipboard === undefined) {
      return;
    }
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const goToCode = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = codeInput.trim().toUpperCase();
    if (next === "") {
      return;
    }
    void navigate({ to: "/host", search: { code: next } });
  };

  return (
    <main className="page">
      <section className="card">
        <h1>Partie</h1>
        <p className="room-code">{roomCode}</p>
        <button
          type="button"
          onClick={() => {
            void copyCode();
          }}
        >
          {copied ? "Code copié" : "Copier le code"}
        </button>
        {state !== null ? (
          <dl className="details">
            <dt>Thème</dt>
            <dd>{state.themeId}</dd>
            <dt>Seed</dt>
            <dd>{state.seed}</dd>
            <dt>Phase</dt>
            <dd>{PHASE_LABELS[state.phase]}</dd>
            <dt>Joueurs connectés</dt>
            <dd>{state.connectedPlayers}</dd>
          </dl>
        ) : error === null ? (
          <p>Connexion à la partie…</p>
        ) : null}
        {state !== null && state.phase === "lobby" ? (
          <div className="lobby">
            {state.connectedPlayers < MIN_CONNECTED_PLAYERS ? (
              <p>{NOT_ENOUGH_PLAYERS_HINT}</p>
            ) : null}
            <button type="button" disabled={!canStartGame(state) || starting} onClick={startGame}>
              Lancer l'enquête
            </button>
          </div>
        ) : null}
        {error !== null ? (
          <div className="error">
            <p role="alert">{error}</p>
            <form onSubmit={goToCode}>
              <label htmlFor="room-code-input">Code de la partie</label>
              <input
                id="room-code-input"
                type="text"
                value={codeInput}
                maxLength={5}
                autoCapitalize="characters"
                autoComplete="off"
                onChange={(event) => {
                  setCodeInput(event.target.value);
                }}
              />
              <button type="submit">Vérifier le code</button>
            </form>
          </div>
        ) : null}
        <p className="links">
          <button
            type="button"
            className="secondary"
            onClick={() => {
              void navigate({ to: "/host", search: {} });
            }}
          >
            Nouvelle partie
          </button>
        </p>
      </section>
    </main>
  );
}
