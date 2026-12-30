import {
  type CreateRoomMessage,
  ERROR_MESSAGES,
  type ErrorCode,
  type ThemeSummary,
} from "@enquete/protocol";

export function buildCreateRoomMessage(themeId: string, seedInput: string): CreateRoomMessage {
  const seed = seedInput.trim();
  if (seed === "") {
    return { type: "create_room", themeId };
  }
  return { type: "create_room", themeId, seed };
}

export type RequestedThemeResolution =
  | { readonly kind: "default" }
  | { readonly kind: "known"; readonly themeId: string }
  | { readonly kind: "unknown"; readonly message: string };

export function resolveRequestedTheme(
  requestedThemeId: string | undefined,
  themes: readonly ThemeSummary[],
): RequestedThemeResolution {
  if (requestedThemeId === undefined || requestedThemeId.trim() === "") {
    return { kind: "default" };
  }
  const match = themes.find((theme) => theme.themeId === requestedThemeId);
  if (match !== undefined) {
    return { kind: "known", themeId: match.themeId };
  }
  const available = themes.map((theme) => theme.themeId).join(", ");
  return {
    kind: "unknown",
    message: `Thème inconnu : "${requestedThemeId}". Thèmes disponibles : ${available}`,
  };
}

export function isReplayUrl(themeId: string | undefined, seed: string | undefined): boolean {
  return themeId !== undefined && themeId.trim() !== "" && seed !== undefined && seed.trim() !== "";
}

export function errorText(code: ErrorCode, message?: string | undefined): string {
  if (message !== undefined && message !== "") {
    return message;
  }
  return ERROR_MESSAGES[code];
}
