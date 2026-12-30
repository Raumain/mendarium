export type EvidenceKind = "PRESENCE" | "ABSENCE" | "TESTIMONY" | "DOCUMENT" | "TRACE_OBJECT";

export interface Poi {
  id: string;
  name: string;
  decoy: boolean;
}

export interface ThemeLocation {
  id: string;
  name: string;
  description: string;
  pois: Poi[];
}

export interface ThemeCharacter {
  id: string;
  name: string;
  role: string;
  voice: string;
  portrait?: string;
}

export interface EvidenceTemplate {
  id: string;
  kind: EvidenceKind;
  slots: string[];
  text: string;
  unlocks?: string;
  requires?: string;
}

export interface SecretDefinition {
  id: string;
  label: string;
  revealTemplate: string;
}

export interface MobileDefinition {
  id: string;
  label: string;
  method: string;
}

interface SuspectNarration {
  answerTemplates: Record<string, string>;
}

interface PoiNarration {
  foundText: string;
}

export interface ThemeNarration {
  briefing: string;
  intro: string;
  outro_succes: string;
  outro_echec: string;
  suspects: Record<string, SuspectNarration>;
  pois: Record<string, PoiNarration>;
}

export interface ThemePack {
  schemaVersion: number;
  contentVersion: string;
  themeId: string;
  title: string;
  subtitle: string;
  characters: ThemeCharacter[];
  locations: ThemeLocation[];
  edges: [string, string][];
  startLocationId: string;
  secrets: SecretDefinition[];
  mobiles: MobileDefinition[];
  narration: ThemeNarration;
  evidenceTemplates: EvidenceTemplate[];
}

export type ActionFamily = "Fouille" | "Interrogatoire" | "Analyse" | "Archives";

export type EvidenceRole =
  "key" | "raw_object" | "analysis" | "contradiction" | "secret_proof" | "mobile_proof";

export type EvidenceTarget =
  | { type: "poi"; poiId: string }
  | { type: "suspect"; suspectId: string; question: "confront" }
  | { type: "analysis"; itemId: string };

export interface Evidence {
  id: string;
  kind: EvidenceKind;
  templateId: string;
  text: string;
  slot: number;
  role: EvidenceRole;
  subjectSuspectId: string;
  secretOf: string | null;
  action: {
    family: ActionFamily;
    locationId: string;
    target: EvidenceTarget;
  };
  requires: string[];
  eliminates: {
    suspects: string[];
    mobiles: string[];
  };
}

export interface SuspectSecret {
  id: string;
  label: string;
  isCrime: boolean;
  revealText: string;
}

export interface InvestigationSuspect {
  id: string;
  name: string;
  role: string;
  initialLocationId: string;
  actualTimeline: string[];
  declaredAlibi: string[];
  secret: SuspectSecret;
}

export interface InvestigationPoi {
  id: string;
  name: string;
  evidenceId: string | null;
  falseLeadText: string | null;
  inMinimalResolutionSet: boolean;
  revealsInnocentSecret: boolean;
  decoy: boolean;
}

export interface InvestigationLocation {
  id: string;
  name: string;
  pois: InvestigationPoi[];
}

export interface InvestigationMobile {
  id: string;
  label: string;
}

export interface InvestigationBudget {
  totalTurns: number;
  resolutionMaxTurns: number;
  movementMarginTurns: number;
  credits: {
    Fouille: number;
    Interrogatoire: number;
    Analyse: number;
    Archives: number;
  };
  questionsPerSuspect: number;
}

export interface Investigation {
  seed: string;
  themeId: string;
  contentVersion: string;
  generatorVersion: string;
  culpritId: string;
  mobileId: string;
  method: string;
  crime: {
    locationId: string;
    startSlot: number;
    endSlot: number;
  };
  startLocationId: string;
  edges: [string, string][];
  mobiles: InvestigationMobile[];
  suspects: InvestigationSuspect[];
  locations: InvestigationLocation[];
  evidence: Evidence[];
  budget: InvestigationBudget;
}

export type RedundancyMode = "strict" | "fallback" | "none";

export interface ValidationCheck {
  id: string;
  ok: boolean;
  detail: string;
}

export interface ValidationReport {
  valid: boolean;
  checks: ValidationCheck[];
  redundancyMode: RedundancyMode;
  minimalResolutionSets: string[][];
  budgetFeasibleMinimalSets: string[][];
  deductionDepth: number;
  unlockDepth: number;
  minEliminationCosts: Record<string, number>;
  minResolutionTurns: number | null;
}

export const TOTAL_TURNS = 20;
export const RESOLUTION_MAX_TURNS = 14;
export const MOVEMENT_MARGIN_TURNS = 5;
export const QUESTIONS_PER_SUSPECT = 2;
export const CREDITS = {
  Fouille: 4,
  Interrogatoire: 5,
  Analyse: 3,
  Archives: 3,
} as const;
