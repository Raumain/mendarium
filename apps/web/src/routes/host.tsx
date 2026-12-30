import type { PublicState, RevealPayload, ThemeSummary } from "@enquete/protocol";
import { useNavigate } from "@tanstack/react-router";
import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  EMBLEM_IMAGE,
  HERO_IMAGE,
  initials,
  JOIN_TABLE_BANNER,
  locationImage,
  playerColorClass,
  portraitFor,
  REVEAL_FAIL_BANNER,
  REVEAL_SUCCESS_BANNER,
  TAGLINE,
  THEME_TITLE,
} from "../art";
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
import {
  EvidenceIcon,
  FamilyIcon,
  IconArrowRight,
  IconBook,
  IconCheck,
  IconClock,
  IconCopy,
  IconCross,
  IconFile,
  IconKey,
  IconMask,
  IconNotebook,
  IconPin,
  IconScales,
  IconSearch,
  IconSparkles,
  IconUsers,
  MobileIcon,
  PhaseIcon,
} from "../icons";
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

function Avatar({
  name,
  image,
  className,
}: {
  readonly name: string;
  readonly image: string | null;
  readonly className: string;
}) {
  if (image === null) {
    return (
      <span className={`${className} monogram ${playerColorClass(name)}`} aria-hidden="true">
        {initials(name)}
      </span>
    );
  }
  return (
    <img
      className={className}
      src={image}
      alt=""
      width={512}
      height={512}
      loading="lazy"
      decoding="async"
    />
  );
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
    <main className="page page--landing">
      <div className="landing">
        <section className="landing-hero" aria-label="Mendarium">
          <img
            className="landing-hero-image"
            src={HERO_IMAGE}
            alt=""
            width={1280}
            height={720}
            decoding="async"
          />
          <div className="landing-hero-content">
            <img
              className="landing-emblem"
              src={EMBLEM_IMAGE}
              alt=""
              width={256}
              height={256}
              decoding="async"
            />
            <p className="landing-brand">Mendarium</p>
            <p className="landing-theme">{THEME_TITLE}</p>
            <p className="landing-tagline">{TAGLINE}</p>
          </div>
        </section>
        <section className="card landing-form">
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
                <IconArrowRight className="icon" />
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
      </div>
    </main>
  );
}

export interface HostRevealSectionProps {
  readonly reveal: RevealPayload;
  readonly state: PublicState;
}

