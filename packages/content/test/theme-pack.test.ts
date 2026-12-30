import { describe, expect, test } from "bun:test";
import { generateInvestigation, validateInvestigation } from "../../engine/src/index";
import {
  containsExcludedLexicon,
  EVIDENCE_KINDS,
  EXCLUDED_LEXICON,
  getTheme,
  QUESTION_FAMILIES,
  TEMPLATE_VARIABLES,
  type ThemePack,
  ThemePackValidationError,
  themes,
  validateThemePack,
} from "../src/index";
import manoirJson from "../src/theme/manoir.json" with { type: "json" };

function first<T>(items: readonly T[]): T {
  const item = items[0];
  if (item === undefined) {
    throw new Error("élément attendu manquant");
  }
  return item;
}

function clonePack(): ThemePack {
  return structuredClone(validateThemePack(manoirJson));
}

function expectRejection(mutate: (pack: ThemePack) => void): ThemePackValidationError {
  const pack = clonePack();
  mutate(pack);
  let caught: unknown;
  try {
    validateThemePack(pack);
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(ThemePackValidationError);
  if (!(caught instanceof ThemePackValidationError)) {
    throw new Error("le pack muté aurait dû être rejeté");
  }
  return caught;
}

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

function escapeForRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasBoundedTerm(normalizedText: string, term: string): boolean {
  const normalizedTerm = normalizeText(term);
  if (normalizedTerm.length === 0) {
    return false;
  }
  return new RegExp(
    `(?<![\\p{L}\\p{N}])${escapeForRegExp(normalizedTerm)}(?![\\p{L}\\p{N}])`,
    "u",
  ).test(normalizedText);
}

function extractMarkers(text: string): string[] {
  return [...text.matchAll(/\{([^{}]*)\}/g)].map((match) => match[1] ?? "");
}

function renderTemplate(
  template: string,
  values: { suspect: string; lieu: string; creneau: string; objet: string },
): string {
  return template
    .split("{suspect}")
    .join(values.suspect)
    .split("{lieu}")
    .join(values.lieu)
    .split("{creneau}")
    .join(values.creneau)
    .split("{objet}")
    .join(values.objet);
}

function findForbiddenLocationPrepositions(
  text: string,
  locationNames: readonly string[],
): string[] {
  const normalized = normalizeText(text);
  const locationAlternation = locationNames
    .map((name) => escapeForRegExp(normalizeText(name)))
    .join("|");
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}])(?:pres de|a|au|dans|vers|de)\\s+(?:(?:le|la|les|l')\\s*)?(?:${locationAlternation})(?![\\p{L}\\p{N}])`,
    "gu",
  );
  return [...normalized.matchAll(pattern)].map((match) => match[0]);
}

