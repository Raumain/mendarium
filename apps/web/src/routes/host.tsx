import type { PublicState, RevealPayload, ThemeSummary } from "@enquete/protocol";
import { useNavigate } from "@tanstack/react-router";
import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  buildFriseEntries,
  buildHostLocationViews,
  buildHostRevealView,
  buildRoleCardViews,
  formatHostAccusation,
  formatHostConvocation,
  formatHostCooperativeScore,
  formatHostPlayerPath,
} from "../host-view";
import { buildStartGameMessage, canStartGame, MIN_CONNECTED_PLAYERS } from "../lobby";
import { buildCreateRoomMessage, errorText, isReplayUrl, resolveRequestedTheme } from "../new-game";
import {
  buildResumeHostMessage,
  clearHostSession,
  loadHostSession,
  normalizeRoomCode,
  resolveHostEntry,
  saveHostSession,
} from "../session";
import { browserStorage, PHASE_LABELS } from "../ui";
import { connectWs, type WsConnection } from "../ws/client";
import { reconnectDelayMs } from "../ws/reconnect";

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

export function HostPage({ urlCode, urlTheme, urlSeed }: HostPageProps) {
  const entry = resolveHostEntry({ urlCode, storage: browserStorage() });
  if (entry.mode === "room") {
    return <RoomScreen key={entry.roomCode} roomCode={entry.roomCode} />;
  }
  return (
    <NewGameScreen
      key={`${urlTheme ?? ""}:${urlSeed ?? ""}`}
      themeId={urlTheme}
      seed={urlSeed}
      resume={entry.resume}
    />
  );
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
  const autoCreateSentRef = useRef(false);

  useEffect(() => {
    let active = true;
    const connection = connectWs({
      onOpen: () => {
        if (!active) {
          return;
        }
        connection.send({ type: "list_themes" });
      },
      onMessage: (message) => {
        if (!active) {
          return;
        }
        if (message.type === "themes") {
          setThemes(message.themes);
          const resolution = resolveRequestedTheme(themeId, message.themes);
          if (resolution.kind === "unknown") {
            setSelectedThemeId("");
            setError(resolution.message);
            return;
          }
          if (resolution.kind === "known") {
            setSelectedThemeId(resolution.themeId);
            if (isReplayUrl(themeId, seed) && !autoCreateSentRef.current) {
              autoCreateSentRef.current = true;
              setCreating(true);
              setError(null);
              connection.send(buildCreateRoomMessage(resolution.themeId, seed ?? ""));
            }
            return;
          }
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
  }, [navigate, themeId, seed]);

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
              setError(null);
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

export interface HostRevealSectionProps {
  readonly reveal: RevealPayload;
  readonly state: PublicState;
}

export function HostRevealSection({ reveal, state }: HostRevealSectionProps) {
  const view = buildHostRevealView(reveal, state);
  const slotCount = view.timeline.reduce(
    (count, entry) => Math.max(count, entry.locations.length),
    0,
  );
  const slots = Array.from({ length: slotCount }, (_, index) => index);

  return (
    <section aria-labelledby="reveal-heading" className="host-section reveal-section">
      <h2 id="reveal-heading">Révélation</h2>
      <div className="reveal-overview">
        <div>
          <h3>Coupable</h3>
          <p>
            <strong>{view.culpritName}</strong>
            {view.culpritRole === "" ? "" : ` — ${view.culpritRole}`} — Mobile : {view.mobileLabel}{" "}
            — Méthode : {view.method} — Lieu du crime : {view.crimeLocationName}
          </p>
        </div>
        <div>
          <h3>Score coopératif</h3>
          <p>{formatHostCooperativeScore(reveal)}</p>
        </div>
      </div>
      <h3>Timeline réelle</h3>
      <table className="reveal-timeline">
        <thead>
          <tr>
            <th>Suspect</th>
            {slots.map((slot) => (
              <th key={slot}>Créneau {slot}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {view.timeline.map((row) => (
            <tr key={row.suspectId}>
              <th scope="row">{row.suspectName}</th>
              {slots.map((slot) => (
                <td key={slot}>{row.locations[slot] ?? "—"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Preuves décisives</h3>
      {view.decisiveEvidence.length === 0 ? (
        <p>Aucune preuve décisive.</p>
      ) : (
        <ul className="reveal-evidence">
          {view.decisiveEvidence.map((evidence) => (
            <li key={evidence.id}>
              {evidence.suspectName} — {evidence.text}
            </li>
          ))}
        </ul>
      )}
      <h3>Chemin de chaque joueur</h3>
      {view.playerPaths.length === 0 ? (
        <p>Aucun joueur.</p>
      ) : (
        <ul className="reveal-paths">
          {view.playerPaths.map((path) => (
            <li key={path.playerId}>{formatHostPlayerPath(path)}</li>
          ))}
        </ul>
      )}
      <h3>Accusations individuelles</h3>
      {view.accusations.length === 0 ? (
        <p>Aucune accusation.</p>
      ) : (
        <ul className="reveal-accusations">
          {view.accusations.map((accusation) => (
            <li key={accusation.playerId}>{formatHostAccusation(accusation)}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function RoomScreen({ roomCode }: { readonly roomCode: string }) {
  const navigate = useNavigate();
  const [state, setState] = useState<PublicState | null>(null);
  const [reveal, setReveal] = useState<RevealPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [seedCopied, setSeedCopied] = useState(false);
  const [codeInput, setCodeInput] = useState(roomCode);
  const [starting, setStarting] = useState(false);
  const [connectionLost, setConnectionLost] = useState(false);
  const [reconnectKey, setReconnectKey] = useState(0);
  const [hostToken] = useState(() => hostTokenFor(roomCode));
  const connectionRef = useRef<WsConnection | null>(null);
  const connectedRef = useRef(false);
  const reconnectAttemptRef = useRef(0);

  useEffect(() => {
    if (reconnectKey > 0) {
      setStarting(false);
      setConnectionLost(false);
    }
    let active = true;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let hiddenSinceOpen = false;
    let fatal = false;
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
      if (!active || fatal || retryTimer !== null) {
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
        setConnectionLost(false);
        connection.send(buildResumeHostMessage({ roomCode, hostToken }));
      },
      onMessage: (message) => {
        if (!active) {
          return;
        }
        if (message.type === "state") {
          setState(message.state);
          if (message.state.phase !== "reveal") {
            setReveal(null);
          }
          setError(null);
          setStarting(false);
        } else if (message.type === "reveal") {
          setReveal(message.reveal);
        } else if (message.type === "error") {
          setStarting(false);
          if (message.code === "ROOM_NOT_FOUND" || message.code === "INVALID_HOST_TOKEN") {
            fatal = true;
            clearHostSession(browserStorage());
          }
          setError(errorText(message.code, message.message));
        }
      },
      onConnectionError: () => {
        if (active) {
          connectedRef.current = false;
          setStarting(false);
          setConnectionLost(true);
          setError("Connexion au serveur impossible.");
          scheduleReconnect();
        }
      },
      onClose: () => {
        if (active) {
          connectedRef.current = false;
          setStarting(false);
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
  }, [roomCode, hostToken, reconnectKey]);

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

  const copySeed = async () => {
    if (state === null || typeof navigator === "undefined" || navigator.clipboard === undefined) {
      return;
    }
    try {
      await navigator.clipboard.writeText(state.seed);
      setSeedCopied(true);
    } catch {
      setSeedCopied(false);
    }
  };

  const goToCode = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = normalizeRoomCode(codeInput);
    if (next === "") {
      return;
    }
    void navigate({ to: "/host", search: { code: next } });
  };

  const locationViews = state === null ? [] : buildHostLocationViews(state);
  const roleCardViews = state === null ? [] : buildRoleCardViews(state);
  const friseEntries = state === null ? [] : buildFriseEntries(state);
  const locationNames =
    state === null
      ? new Map<string, string>()
      : new Map(state.locations.map((l) => [l.id, l.name]));

  return (
    <main className="page host-page">
      <section className="card card--wide">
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
            <dd>
              <span className="seed-value">{state.seed}</span>{" "}
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  void copySeed();
                }}
              >
                {seedCopied ? "Seed copiée" : "Copier la seed"}
              </button>
            </dd>
            <dt>Phase</dt>
            <dd>{PHASE_LABELS[state.phase]}</dd>
            <dt>Joueurs connectés</dt>
            <dd>{state.connectedPlayers}</dd>
            <dt>Manches restantes</dt>
            <dd>
              {state.turns.remaining} / {state.turns.total}
            </dd>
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
        {state !== null ? (
          <div className="host-sections">
            {state.phase === "reveal" && reveal !== null ? (
              <HostRevealSection reveal={reveal} state={state} />
            ) : null}
            {state.phase === "investigation" ? (
              <section aria-labelledby="convocation-heading" className="host-section">
                <h2 id="convocation-heading">Convocation</h2>
                <p>{formatHostConvocation(state)}</p>
              </section>
            ) : null}
            <section aria-labelledby="role-cards-heading" className="host-section">
              <h2 id="role-cards-heading">Réserve des cartes de rôle</h2>
              <ul className="role-cards">
                {roleCardViews.map((card) => (
                  <li key={card.family}>
                    <strong>{card.family}</strong> — {card.creditsRemaining}{" "}
                    {card.creditsRemaining === 1 ? "crédit" : "crédits"} — {card.holderLabel}
                  </li>
                ))}
              </ul>
            </section>
            <section aria-labelledby="narration-heading" className="host-section">
              <h2 id="narration-heading">Narration</h2>
              <p>{state.narration.briefing}</p>
              <p>{state.narration.intro}</p>
            </section>
            <section aria-labelledby="map-heading" className="host-section">
              <h2 id="map-heading">Carte des 6 lieux</h2>
              <div className="location-grid">
                {locationViews.map((location) => (
                  <article key={location.id} className="location-card">
                    <h3>{location.name}</h3>
                    <p className="location-description">{location.description}</p>
                    <p className="location-neighbors">
                      Voisins :{" "}
                      {location.neighbors.length === 0
                        ? "aucun"
                        : location.neighbors.map((neighbor) => neighbor.name).join(", ")}
                    </p>
                    {location.players.length > 0 ? (
                      <p className="location-players">
                        Avatars :{" "}
                        {location.players
                          .map((player) => `${player.label}${player.connected ? "" : " (absent)"}`)
                          .join(", ")}
                      </p>
                    ) : null}
                    {location.suspects.length > 0 ? (
                      <p className="location-suspects">
                        Jetons suspects :{" "}
                        {location.suspects.map((suspect) => suspect.name).join(", ")}
                      </p>
                    ) : null}
                    {location.discoveredPois.length > 0 ? (
                      <p className="location-pois">
                        Points d'intérêt :{" "}
                        {location.discoveredPois.map((poi) => poi.name).join(", ")}
                      </p>
                    ) : null}
                  </article>
                ))}
              </div>
            </section>
            <section aria-labelledby="pois-heading" className="host-section">
              <h2 id="pois-heading">Points d'intérêt découverts</h2>
              {state.discoveredPois.length === 0 ? (
                <p>Aucun point d'intérêt découvert pour l'instant.</p>
              ) : (
                <ul className="discovered-pois">
                  {state.discoveredPois.map((poi) => (
                    <li key={poi.id}>
                      {poi.name} — {locationNames.get(poi.locationId) ?? poi.locationId}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section aria-labelledby="journal-heading" className="host-section">
              <h2 id="journal-heading">Journal public</h2>
              {state.journal.length === 0 ? (
                <p>Aucune entrée dans le journal public pour l'instant.</p>
              ) : (
                <ul className="journal-list">
                  {state.journal.map((fact) => (
                    <li key={fact.id}>
                      Manche {fact.round} — {fact.text}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section aria-labelledby="frise-heading" className="host-section">
              <h2 id="frise-heading">Frise chronologique</h2>
              {friseEntries.length === 0 ? (
                <p>Aucun événement dans la frise chronologique pour l'instant.</p>
              ) : (
                <ul className="frise-list">
                  {friseEntries.map((entry) => (
                    <li key={entry.factId}>
                      Manche {entry.round} — {entry.text}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : null}
        {error !== null ? (
          <div className="error">
            <p role="alert">{error}</p>
            {connectionLost ? (
              <button
                type="button"
                onClick={() => {
                  reconnectAttemptRef.current = 0;
                  setError(null);
                  setStarting(false);
                  setReconnectKey((key) => key + 1);
                }}
              >
                Réessayer
              </button>
            ) : (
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
            )}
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
