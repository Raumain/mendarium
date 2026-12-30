import type { ActionFamily, PublicState, RevealEvidenceRole } from "@enquete/protocol";
import type { ReactNode } from "react";
import { familyKey, mobileKey } from "./art";

interface IconProps {
  readonly className?: string | undefined;
}

function Icon({ className, children }: IconProps & { readonly children: ReactNode }) {
  return (
    <svg
      className={className}
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function IconSearch({ className }: IconProps) {
  return (
    <Icon className={className}>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5" />
    </Icon>
  );
}

function IconChat({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M5 4h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-5l-4 3v-3H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" />
      <path d="M8 8h6M8 11h4" />
    </Icon>
  );
}

function IconFlask({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M9 3h6M10 3v5.5L5.2 18a2 2 0 0 0 1.8 3h10a2 2 0 0 0 1.8-3L14 8.5V3" />
      <path d="M7.5 15h9" />
    </Icon>
  );
}

function IconArchive({ className }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="3" y="4" width="18" height="4" rx="1" />
      <path d="M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8" />
      <path d="M10 12h4" />
    </Icon>
  );
}

function IconManor({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M3 11 12 4l9 7" />
      <path d="M5 10v10h14V10" />
      <path d="M10 20v-6h4v6" />
    </Icon>
  );
}

function IconNote({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M9 18V5l10-2v13" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle cx="16.5" cy="16" r="2.5" />
    </Icon>
  );
}

function IconEnvelope({ className }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3.5 7 8.5 6 8.5-6" />
    </Icon>
  );
}

function IconCube({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M12 3 20 7.5v9L12 21l-8-4.5v-9L12 3Z" />
      <path d="M12 12 20 7.5M12 12v9M12 12 4 7.5" />
    </Icon>
  );
}

function IconAlert({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M12 3 2.5 20h19L12 3Z" />
      <path d="M12 9v5M12 17h.01" />
    </Icon>
  );
}

function IconSeal({ className }: IconProps) {
  return (
    <Icon className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m12 7.5 1.4 2.9 3.1.4-2.3 2.2.6 3.1L12 14.6l-2.8 1.5.6-3.1-2.3-2.2 3.1-.4L12 7.5Z" />
    </Icon>
  );
}

function IconTarget({ className }: IconProps) {
  return (
    <Icon className={className}>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="3.5" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
    </Icon>
  );
}

export function IconUsers({ className }: IconProps) {
  return (
    <Icon className={className}>
      <circle cx="9" cy="7.5" r="3.2" />
      <path d="M3 20v-1.2a4.2 4.2 0 0 1 4.2-4.2h3.6a4.2 4.2 0 0 1 4.2 4.2V20" />
      <path d="M16 4.5a3.2 3.2 0 0 1 0 6M18 14.8a4 4 0 0 1 3 3.9V20" />
    </Icon>
  );
}

export function IconPin({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11Z" />
      <circle cx="12" cy="10" r="2.5" />
    </Icon>
  );
}

export function IconKey({ className }: IconProps) {
  return (
    <Icon className={className}>
      <circle cx="7.5" cy="15.5" r="4.5" />
      <path d="m10.8 12.2 8.7-8.7M16 7l2.5 2.5M19.2 3.8 21 5.6" />
    </Icon>
  );
}

export function IconBook({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M12 6c-2.5-1.8-5.5-2-8-1.5v13c2.5-.5 5.5-.3 8 1.5 2.5-1.8 5.5-2 8-1.5v-13c-2.5-.5-5.5-.3-8 1.5Z" />
      <path d="M12 6v13" />
    </Icon>
  );
}

export function IconFile({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" />
      <path d="M14 3v5h5" />
      <path d="M9 13h6M9 17h4" />
    </Icon>
  );
}

export function IconNotebook({ className }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <path d="M9 3v18" />
      <path d="M12 8h4M12 12h4" />
    </Icon>
  );
}

export function IconClock({ className }: IconProps) {
  return (
    <Icon className={className}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </Icon>
  );
}

export function IconScales({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M12 3v18" />
      <path d="M8 21h8" />
      <path d="M5 7h14" />
      <path d="M5 7 2 13a3.5 3.5 0 0 0 6 0L5 7Z" />
      <path d="M19 7l-3 6a3.5 3.5 0 0 0 6 0l-3-6Z" />
    </Icon>
  );
}

export function IconSparkles({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M12 3.5 13.8 9l5.5 1.8-5.5 1.8L12 18.2l-1.8-5.6L4.7 10.8 10.2 9 12 3.5Z" />
      <path d="m18.5 15.5.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z" />
    </Icon>
  );
}

export function IconCheck({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="m4.5 12.5 5 5 10-11" />
    </Icon>
  );
}

export function IconCross({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="m6 6 12 12M18 6 6 18" />
    </Icon>
  );
}

export function IconLock({ className }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="5" y="10" width="14" height="10" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </Icon>
  );
}

export function IconMask({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M5 4h14v7a7 7 0 0 1-14 0V4Z" />
      <path d="M9 10h.01M15 10h.01" />
      <path d="M9 14.5a4.5 4.5 0 0 0 6 0" />
    </Icon>
  );
}

export function IconCopy({ className }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
    </Icon>
  );
}

export function IconArrowRight({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M4 12h15M13 6l6 6-6 6" />
    </Icon>
  );
}

export function PhaseIcon({
  phase,
  className,
}: IconProps & { readonly phase: PublicState["phase"] }) {
  if (phase === "lobby") {
    return <IconUsers className={className} />;
  }
  if (phase === "investigation") {
    return <IconSearch className={className} />;
  }
  return <IconSparkles className={className} />;
}

export function FamilyIcon({ family, className }: IconProps & { readonly family: ActionFamily }) {
  const key = familyKey(family);
  if (key === "fouille") {
    return <IconSearch className={className} />;
  }
  if (key === "interrogatoire") {
    return <IconChat className={className} />;
  }
  if (key === "analyse") {
    return <IconFlask className={className} />;
  }
  return <IconArchive className={className} />;
}

export function MobileIcon({
  mobileId,
  label,
  className,
}: IconProps & { readonly mobileId: string; readonly label: string }) {
  const key = mobileKey(mobileId, label);
  if (key === "heritage") {
    return <IconManor className={className} />;
  }
  if (key === "jalousie") {
    return <IconNote className={className} />;
  }
  if (key === "rancoeur") {
    return <IconEnvelope className={className} />;
  }
  if (key === "silence") {
    return <IconClock className={className} />;
  }
  return <IconMask className={className} />;
}

export function EvidenceIcon({
  role,
  className,
}: IconProps & { readonly role: RevealEvidenceRole }) {
  switch (role) {
    case "key":
      return <IconKey className={className} />;
    case "raw_object":
      return <IconCube className={className} />;
    case "analysis":
      return <IconFlask className={className} />;
    case "contradiction":
      return <IconAlert className={className} />;
    case "secret_proof":
      return <IconSeal className={className} />;
    case "mobile_proof":
      return <IconTarget className={className} />;
  }
}
