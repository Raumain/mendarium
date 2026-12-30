import type {
  ActionFamily,
  ConvocationResponse,
  PrivateReading,
  PublicState,
} from "@enquete/protocol";
import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  EMBLEM_IMAGE,
  initials,
  JOIN_TABLE_BANNER,
  locationImage,
  playerColorClass,
  portraitFor,
  TAGLINE,
} from "../art";
import {
  FamilyIcon,
  IconArrowRight,
  IconBook,
  IconClock,
  IconFile,
  IconLock,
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
import { errorText } from "../new-game";
import {
  addPrivateReading,
  adjacentDestinations,
  buildActionMessage,
  buildDropRoleCardMessage,
  buildJoinRoomMessage,
  buildLockAccusationMessage,
  buildMoveMessage,
  buildPassTurnMessage,
  buildPhoneAccusationView,
  buildPhoneActionContext,
  buildPhoneConvocationView,
  buildPhoneFriseEntries,
  buildPhoneLocationViews,
  buildPhoneNotebookEntries,
  buildPhoneRoleCardViews,
  buildPhoneSuspectViews,
  buildProposeConvocationMessage,
  buildPublishReadingMessage,
  buildRespondConvocationMessage,
  buildResumePlayerMessage,
  buildTakeRoleCardMessage,
  canSubmitJoinCode,
  createRequestId,
  currentPlayerLocation,
  formatPhoneConvocationStatus,
  formatPhoneLocationRow,
  formatPhoneSuspectRow,
  isReadingPublished,
  type PhoneAccusationView,
  type PhoneActionCommand,
  type PhoneActionContextView,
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
  readonly onAction?: (action: PhoneActionCommand) => void;
  readonly lockedAccusation?: { readonly suspectId: string; readonly mobileId: string } | null;
  readonly onLockAccusation?: (suspectId: string, mobileId: string) => void;
}

function NarrativeText({ children }: { readonly children: string }) {
  return <span className="phone-narrative">{singleLineText(children)}</span>;
}

function PhoneActionButtons({
  actionContext,
  onAction,
}: {
  readonly actionContext: PhoneActionContextView;
  readonly onAction: ((action: PhoneActionCommand) => void) | undefined;
}) {
  const canFouille = actionContext.canUseFamily.Fouille && actionContext.pois.length > 0;
  const canArchives = actionContext.canUseFamily.Archives && actionContext.pois.length > 0;
  const canAnalyse = actionContext.canUseFamily.Analyse && actionContext.analyses.length > 0;
  const canInterrogate =
    actionContext.canUseFamily.Interrogatoire &&
    actionContext.suspects.some((suspect) => suspect.questionsRemaining > 0);
  if (!canFouille && !canArchives && !canAnalyse && !canInterrogate) {
    return null;
  }
  const choose = (action: PhoneActionCommand) => {
    onAction?.(action);
  };
  return (
    <>
      {canFouille ? (
        <>
          <h3>Fouille</h3>
          <ul className="phone-list phone-list--actions">
            {actionContext.pois.map((poi) => (
              <li key={`fouille-${poi.id}`} className="phone-list-line phone-list-row">
                <button
                  type="button"
                  aria-label={`Fouiller ${poi.name}`}
                  onClick={() => choose({ kind: "fouille", poiId: poi.id })}
                >
                  Fouiller — {poi.name}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {canArchives ? (
        <>
          <h3>Archives</h3>
          <ul className="phone-list phone-list--actions">
            {actionContext.pois.map((poi) => (
              <li key={`archives-${poi.id}`} className="phone-list-line phone-list-row">
                <button
                  type="button"
                  aria-label={`Consulter ${poi.name}`}
                  onClick={() => choose({ kind: "archives", poiId: poi.id })}
                >
                  Consulter — {poi.name}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {canAnalyse ? (
        <>
          <h3>Analyse</h3>
          <ul className="phone-list phone-list--actions">
            {actionContext.analyses.map((analysis) => (
              <li key={`analyse-${analysis.itemId}`} className="phone-list-line phone-list-row">
                <button
                  type="button"
                  aria-label={`Analyser ${analysis.name}`}
                  onClick={() => choose({ kind: "analyse", itemId: analysis.itemId })}
                >
                  Analyser — {analysis.name}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {canInterrogate ? (
        <>
          <h3>Interrogatoire</h3>
          {actionContext.suspects.map((suspect) => (
            <div key={`suspect-${suspect.id}`} className="phone-action-suspect">
              <p className="phone-action-label">
                {suspect.name} — questions restantes : {suspect.questionsRemaining}
              </p>
              {suspect.questionsRemaining > 0 ? (
                <ul className="phone-list phone-list--actions">
                  <li className="phone-list-line phone-list-row">
                    <button
                      type="button"
                      aria-label={`Interroger ${suspect.name} : Où étiez-vous ?`}
                      onClick={() =>
                        choose({
                          kind: "question",
                          suspectId: suspect.id,
                          question: "ou_etiez_vous",
                        })
                      }
                    >
                      {suspect.name} — Où étiez-vous ?
                    </button>
                  </li>
                  <li className="phone-list-line phone-list-row">
                    <button
                      type="button"
                      aria-label={`Interroger ${suspect.name} : Qui avez-vous vu ?`}
                      onClick={() =>
                        choose({
                          kind: "question",
                          suspectId: suspect.id,
                          question: "qui_avez_vous_vu",
                        })
                      }
                    >
                      {suspect.name} — Qui avez-vous vu ?
                    </button>
                  </li>
                  {suspect.otherSuspects.map((other) => (
                    <li
                      key={`parler-${suspect.id}-${other.id}`}
                      className="phone-list-line phone-list-row"
                    >
                      <button
                        type="button"
                        aria-label={`Interroger ${suspect.name} : Parlez-moi de ${other.name}`}
                        onClick={() =>
                          choose({
                            kind: "question",
                            suspectId: suspect.id,
                            question: "parlez_moi_de_x",
                            aboutSuspectId: other.id,
                          })
                        }
                      >
                        {suspect.name} — Parlez-moi de {other.name}
                      </button>
                    </li>
                  ))}
                  {suspect.confrontations.map((confrontation) => (
                    <li
                      key={`confrontation-${suspect.id}-${confrontation.pieceId}`}
                      className="phone-list-line phone-list-row"
                    >
                      <button
                        type="button"
                        aria-label={`Confronter ${suspect.name} à ${confrontation.pieceLabel}`}
                        onClick={() =>
                          choose({
                            kind: "confrontation",
                            suspectId: suspect.id,
                            evidenceId: confrontation.pieceId,
                          })
                        }
                      >
                        Confronté à {confrontation.pieceLabel} — {suspect.name}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="phone-muted">Plus de questions pour {suspect.name}.</p>
              )}
            </div>
          ))}
        </>
      ) : null}
    </>
  );
}

function PhoneAvatar({
  name,
  image,
  small = false,
}: {
  readonly name: string;
  readonly image: string | null;
  readonly small?: boolean | undefined;
}) {
  const className = `phone-avatar${small ? " phone-avatar--sm" : ""}`;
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

type PhoneTab = "action" | "enquete" | "carnet" | "accuser";
type EnqueteSubTab = "suspects" | "lieux" | "preuves";
type CarnetSubTab = "carnet" | "frise";

function playerLocationName(state: PublicState, playerId: string | undefined): string {
  if (playerId === undefined) {
    return "—";
  }
  const player = state.players.find((candidate) => candidate.id === playerId);
  if (player === undefined) {
    return "—";
  }
  const location = state.locations.find((candidate) => candidate.id === player.locationId);
  return location?.name ?? player.locationId;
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
  onAction,
  lockedAccusation,
  onLockAccusation,
}: PhoneSectionsProps) {
  const roleCards = buildPhoneRoleCardViews(state, playerId);
  const actionContext = buildPhoneActionContext(state, playerId);
  const suspectViews = buildPhoneSuspectViews(state);
  const locationViews = buildPhoneLocationViews(state, playerId);
  const friseEntries = buildPhoneFriseEntries(state);
  const notebookEntries = buildPhoneNotebookEntries(state, readings);
  const accusationView = buildPhoneAccusationView(state);
  const convocationView = buildPhoneConvocationView(state, playerId);
  const currentLocation = currentPlayerLocation(state, playerId);
  const currentLocationImage = currentLocation === null ? null : locationImage(currentLocation.id);
  const destinations = adjacentDestinations(state, playerId);
  const [activeTab, setActiveTab] = useState<PhoneTab>(
    state.phase === "reveal" ? "enquete" : "action",
  );
  const [enqueteSub, setEnqueteSub] = useState<EnqueteSubTab>("suspects");
  const [carnetSub, setCarnetSub] = useState<CarnetSubTab>("carnet");

  useEffect(() => {
    if (state.phase === "reveal" && (activeTab === "action" || activeTab === "accuser")) {
      setActiveTab("enquete");
    }
  }, [state.phase, activeTab]);

  const selectTab = (tab: PhoneTab) => {
    setActiveTab(tab);
    if (typeof window !== "undefined") {
      window.scrollTo(0, 0);
    }
  };

  const unpublishedCount = readings.filter(
    (reading) => !isReadingPublished(state, reading.id),
  ).length;
  const convocationAlert = convocationView?.canRespond === true;
  const lockedSuspect =
    lockedAccusation === undefined || lockedAccusation === null
      ? undefined
      : accusationView.suspects.find((suspect) => suspect.id === lockedAccusation.suspectId);
  const lockedMobile =
    lockedAccusation === undefined || lockedAccusation === null
      ? undefined
      : accusationView.mobiles.find((mobile) => mobile.id === lockedAccusation.mobileId);
  const lockedSuspectLabel = lockedSuspect?.name ?? lockedAccusation?.suspectId ?? "";
  const lockedMobileLabel = lockedMobile?.label ?? lockedAccusation?.mobileId ?? "";

  if (state.phase === "lobby") {
    return (
      <section className="phone-lobby" aria-label="Salle d'attente">
        <div className="join-hero phone-lobby-hero">
          <img
            className="join-hero-image"
            src={JOIN_TABLE_BANNER}
            alt=""
            width={1200}
            height={500}
            loading="lazy"
            decoding="async"
          />
          <div className="join-hero-overlay">
            <IconSparkles className="icon icon--large" />
            <p className="join-tagline">{TAGLINE}</p>
          </div>
        </div>
        <div className="phone-lobby-card">
          <p className="phone-lobby-waiting">
            <span className="phone-pulse" aria-hidden="true" />
            En attente du lancement de l'enquête…
          </p>
          <p className="phone-lobby-hint">L'hôte lance l'enquête depuis l'écran partagé.</p>
          <p className="phone-lobby-code">
            Code de la partie : <strong>{state.roomCode}</strong>
          </p>
        </div>
      </section>
    );
  }

  return (
    <>
      {state.phase === "reveal" ? (
        <p className="phone-reveal-banner">
          <IconSparkles className="icon" />
          Révélation en cours — regardez l'écran hôte.
        </p>
      ) : null}
      {state.phase === "investigation" ? (
        <div className="phone-tabpanel" hidden={activeTab !== "action"}>
          <section className="phone-section">
            <h2>
              <IconPin className="section-icon" />
              Action contextuelle
            </h2>
            {playerId === undefined ? (
              <p className="phone-muted">Identification du joueur…</p>
            ) : (
              <>
                {currentLocation !== null ? (
                  <div
                    className={`current-location${currentLocationImage === null ? " current-location--fallback" : ""}`}
                  >
                    {currentLocationImage === null ? null : (
                      <img
                        className="current-location-image"
                        src={currentLocationImage}
                        alt=""
                        width={800}
                        height={600}
                        loading="lazy"
                        decoding="async"
                      />
                    )}
                    <p className="current-location-label">
                      <IconPin className="icon" />
                      Lieu actuel : {currentLocation.name}
                    </p>
                  </div>
                ) : null}
                <PhoneActionButtons actionContext={actionContext} onAction={onAction} />
                {destinations.length === 0 ? (
                  <p className="phone-muted">Aucun lieu adjacent disponible.</p>
                ) : (
                  <ul className="phone-list phone-list--destinations">
                    {destinations.map((destination) => (
                      <li key={destination.id} className="phone-list-line phone-list-row">
                        <button type="button" onClick={() => onMove(destination.id)}>
                          <IconArrowRight className="icon" />
                          Aller à {destination.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <button type="button" className="secondary phone-pass" onClick={onPassTurn}>
                  Passer la manche
                </button>
              </>
            )}
          </section>
          <section className="phone-section">
            <h2>
              <IconBook className="section-icon" />
              Carte de rôle
            </h2>
            {roleCards.length === 0 ? (
              <p className="phone-muted">Aucune carte de rôle.</p>
            ) : (
              <ul className="phone-list">
                {roleCards.map((card) => (
                  <li key={card.family} className="phone-list-line phone-list-row">
                    <span className="phone-row-icon" aria-hidden="true">
                      <FamilyIcon family={card.family} className="icon" />
                    </span>
                    <span className="phone-list-text">
                      {card.family} — {card.creditsRemaining}{" "}
                      {card.creditsRemaining === 1 ? "crédit" : "crédits"} — {card.holderLabel}
                    </span>
                    {playerId !== undefined ? (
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
        </div>
      ) : null}
      <div className="phone-tabpanel" hidden={activeTab !== "enquete"}>
        <div className="phone-subtabs">
          <button
            type="button"
            className="phone-subtab"
            aria-pressed={enqueteSub === "suspects"}
            onClick={() => setEnqueteSub("suspects")}
          >
            Suspects
            <span className="phone-count">{suspectViews.length}</span>
          </button>
          <button
            type="button"
            className="phone-subtab"
            aria-pressed={enqueteSub === "lieux"}
            onClick={() => setEnqueteSub("lieux")}
          >
            Lieux
            <span className="phone-count">{locationViews.length}</span>
          </button>
          <button
            type="button"
            className="phone-subtab"
            aria-pressed={enqueteSub === "preuves"}
            onClick={() => setEnqueteSub("preuves")}
          >
            Preuves
            <span className="phone-count">{readings.length}</span>
            {unpublishedCount > 0 ? (
              <span
                className="phone-tab-badge"
                title={`${unpublishedCount} preuve(s) à verser au dossier`}
              >
                {unpublishedCount}
              </span>
            ) : null}
          </button>
        </div>
        <div className="phone-subpanel" hidden={enqueteSub !== "suspects"}>
          <section className="phone-section">
            <h2>
              <IconMask className="section-icon" />
              Suspects
            </h2>
            {suspectViews.length === 0 ? (
              <p className="phone-muted">Aucun suspect.</p>
            ) : (
              <ul className="phone-list">
                {suspectViews.map((suspect) => {
                  const row = formatPhoneSuspectRow(suspect);
                  return (
                    <li key={suspect.id} className="phone-list-line phone-list-row" title={row}>
                      <PhoneAvatar
                        name={suspect.name}
                        image={portraitFor(suspect.id) ?? portraitFor(suspect.name)}
                      />
                      <span className="phone-list-text">{row}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
        <div className="phone-subpanel" hidden={enqueteSub !== "lieux"}>
          <section className="phone-section">
            <h2>
              <IconPin className="section-icon" />
              Lieux connus
            </h2>
            {locationViews.length === 0 ? (
              <p className="phone-muted">Aucun lieu connu.</p>
            ) : (
              <ul className="phone-list">
                {locationViews.map((location) => {
                  const row = formatPhoneLocationRow(location);
                  const image = locationImage(location.id);
                  return (
                    <li key={location.id} className="phone-list-line" title={row}>
                      {image === null ? (
                        <span className="phone-place-icon" aria-hidden="true">
                          <IconPin className="icon" />
                        </span>
                      ) : (
                        <img
                          className="phone-place-thumb"
                          src={image}
                          alt=""
                          width={800}
                          height={600}
                          loading="lazy"
                          decoding="async"
                        />
                      )}
                      {row}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
        <div className="phone-subpanel" hidden={enqueteSub !== "preuves"}>
          <section className="phone-section">
            <h2>
              <IconFile className="section-icon" />
              Dossier de preuves
            </h2>
            {readings.length === 0 ? (
              <p className="phone-muted">Aucune lecture privée pour l'instant.</p>
            ) : (
              <ul className="phone-list">
                {readings.map((reading) => (
                  <li key={reading.id} className="phone-list-narrative">
                    <span className="phone-row-icon phone-row-icon--narrative" aria-hidden="true">
                      <IconFile className="icon" />
                    </span>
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
        </div>
      </div>
      <div className="phone-tabpanel" hidden={activeTab !== "carnet"}>
        <div className="phone-subtabs">
          <button
            type="button"
            className="phone-subtab"
            aria-pressed={carnetSub === "carnet"}
            onClick={() => setCarnetSub("carnet")}
          >
            Carnet
            <span className="phone-count">{notebookEntries.length}</span>
          </button>
          <button
            type="button"
            className="phone-subtab"
            aria-pressed={carnetSub === "frise"}
            onClick={() => setCarnetSub("frise")}
          >
            Frise
            <span className="phone-count">{friseEntries.length}</span>
          </button>
        </div>
        <div className="phone-subpanel" hidden={carnetSub !== "carnet"}>
          <section className="phone-section">
            <h2>
              <IconNotebook className="section-icon" />
              Carnet
            </h2>
            {notebookEntries.length === 0 ? (
              <p className="phone-muted">Aucune entrée dans le carnet pour l'instant.</p>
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
                      <span className="phone-row-icon phone-row-icon--narrative" aria-hidden="true">
                        <IconNotebook className="icon" />
                      </span>
                      <NarrativeText>{row}</NarrativeText>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>
        <div className="phone-subpanel" hidden={carnetSub !== "frise"}>
          <section className="phone-section">
            <h2>
              <IconClock className="section-icon" />
              Frise
            </h2>
            {friseEntries.length === 0 ? (
              <p className="phone-muted">Aucun événement dans la frise pour l'instant.</p>
            ) : (
              <ol className="phone-list">
                {friseEntries.map((entry) => {
                  const row = singleLineText(`Manche ${entry.round} — ${entry.text}`);
                  return (
                    <li key={entry.factId} className="phone-list-narrative">
                      <span className="phone-row-icon phone-row-icon--narrative" aria-hidden="true">
                        <IconClock className="icon" />
                      </span>
                      <NarrativeText>{row}</NarrativeText>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>
      </div>
      {state.phase === "investigation" ? (
        <div className="phone-tabpanel" hidden={activeTab !== "accuser"}>
          {accusationView !== null ? (
            <section className="phone-section phone-section--accusation">
              <h2>
                <IconScales className="section-icon" />
                Accusation
              </h2>
              <p className="accusation-note">
                <IconLock className="icon" />
                Verrouillage individuel : un suspect et un mobile, sans correction.
              </p>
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
              {lockedAccusation !== undefined && lockedAccusation !== null ? (
                <div className="phone-locked-result">
                  <p className="phone-locked-accusation">
                    <IconLock className="icon" />
                    Accusation verrouillée.
                  </p>
                  <p className="phone-locked-recap">
                    <strong>{lockedSuspectLabel}</strong>
                    <span aria-hidden="true"> — </span>
                    <MobileIcon
                      mobileId={lockedAccusation.mobileId}
                      label={lockedMobileLabel}
                      className="icon"
                    />
                    <span>{lockedMobileLabel}</span>
                  </p>
                </div>
              ) : onLockAccusation === undefined ? null : (
                <AccusationLockForm accusationView={accusationView} onLock={onLockAccusation} />
              )}
            </section>
          ) : (
            <p className="phone-muted">Aucune accusation.</p>
          )}
        </div>
      ) : null}
      <nav className="phone-tabbar" aria-label="Navigation de la partie">
        {state.phase === "investigation" ? (
          <button
            type="button"
            className="phone-tab"
            aria-pressed={activeTab === "action"}
            onClick={() => selectTab("action")}
          >
            <IconPin className="icon" />
            <span>Action</span>
          </button>
        ) : null}
        <button
          type="button"
          className="phone-tab"
          aria-pressed={activeTab === "enquete"}
          onClick={() => selectTab("enquete")}
        >
          <span className="phone-tab-iconwrap">
            <IconSearch className="icon" />
            {unpublishedCount > 0 ? (
              <span
                className="phone-tab-badge"
                title={`${unpublishedCount} preuve(s) à verser au dossier`}
              >
                {unpublishedCount}
              </span>
            ) : null}
          </span>
          <span>Enquête</span>
        </button>
        <button
          type="button"
          className="phone-tab"
          aria-pressed={activeTab === "carnet"}
          onClick={() => selectTab("carnet")}
        >
          <IconNotebook className="icon" />
          <span>Carnet</span>
        </button>
        {state.phase === "investigation" ? (
          <button
            type="button"
            className="phone-tab"
            aria-pressed={activeTab === "accuser"}
            onClick={() => selectTab("accuser")}
          >
            <span className="phone-tab-iconwrap">
              <IconScales className="icon" />
              {convocationAlert ? (
                <span className="phone-tab-badge" title="Convocation à confirmer">
                  !
                </span>
              ) : null}
            </span>
            <span>Accuser</span>
          </button>
        ) : null}
      </nav>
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
    connection.send(buildMoveMessage(createRequestId(), destinationId));
  };

  const passTurn = () => {
    const connection = connectionRef.current;
    if (connection === null) {
      return;
    }
    setError(null);
    connection.send(buildPassTurnMessage(createRequestId()));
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

  const submitAction = (action: PhoneActionCommand) => {
    const connection = connectionRef.current;
    if (connection === null) {
      return;
    }
    setError(null);
    connection.send(buildActionMessage(createRequestId(), action));
  };

  const playerId = session?.playerId;

  return (
    <main className="page page--phone">
      <section className="card phone-card">
        <header className="phone-header">
          <div className="phone-brand-row">
            <div className="phone-brand">
              <img
                className="phone-emblem"
                src={EMBLEM_IMAGE}
                alt=""
                width={256}
                height={256}
                decoding="async"
              />
              <h1>Mendarium</h1>
            </div>
            {state !== null ? <p className="room-code room-code--pill">{state.roomCode}</p> : null}
          </div>
          {state !== null ? (
            <dl className="details details--phone phone-status">
              <div className="detail-chip">
                <dt>Phase</dt>
                <dd>
                  <span className="phase-pill">
                    <PhaseIcon phase={state.phase} className="icon" />
                    {PHASE_LABELS[state.phase]}
                  </span>
                </dd>
              </div>
              {state.phase === "lobby" ? (
                <div className="detail-chip">
                  <dt>
                    <IconUsers className="icon" />
                    Joueurs connectés
                  </dt>
                  <dd>{state.connectedPlayers}</dd>
                </div>
              ) : (
                <>
                  <div className="detail-chip">
                    <dt>
                      <IconClock className="icon" />
                      Manches
                    </dt>
                    <dd>
                      {state.turns.remaining} / {state.turns.total}
                    </dd>
                  </div>
                  {state.phase === "investigation" ? (
                    <div className="detail-chip">
                      <dt>
                        <IconPin className="icon" />
                        Lieu
                      </dt>
                      <dd>{playerLocationName(state, playerId)}</dd>
                    </div>
                  ) : null}
                </>
              )}
            </dl>
          ) : null}
        </header>
        {state !== null ? (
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
            onAction={submitAction}
            lockedAccusation={lockedAccusation}
            onLockAccusation={lockAccusation}
          />
        ) : session !== null ? (
          <p className="loading-note">
            <IconClock className="icon" />
            Connexion à la partie {session.roomCode}…
          </p>
        ) : (
          <>
            <div className="join-hero">
              <img
                className="join-hero-image"
                src={JOIN_TABLE_BANNER}
                alt=""
                width={1200}
                height={500}
                decoding="async"
              />
              <div className="join-hero-overlay">
                <IconSparkles className="icon icon--large" />
                <p className="join-tagline">{TAGLINE}</p>
              </div>
            </div>
            <p className="join-intro">Rejoins une partie avec le code affiché sur l'écran hôte.</p>
          </>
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