export function HostRevealSection({ reveal, state }: HostRevealSectionProps) {
  const view = buildHostRevealView(reveal, state);
  const banner = reveal.resolved ? REVEAL_SUCCESS_BANNER : REVEAL_FAIL_BANNER;
  const evidenceRoles = new Map(
    reveal.decisiveEvidence.map((item) => [item.id, item.role] as const),
  );
  const slotCount = view.timeline.reduce(
    (count, entry) => Math.max(count, entry.locations.length),
    0,
  );
  const slots = Array.from({ length: slotCount }, (_, index) => index);

  return (
    <section aria-labelledby="reveal-heading" className="host-section reveal-section">
      <div className="reveal-banner">
        <img
          className="reveal-banner-image"
          src={banner}
          alt=""
          width={1200}
          height={500}
          loading="lazy"
          decoding="async"
        />
        <div className="reveal-banner-overlay">
          <p className="eyebrow">
            <IconSparkles className="icon" />
            Fin de l'enquête
          </p>
          <h2 id="reveal-heading">Révélation</h2>
        </div>
      </div>
      <div className="reveal-overview">
        <div className="reveal-culprit">
          <h3>Coupable</h3>
          <div className="reveal-culprit-card">
            <div className="reveal-culprit-portrait-wrap">
              <Avatar
                name={view.culpritName}
                image={portraitFor(view.culpritName)}
                className="reveal-culprit-portrait"
              />
              <span className="seal-badge">COUPABLE</span>
            </div>
            <div className="reveal-culprit-body">
              <p className="reveal-culprit-name">
                <strong>{view.culpritName}</strong>
                {view.culpritRole === "" ? "" : ` — ${view.culpritRole}`}
              </p>
              <div className="reveal-facts">
                <p className="reveal-fact">
                  <MobileIcon
                    mobileId={reveal.mobileId}
                    label={view.mobileLabel}
                    className="reveal-fact-icon"
                  />
                  <span className="reveal-fact-text">Mobile : {view.mobileLabel}</span>
                </p>
                <p className="reveal-fact">
                  <IconKey className="reveal-fact-icon" />
                  <span className="reveal-fact-text">Méthode : {view.method}</span>
                </p>
                <p className="reveal-fact">
                  <IconPin className="reveal-fact-icon" />
                  <span className="reveal-fact-text">Lieu du crime : {view.crimeLocationName}</span>
                </p>
              </div>
            </div>
          </div>
        </div>
        <div className="reveal-score">
          <h3>Score coopératif</h3>
          <p className="reveal-score-line">{formatHostCooperativeScore(reveal)}</p>
        </div>
      </div>
      <h3>Timeline réelle</h3>
      <div className="table-scroll">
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
                <th scope="row">
                  <span className="timeline-suspect">
                    <Avatar
                      name={row.suspectName}
                      image={portraitFor(row.suspectId) ?? portraitFor(row.suspectName)}
                      className="portrait-thumb"
                    />
                    <span>{row.suspectName}</span>
                  </span>
                </th>
                {slots.map((slot) => (
                  <td key={slot}>
                    {row.locations[slot] === undefined ? (
                      "—"
                    ) : (
                      <span className="location-pill">{row.locations[slot]}</span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>Preuves décisives</h3>
      {view.decisiveEvidence.length === 0 ? (
        <p className="empty-state">
          <IconFile className="icon" />
          Aucune preuve décisive.
        </p>
      ) : (
        <ul className="reveal-evidence">
          {view.decisiveEvidence.map((evidence) => (
            <li key={evidence.id} className="evidence-card">
              <span className="evidence-icon">
                <EvidenceIcon role={evidenceRoles.get(evidence.id) ?? "key"} className="icon" />
              </span>
              <p className="evidence-text">
                <strong>{evidence.suspectName}</strong> — {evidence.text}
              </p>
            </li>
          ))}
        </ul>
      )}
      <h3>Chemin de chaque joueur</h3>
      {view.playerPaths.length === 0 ? (
        <p className="empty-state">
          <IconArrowRight className="icon" />
          Aucun joueur.
        </p>
      ) : (
        <ul className="reveal-paths">
          {view.playerPaths.map((path) => (
            <li key={path.playerId} className="path-card">
              <span
                className={`monogram monogram--sm ${playerColorClass(path.playerId)}`}
                aria-hidden="true"
              >
                {initials(path.playerLabel)}
              </span>
              <span className="path-text">{formatHostPlayerPath(path)}</span>
            </li>
          ))}
        </ul>
      )}
      <h3>Accusations individuelles</h3>
      {view.accusations.length === 0 ? (
        <p className="empty-state">
          <IconScales className="icon" />
          Aucune accusation.
        </p>
      ) : (
        <ul className="reveal-accusations">
          {view.accusations.map((accusation) => {
            const verdictClass =
              accusation.status === "abstention"
                ? "abstention"
                : accusation.correct
                  ? "correct"
                  : "wrong";
            return (
              <li
                key={accusation.playerId}
                className={`accusation-card accusation-card--${verdictClass}`}
              >
                <span className="accusation-verdict-icon" aria-hidden="true">
                  {verdictClass === "correct" ? (
                    <IconCheck className="icon" />
                  ) : verdictClass === "wrong" ? (
                    <IconCross className="icon" />
                  ) : (
                    <IconMask className="icon" />
                  )}
                </span>
                <span className="accusation-text">{formatHostAccusation(accusation)}</span>
              </li>
            );
          })}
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
      <section className="card card--wide board">
        <header className="host-masthead">
          <img
            className="host-masthead-image"
            src={HERO_IMAGE}
            alt=""
            width={1280}
            height={720}
            decoding="async"
          />
          <div className="host-masthead-overlay">
            <div className="host-masthead-top">
              <img
                className="host-emblem"
                src={EMBLEM_IMAGE}
                alt=""
                width={256}
                height={256}
                decoding="async"
              />
              <div className="host-title">
                <h1>Partie</h1>
                {state !== null ? (
                  <p className="phase-pill">
                    <PhaseIcon phase={state.phase} className="icon" />
                    {PHASE_LABELS[state.phase]}
                  </p>
                ) : null}
              </div>
            </div>
            <div className="room-ticket">
              <p className="room-code">{roomCode}</p>
              <button
                type="button"
                className="secondary room-copy"
                onClick={() => {
                  void copyCode();
                }}
              >
                <IconCopy className="icon" />
                {copied ? "Code copié" : "Copier le code"}
              </button>
            </div>
          </div>
        </header>
        <div className="board-body">
          {state !== null ? (
            <dl className="details">
              <div className="detail-chip">
                <dt>Thème</dt>
                <dd>{state.themeId}</dd>
              </div>
              <div className="detail-chip">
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
                    <IconCopy className="icon" />
                    {seedCopied ? "Seed copiée" : "Copier la seed"}
                  </button>
                </dd>
              </div>
              <div className="detail-chip">
                <dt>Phase</dt>
                <dd>{PHASE_LABELS[state.phase]}</dd>
              </div>
              <div className="detail-chip">
                <dt>Joueurs connectés</dt>
                <dd>{state.connectedPlayers}</dd>
              </div>
              <div className="detail-chip">
                <dt>Manches restantes</dt>
                <dd>
                  {state.turns.remaining} / {state.turns.total}
                </dd>
              </div>
            </dl>
          ) : error === null ? (
            <p className="loading-note">
              <IconClock className="icon" />
              Connexion à la partie…
            </p>
          ) : null}
          {state !== null && state.phase === "lobby" ? (
            <div className="lobby">
              <div className="lobby-art">
                <img
                  src={JOIN_TABLE_BANNER}
                  alt=""
                  width={1200}
                  height={500}
                  loading="lazy"
                  decoding="async"
                />
                <div className="lobby-art-overlay">
                  <IconMask className="icon icon--large" />
                  <span>Les invités s'installent autour de la table.</span>
                </div>
              </div>
              <div className="lobby-actions">
                {state.connectedPlayers < MIN_CONNECTED_PLAYERS ? (
                  <p className="hint">{NOT_ENOUGH_PLAYERS_HINT}</p>
                ) : null}
                <button
                  type="button"
                  className="primary-cta"
                  disabled={!canStartGame(state) || starting}
                  onClick={startGame}
                >
                  <IconSparkles className="icon" />
                  Lancer l'enquête
                </button>
              </div>
            </div>
          ) : null}
          {state !== null ? (
            <div className="host-sections">
              {state.phase === "reveal" && reveal !== null ? (
                <HostRevealSection reveal={reveal} state={state} />
              ) : null}
              {state.phase === "investigation" ? (
                <section
                  aria-labelledby="convocation-heading"
                  className="host-section host-section--accent"
                >
                  <h2 id="convocation-heading">
                    <IconUsers className="section-icon" />
                    Convocation
                  </h2>
                  <p className="convocation-text">{formatHostConvocation(state)}</p>
                </section>
              ) : null}
              {state.phase !== "reveal" ? (
                <section aria-labelledby="role-cards-heading" className="host-section">
                  <h2 id="role-cards-heading">
                    <IconBook className="section-icon" />
                    Réserve des cartes de rôle
                  </h2>
                  <ul className="role-cards">
                    {roleCardViews.map((card) => (
                      <li key={card.family}>
                        <FamilyIcon family={card.family} className="role-card-icon" />
                        <span>
                          <strong>{card.family}</strong> — {card.creditsRemaining}{" "}
                          {card.creditsRemaining === 1 ? "crédit" : "crédits"} — {card.holderLabel}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              {state.phase !== "reveal" ? (
                <section aria-labelledby="narration-heading" className="host-section">
                  <h2 id="narration-heading">
                    <IconSparkles className="section-icon" />
                    Narration
                  </h2>
                  <div className="narration-panel">
                    <div className="narration-art">
                      <img
                        src={
                          locationImage(state.startLocationId) ??
                          locationImage("salon") ??
                          HERO_IMAGE
                        }
                        alt=""
                        width={800}
                        height={600}
                        loading="lazy"
                        decoding="async"
                      />
                    </div>
                    <div className="narration-text">
                      <p className="narration-briefing">{state.narration.briefing}</p>
                      <p className="narration-intro">{state.narration.intro}</p>
                    </div>
                  </div>
                </section>
              ) : null}
              {state.phase !== "reveal" ? (
                <section aria-labelledby="map-heading" className="host-section">
                  <h2 id="map-heading">
                    <IconPin className="section-icon" />
                    Carte des 6 lieux
                  </h2>
                  <div className="location-grid">
                    {locationViews.map((location) => {
                      const image = locationImage(location.id);
                      return (
                        <article key={location.id} className="location-card">
                          <div className="location-media">
                            {image === null ? (
                              <div
                                className="location-image location-image--fallback"
                                aria-hidden="true"
                              >
                                <IconPin className="icon icon--large" />
                              </div>
                            ) : (
                              <img
                                className="location-image"
                                src={image}
                                alt={`Illustration de ${location.name}`}
                                width={800}
                                height={600}
                                loading="lazy"
                                decoding="async"
                              />
                            )}
                            <div className="location-media-overlay">
                              <span className="location-pin" aria-hidden="true">
                                <IconPin className="icon" />
                              </span>
                              <h3>{location.name}</h3>
                            </div>
                          </div>
                          <div className="location-body">
                            <p className="location-description">{location.description}</p>
                            <div className="chip-row">
                              <span className="chip-row-label">
                                <IconArrowRight className="icon" />
                                Voisins
                              </span>
                              {location.neighbors.length === 0 ? (
                                <span className="chip chip--muted">aucun</span>
                              ) : (
                                location.neighbors.map((neighbor) => (
                                  <span key={neighbor.id} className="chip">
                                    {neighbor.name}
                                  </span>
                                ))
                              )}
                            </div>
                            {location.players.length > 0 ? (
                              <div className="chip-row">
                                <span className="chip-row-label">
                                  <IconUsers className="icon" />
                                  Avatars
                                </span>
                                {location.players.map((player) => (
                                  <span key={player.id} className="chip chip--player">
                                    <span
                                      className={`monogram monogram--xs ${playerColorClass(player.id)}`}
                                      aria-hidden="true"
                                    >
                                      {initials(player.label)}
                                    </span>
                                    {player.label}
                                    {player.connected ? "" : " (absent)"}
                                  </span>
                                ))}
                              </div>
                            ) : null}
                            {location.suspects.length > 0 ? (
                              <div className="chip-row">
                                <span className="chip-row-label">
                                  <IconMask className="icon" />
                                  Jetons suspects
                                </span>
                                {location.suspects.map((suspect) => (
                                  <span key={suspect.id} className="chip chip--suspect">
                                    <Avatar
                                      name={suspect.name}
                                      image={portraitFor(suspect.id) ?? portraitFor(suspect.name)}
                                      className="portrait-thumb portrait-thumb--xs"
                                    />
                                    {suspect.name}
                                  </span>
                                ))}
                              </div>
                            ) : null}
                            {location.discoveredPois.length > 0 ? (
                              <div className="chip-row">
                                <span className="chip-row-label">
                                  <IconSearch className="icon" />
                                  Points d'intérêt
                                </span>
                                {location.discoveredPois.map((poi) => (
                                  <span key={poi.id} className="chip">
                                    {poi.name}
                                  </span>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              ) : null}
              {state.phase !== "reveal" && state.discoveredPois.length > 0 ? (
                <section aria-labelledby="pois-heading" className="host-section">
                  <h2 id="pois-heading">
                    <IconSearch className="section-icon" />
                    Points d'intérêt découverts
                  </h2>
                  <ul className="discovered-pois">
                    {state.discoveredPois.map((poi) => (
                      <li key={poi.id}>
                        <IconPin className="list-icon" />
                        {poi.name} — {locationNames.get(poi.locationId) ?? poi.locationId}
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              {state.phase !== "reveal" && state.journal.length > 0 ? (
                <section aria-labelledby="journal-heading" className="host-section">
                  <h2 id="journal-heading">
                    <IconNotebook className="section-icon" />
                    Journal public
                  </h2>
                  <ul className="journal-list">
                    {state.journal.map((fact) => (
                      <li key={fact.id}>
                        <IconNotebook className="list-icon" />
                        Manche {fact.round} — {fact.text}
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              {state.phase !== "reveal" && friseEntries.length > 0 ? (
                <section aria-labelledby="frise-heading" className="host-section">
                  <h2 id="frise-heading">
                    <IconClock className="section-icon" />
                    Frise chronologique
                  </h2>
                  <ul className="frise-list">
                    {friseEntries.map((entry) => (
                      <li key={entry.factId}>
                        <IconClock className="list-icon" />
                        Manche {entry.round} — {entry.text}
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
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
        </div>
      </section>
    </main>
  );
}