function findAvoirVuSecretLabels(text: string, secretLabels: readonly string[]): string[] {
  const normalized = normalizeText(text);
  const found: string[] = [];
  for (const label of secretLabels) {
    const normalizedLabel = normalizeText(label);
    if (normalizedLabel.length === 0) {
      continue;
    }
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}])avoir\\s+vu\\s+${escapeForRegExp(normalizedLabel)}(?![\\p{L}\\p{N}])`,
      "u",
    );
    if (pattern.test(normalized)) {
      found.push(label);
    }
  }
  return found;
}

function findFaultyElisions(text: string): string[] {
  const normalized = normalizeText(text);
  return [...normalized.matchAll(/(?<![\p{L}\p{N}])de\s+[aeiouyœ]/gu)].map((match) => match[0]);
}

function buildRenderedTexts(pack: ThemePack): string[] {
  const characterNames = pack.characters.map((character) => character.name);
  const locationNames = pack.locations.map((location) => location.name);
  const objets = [
    ...pack.secrets.map((secret) => secret.label),
    ...pack.mobiles.map((mobile) => mobile.label),
  ];
  const creneaux = ["0", "1", "2", "3", "4"];
  const firstLocation = first(locationNames);
  const firstObjet = first(objets);
  const rendered: string[] = [];
  for (const template of pack.evidenceTemplates) {
    for (const suspect of characterNames) {
      for (const lieu of locationNames) {
        for (const creneau of creneaux) {
          for (const objet of objets) {
            rendered.push(renderTemplate(template.text, { suspect, lieu, creneau, objet }));
          }
        }
      }
    }
  }
  for (const character of pack.characters) {
    const narration = pack.narration.suspects[character.id];
    if (narration === undefined) {
      continue;
    }
    for (const family of QUESTION_FAMILIES) {
      const template = narration.answerTemplates[family] ?? "";
      for (const suspect of characterNames) {
        for (const lieu of locationNames) {
          for (const creneau of creneaux) {
            for (const objet of objets) {
              rendered.push(renderTemplate(template, { suspect, lieu, creneau, objet }));
            }
          }
        }
      }
    }
  }
  for (const secret of pack.secrets) {
    for (const suspect of characterNames) {
      rendered.push(
        renderTemplate(secret.revealTemplate, {
          suspect,
          lieu: firstLocation,
          creneau: "0",
          objet: firstObjet,
        }),
      );
    }
  }
  return rendered;
}

function collectStrings(value: unknown, output: string[]): void {
  if (typeof value === "string") {
    output.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectStrings(item, output);
    }
    return;
  }
  if (typeof value === "object" && value !== null) {
    for (const child of Object.values(value)) {
      collectStrings(child, output);
    }
  }
}

function distancesFromStart(pack: ThemePack): Map<string, number> {
  const adjacency = new Map<string, Set<string>>();
  for (const location of pack.locations) {
    adjacency.set(location.id, new Set());
  }
  for (const [left, right] of pack.edges) {
    adjacency.get(left)?.add(right);
    adjacency.get(right)?.add(left);
  }
  const distances = new Map<string, number>();
  distances.set(pack.startLocationId, 0);
  const queue = [pack.startLocationId];
  let head = 0;
  while (head < queue.length) {
    const current = queue[head];
    head += 1;
    if (current === undefined) {
      continue;
    }
    const distance = distances.get(current) ?? 0;
    for (const neighbor of adjacency.get(current) ?? []) {
      if (!distances.has(neighbor)) {
        distances.set(neighbor, distance + 1);
        queue.push(neighbor);
      }
    }
  }
  return distances;
}

describe("pack embarqué mendarium-manoir", () => {
  test("expose un pack v1 complet avec 8 personnages et 6 lieux", () => {
    expect(themes.length).toBe(1);
    const pack = first(themes);
    expect(pack.themeId).toBe("mendarium-manoir");
    expect(pack.schemaVersion).toBe(1);
    expect(pack.contentVersion).toBe("1.0.0");
    expect(pack.characters.length).toBe(8);
    expect(pack.locations.length).toBe(6);
    expect(pack.narration.briefing.length).toBeGreaterThan(0);
    expect(pack.narration.intro.length).toBeGreaterThan(0);
    expect(pack.narration.outro_succes.length).toBeGreaterThan(0);
    expect(pack.narration.outro_echec.length).toBeGreaterThan(0);
    for (const location of pack.locations) {
      expect(location.description.length).toBeGreaterThan(0);
      expect(location.pois.length).toBe(3);
      let hasDecoy = false;
      for (const poi of location.pois) {
        expect(typeof poi.decoy).toBe("boolean");
        if (poi.decoy) {
          hasDecoy = true;
        }
      }
      expect(hasDecoy).toBe(true);
    }
    expect(Object.keys(pack.narration.suspects).sort()).toEqual(
      pack.characters.map((character) => character.id).sort(),
    );
    const poiIds: string[] = [];
    for (const location of pack.locations) {
      for (const poi of location.pois) {
        poiIds.push(poi.id);
      }
    }
    expect(Object.keys(pack.narration.pois).sort()).toEqual(poiIds.sort());
    const secretIds = pack.secrets.map((secret) => secret.id);
    expect(secretIds).toContain("bibelot");
    expect(secretIds).toContain("echange-tomates");
    expect(secretIds).not.toContain("vol");
    expect(secretIds).not.toContain("trafic");
    expect(pack.secrets.find((secret) => secret.id === "bibelot")?.label).toBe(
      "un bibelot déplacé sans le dire",
    );
    expect(pack.secrets.find((secret) => secret.id === "echange-tomates")?.label).toBe(
      "un échange secret de plants de tomates",
    );
  });

  test("graphe connexe, sans doublon, chaque lieu à 2 sauts maximum du départ", () => {
    const pack = first(themes);
    expect(pack.startLocationId).toBe("salon");
    const edgeKeys = new Set<string>();
    for (const [left, right] of pack.edges) {
      expect(left).not.toBe(right);
      const key = left < right ? `${left}\u0000${right}` : `${right}\u0000${left}`;
      expect(edgeKeys.has(key)).toBe(false);
      edgeKeys.add(key);
    }
    const distances = distancesFromStart(pack);
    for (const location of pack.locations) {
      const distance = distances.get(location.id);
      expect(distance).toBeDefined();
      expect(distance ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(2);
    }
  });

  test("les 8 personnages x 4 gabarits contiennent des variables et aucun nom en dur", () => {
    const pack = first(themes);
    expect(pack.characters.length).toBe(8);
    const allowedMarkers = new Set<string>(TEMPLATE_VARIABLES);
    const characterNames = pack.characters.map((character) => character.name);
    const locationNames = pack.locations.map((location) => location.name);
    let templateCount = 0;
    for (const character of pack.characters) {
      const narration = pack.narration.suspects[character.id];
      expect(narration).toBeDefined();
      if (narration === undefined) {
        continue;
      }
      for (const family of QUESTION_FAMILIES) {
        const answer = narration.answerTemplates[family] ?? "";
        expect(answer.length).toBeGreaterThan(0);
        const markers = extractMarkers(answer);
        expect(markers.some((marker) => allowedMarkers.has(marker))).toBe(true);
        const stripped = normalizeText(answer.replace(/\{[^{}]*\}/g, " "));
        for (const name of characterNames) {
          expect(hasBoundedTerm(stripped, name)).toBe(false);
        }
        for (const name of locationNames) {
          expect(hasBoundedTerm(stripped, name)).toBe(false);
        }
        templateCount += 1;
      }
    }
    expect(templateCount).toBe(32);
  });

  test("couvre les 5 types de preuves et des gabarits conformes", () => {
    const pack = first(themes);
    const kinds = pack.evidenceTemplates.map((template) => template.kind).sort();
    expect(kinds).toEqual([...EVIDENCE_KINDS].sort());
    for (const template of pack.evidenceTemplates) {
      expect(template.text.length).toBeGreaterThan(0);
      expect(template.slots.length).toBeGreaterThan(0);
    }
    for (const character of pack.characters) {
      const narration = pack.narration.suspects[character.id];
      expect(narration).toBeDefined();
      if (narration === undefined) {
        continue;
      }
      expect(Object.keys(narration.answerTemplates).sort()).toEqual([...QUESTION_FAMILIES].sort());
      for (const family of QUESTION_FAMILIES) {
        expect((narration.answerTemplates[family] ?? "").length).toBeGreaterThan(0);
      }
    }
  });
});

describe("validateThemePack — pack valide et mutations invalides", () => {
  test("accepte le JSON du manoir chargé", () => {
    const validated = validateThemePack(manoirJson);
    expect(validated.themeId).toBe("mendarium-manoir");
    expect(validated.locations.length).toBe(6);
  });

  test("rejette un schemaVersion différent de 1", () => {
    const error = expectRejection((pack) => {
      pack.schemaVersion = 2;
    });
    expect(error.issues.some((issue) => issue.includes("schemaVersion"))).toBe(true);
  });

  test("rejette un contentVersion non semver", () => {
    expectRejection((pack) => {
      pack.contentVersion = "1.0";
    });
  });

  test("rejette un contentVersion avec zéro initial", () => {
    const error = expectRejection((pack) => {
      pack.contentVersion = "01.0.0";
    });
    expect(error.issues.some((issue) => issue.includes("contentVersion"))).toBe(true);
  });

  test("rejette 7 personnages", () => {
    expectRejection((pack) => {
      pack.characters.pop();
    });
  });

  test("rejette 5 lieux", () => {
    expectRejection((pack) => {
      pack.locations.pop();
    });
  });

  test("rejette une arête en double inversée", () => {
    expectRejection((pack) => {
      pack.edges.push(["bibliotheque", "salon"]);
    });
  });

  test("rejette une boucle", () => {
    expectRejection((pack) => {
      pack.edges.push(["salon", "salon"]);
    });
  });

  test("rejette un graphe déconnecté", () => {
    expectRejection((pack) => {
      pack.edges = pack.edges.filter(([left, right]) => !(left === "bureau" && right === "jardin"));
    });
  });

  test("rejette un lieu à 3 sauts du départ", () => {
    expectRejection((pack) => {
      pack.edges = [
        ["salon", "bibliotheque"],
        ["salon", "cuisine"],
        ["cuisine", "bureau"],
        ["bureau", "jardin"],
        ["bibliotheque", "cave"],
      ];
    });
  });

  test("rejette un type de preuve inconnu", () => {
    const error = expectRejection((pack) => {
      const template: { kind: string } = first(pack.evidenceTemplates);
      template.kind = "GORE";
    });
    expect(error.issues.some((issue) => issue.includes("kind"))).toBe(true);
  });

  test("rejette une variable de gabarit inconnue dans une preuve", () => {
    const error = expectRejection((pack) => {
      const template = first(pack.evidenceTemplates);
      template.text = "Un indice oublié près de {arme}.";
    });
    expect(error.issues.some((issue) => issue.includes("{arme}"))).toBe(true);
  });

  test("rejette une variable de gabarit inconnue dans la narration", () => {
    expectRejection((pack) => {
      pack.narration.briefing = "Un indice oublié près de {arme}.";
    });
  });

  test("rejette une accolade de gabarit non fermée", () => {
    const error = expectRejection((pack) => {
      pack.narration.briefing = "Un indice oublié près de {arme.";
    });
    expect(error.issues.some((issue) => issue.includes("accolade"))).toBe(true);
  });

  test("rejette une accolade de gabarit fermante orpheline", () => {
    const error = expectRejection((pack) => {
      pack.narration.briefing = "Un indice oublié près de arme}.";
    });
    expect(error.issues.some((issue) => issue.includes("accolade"))).toBe(true);
  });

  test("rejette un answerTemplate sans variable", () => {
    const error = expectRejection((pack) => {
      const suspectId = first(pack.characters).id;
      const narration = pack.narration.suspects[suspectId];
      if (narration === undefined) {
        throw new Error("narration de suspect introuvable");
      }
      narration.answerTemplates.ou_etiez_vous =
        "J'étais dans une pièce du manoir, comme tout le monde.";
    });
    expect(error.issues.some((issue) => issue.includes("marqueur"))).toBe(true);
  });

  test("rejette un nom de personnage en dur dans un answerTemplate", () => {
    const error = expectRejection((pack) => {
      const suspectId = first(pack.characters).id;
      const narration = pack.narration.suspects[suspectId];
      if (narration === undefined) {
        throw new Error("narration de suspect introuvable");
      }
      narration.answerTemplates.qui_avez_vous_vu =
        "J'ai aperçu Fabien près de {lieu} au créneau {creneau}.";
    });
    expect(error.issues.some((issue) => issue.includes("personnage en dur"))).toBe(true);
  });

  test("rejette un nom de lieu en dur dans un answerTemplate", () => {
    const error = expectRejection((pack) => {
      const suspectId = first(pack.characters).id;
      const narration = pack.narration.suspects[suspectId];
      if (narration === undefined) {
        throw new Error("narration de suspect introuvable");
      }
      narration.answerTemplates.ou_etiez_vous = "J'étais dans le Salon au créneau {creneau}.";
    });
    expect(error.issues.some((issue) => issue.includes("lieu en dur"))).toBe(true);
  });

  test("rejette un nom de personnage en dur dans un evidenceTemplate", () => {
    const error = expectRejection((pack) => {
      const template = first(pack.evidenceTemplates);
      template.text = "Fabien était bien sur place — lieu : {lieu}, créneau {creneau}.";
    });
    expect(error.issues.some((issue) => issue.includes("personnage en dur"))).toBe(true);
  });

  test("rejette un nom de lieu en dur dans un evidenceTemplate", () => {
    const error = expectRejection((pack) => {
      const template = first(pack.evidenceTemplates);
      template.text = "{suspect} était bien sur place — lieu : Salon, créneau {creneau}.";
    });
    expect(error.issues.some((issue) => issue.includes("lieu en dur"))).toBe(true);
  });

  test("rejette un nom de personnage en dur dans un revealTemplate", () => {
    const error = expectRejection((pack) => {
      const secret = first(pack.secrets);
      secret.revealTemplate = "{suspect} avoue avoir échangé des lettres avec Fabien en cachette.";
    });
    expect(error.issues.some((issue) => issue.includes("personnage en dur"))).toBe(true);
  });

  test("rejette un nom de lieu en dur dans un revealTemplate", () => {
    const error = expectRejection((pack) => {
      const secret = first(pack.secrets);
      secret.revealTemplate = "{suspect} avoue avoir déplacé un bibelot — Salon.";
    });
    expect(error.issues.some((issue) => issue.includes("lieu en dur"))).toBe(true);
  });

  test("rejette un nom de personnage en dur dans le briefing", () => {
    const error = expectRejection((pack) => {
      pack.narration.briefing = "Amélie mène l'enquête ce soir au manoir.";
    });
    expect(error.issues.some((issue) => issue.includes("personnage en dur"))).toBe(true);
  });

  test("rejette un nom de lieu en dur dans l'intro", () => {
    const error = expectRejection((pack) => {
      pack.narration.intro = "Installez-vous au Salon avant de commencer.";
    });
    expect(error.issues.some((issue) => issue.includes("lieu en dur"))).toBe(true);
  });

  test("rejette un nom de personnage en dur dans l'outro de succès", () => {
    const error = expectRejection((pack) => {
      pack.narration.outro_succes = "Bravo ! Fabien avait tout avoué.";
    });
    expect(error.issues.some((issue) => issue.includes("personnage en dur"))).toBe(true);
  });

  test("rejette un nom de lieu en dur dans l'outro d'échec", () => {
    const error = expectRejection((pack) => {
      pack.narration.outro_echec = "Le mystère reste entier dans la Cuisine.";
    });
    expect(error.issues.some((issue) => issue.includes("lieu en dur"))).toBe(true);
  });

  test("rejette un nom de personnage en dur dans la description d'un lieu", () => {
    const error = expectRejection((pack) => {
      const location = first(pack.locations);
      location.description = "Amélie a laissé son écharpe près de la cheminée.";
    });
    expect(error.issues.some((issue) => issue.includes("personnage en dur"))).toBe(true);
  });

  test("rejette un nom de lieu en dur dans un foundText", () => {
    const error = expectRejection((pack) => {
      const poiId = first(first(pack.locations).pois).id;
      const narration = pack.narration.pois[poiId];
      if (narration === undefined) {
        throw new Error("narration de POI introuvable");
      }
      narration.foundText = "Un billet indique un rendez-vous à la Bibliothèque.";
    });
    expect(error.issues.some((issue) => issue.includes("lieu en dur"))).toBe(true);
  });

  test("rejette un nom de personnage en dur dans un libellé de secret", () => {
    const error = expectRejection((pack) => {
      const secret = first(pack.secrets);
      secret.label = "une lettre échangée avec Fabien";
    });
    expect(error.issues.some((issue) => issue.includes("personnage en dur"))).toBe(true);
  });

  test("rejette un nom de lieu en dur dans un libellé de mobile", () => {
    const error = expectRejection((pack) => {
      const mobile = first(pack.mobiles);
      mobile.label = "Hériter du manoir après la soirée au Jardin";
    });
    expect(error.issues.some((issue) => issue.includes("lieu en dur"))).toBe(true);
  });

  test("rejette un nom de personnage en dur dans une méthode de mobile", () => {
    const error = expectRejection((pack) => {
      const mobile = first(pack.mobiles);
      mobile.method = "un cadeau offert par Élise";
    });
    expect(error.issues.some((issue) => issue.includes("personnage en dur"))).toBe(true);
  });

  test("rejette un revealTemplate sans {suspect}", () => {
    const error = expectRejection((pack) => {
      const secret = first(pack.secrets);
      secret.revealTemplate = "La vérité éclate au grand jour.";
    });
    expect(error.issues.some((issue) => issue.includes("{suspect}"))).toBe(true);
  });

  test("rejette un slot inconnu", () => {
    expectRejection((pack) => {
      const template = first(pack.evidenceTemplates);
      template.slots = ["arme"];
      template.text = "Un indice sans variable.";
    });
  });

  test("rejette des slots ne couvrant pas les variables du texte", () => {
    expectRejection((pack) => {
      const template = first(pack.evidenceTemplates);
      template.slots = ["suspect"];
    });
  });

  test("rejette un POI decoy non booléen", () => {
    expectRejection((pack) => {
      const poi: { decoy: unknown } = first(first(pack.locations).pois);
      poi.decoy = "non";
    });
  });

  test("rejette une narration de suspect manquante", () => {
    expectRejection((pack) => {
      delete pack.narration.suspects[first(pack.characters).id];
    });
  });

  test("rejette une narration de POI manquante", () => {
    expectRejection((pack) => {
      delete pack.narration.pois[first(first(pack.locations).pois).id];
    });
  });

  test("rejette une famille de question manquante", () => {
    expectRejection((pack) => {
      const suspectId = first(pack.characters).id;
      const narration = pack.narration.suspects[suspectId];
      if (narration === undefined) {
        throw new Error("narration de suspect introuvable");
      }
      delete narration.answerTemplates.ou_etiez_vous;
    });
  });

  test("rejette un terme du lexique exclu dans un texte", () => {
    const error = expectRejection((pack) => {
      pack.narration.briefing = "Un cadavre repose dans le salon.";
    });
    expect(error.issues.some((issue) => issue.includes("lexique"))).toBe(true);
  });

  test("rejette un nombre flottant", () => {
    const error = expectRejection((pack) => {
      (pack as unknown as Record<string, unknown>).draftVersion = 1.5;
    });
    expect(error.issues.some((issue) => issue.includes("entier"))).toBe(true);
  });
});

describe("lexique exclu et accès aux thèmes", () => {
  test("le JSON brut et les chaînes du pack sont exempts du lexique exclu", async () => {
    const rawText = await Bun.file(
      new URL("../src/theme/manoir.json", import.meta.url).pathname,
    ).text();
    expect(containsExcludedLexicon(rawText)).toBe(false);
    const normalizedRaw = normalizeText(rawText);
    for (const term of EXCLUDED_LEXICON) {
      expect(normalizedRaw.includes(normalizeText(term))).toBe(false);
    }
    const strings: string[] = [];
    collectStrings(manoirJson, strings);
    for (const text of strings) {
      expect(containsExcludedLexicon(text)).toBe(false);
    }
    const pack = validateThemePack(manoirJson);
    const packStrings: string[] = [];
    collectStrings(pack, packStrings);
    for (const text of packStrings) {
      expect(containsExcludedLexicon(text)).toBe(false);
    }
  });

  test("getTheme retourne le manoir et signale un thème inconnu", () => {
    const pack = getTheme("mendarium-manoir");
    expect(pack.themeId).toBe("mendarium-manoir");
    expect(() => getTheme("inconnu")).toThrow(/mendarium-manoir/);
  });

  test("le pack validé est accepté par le moteur", () => {
    const pack = getTheme("mendarium-manoir");
    const investigation = generateInvestigation("mendarium", pack);
    expect(validateInvestigation(investigation).valid).toBe(true);
    expect(investigation.themeId).toBe("mendarium-manoir");
  });
});

describe("non-régression du texte rendu", () => {
  test("chaque revealTemplate contient {suspect}", () => {
    const pack = getTheme("mendarium-manoir");
    for (const secret of pack.secrets) {
      expect(extractMarkers(secret.revealTemplate)).toContain("suspect");
    }
  });

  test("les textes de preuves n'ont pas de préposition ambiguë ni « avoir vu » absurde", () => {
    const pack = getTheme("mendarium-manoir");
    const locationNames = pack.locations.map((location) => location.name);
    const secretLabels = pack.secrets.map((secret) => secret.label);
    const investigation = generateInvestigation("mendarium", pack);
    for (const evidence of investigation.evidence) {
      expect(findForbiddenLocationPrepositions(evidence.text, locationNames)).toEqual([]);
      expect(findAvoirVuSecretLabels(evidence.text, secretLabels)).toEqual([]);
      expect(normalizeText(evidence.text)).not.toContain("avoir vu");
    }
  });

  test("tous les gabarits rendus sont exempts d'élisions, prépositions, voir et marqueurs résiduels", () => {
    const pack = getTheme("mendarium-manoir");
    const locationNames = pack.locations.map((location) => location.name);
    const secretLabels = pack.secrets.map((secret) => secret.label);
    const renderedTexts = buildRenderedTexts(pack);
    expect(renderedTexts.length).toBeGreaterThan(0);
    const faultyElisions: string[] = [];
    const faultyPrepositions: string[] = [];
    const avoirVuLabels: string[] = [];
    const residualMarkers: string[] = [];
    for (const text of renderedTexts) {
      faultyElisions.push(...findFaultyElisions(text));
      faultyPrepositions.push(...findForbiddenLocationPrepositions(text, locationNames));
      avoirVuLabels.push(...findAvoirVuSecretLabels(text, secretLabels));
      if (text.includes("{") || text.includes("}")) {
        residualMarkers.push(text);
      }
    }
    expect(faultyElisions).toEqual([]);
    expect(faultyPrepositions).toEqual([]);
    expect(avoirVuLabels).toEqual([]);
    expect(residualMarkers).toEqual([]);
  });

  test("tous les textes du pack sont exempts d'élision fautive « de » + voyelle", () => {
    const pack = getTheme("mendarium-manoir");
    const strings: string[] = [];
    collectStrings(pack, strings);
    const faultyElisions: string[] = [];
    for (const text of strings) {
      faultyElisions.push(...findFaultyElisions(text));
    }
    expect(faultyElisions).toEqual([]);
  });

  test("les 5 evidenceTemplates n'ont pas de préposition ambiguë devant {lieu}", () => {
    const pack = getTheme("mendarium-manoir");
    expect(pack.evidenceTemplates.length).toBe(5);
    for (const template of pack.evidenceTemplates) {
      const normalized = normalizeText(template.text);
      const hasPrepositionBeforeLieu =
        /(?<![\p{L}\p{N}])(?:pres de|a|au|dans|vers|de)\s+\{lieu\}/u.test(normalized);
      expect(hasPrepositionBeforeLieu).toBe(false);
    }
  });

  test("tpl-temoignage ne contient plus « de {suspect} » ni « de {objet} »", () => {
    const pack = getTheme("mendarium-manoir");
    const testimony = pack.evidenceTemplates.find((template) => template.kind === "TESTIMONY");
    expect(testimony).toBeDefined();
    if (testimony === undefined) {
      return;
    }
    expect(testimony.text).not.toContain("de {suspect}");
    expect(testimony.text).not.toContain("de {objet}");
    expect(testimony.slots).toEqual(expect.arrayContaining(["objet", "suspect", "lieu"]));
  });
});
