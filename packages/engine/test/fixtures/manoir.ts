import type { ThemeCharacter, ThemeLocation, ThemePack } from "../../src/types";

const characters: ThemeCharacter[] = [
  { id: "amelie", name: "Amélie", role: "restauratrice", voice: "enjouée et directe" },
  { id: "basile", name: "Basile", role: "libraire", voice: "posée et précise" },
  { id: "claire", name: "Claire", role: "peintre", voice: "rêveuse et attentive" },
  { id: "damien", name: "Damien", role: "violoniste", voice: "vive et musicale" },
  { id: "elise", name: "Élise", role: "horticultrice", voice: "douce et patiente" },
  { id: "fabien", name: "Fabien", role: "horloger", voice: "calme et méthodique" },
  { id: "gaspard", name: "Gaspard", role: "majordome", voice: "solennelle et discrète" },
  { id: "henriette", name: "Henriette", role: "conservatrice", voice: "assurée et chaleureuse" },
];

const locations: ThemeLocation[] = [
  {
    id: "salon",
    name: "Salon",
    description: "Un feu de cheminée crépite doucement sous les portraits de famille.",
    pois: [
      { id: "salon-table-basse", name: "Table basse", decoy: false },
      { id: "salon-piano", name: "Piano droit", decoy: false },
      { id: "salon-bougie", name: "Bougie parfumée", decoy: true },
    ],
  },
  {
    id: "bibliotheque",
    name: "Bibliothèque",
    description: "Des étagères du sol au plafond gardent un parfum de vieux papier.",
    pois: [
      { id: "biblio-registre", name: "Registre des invités", decoy: false },
      { id: "biblio-globe", name: "Globe terrestre", decoy: false },
      { id: "biblio-marque-page", name: "Marque-page oublié", decoy: true },
    ],
  },
  {
    id: "cuisine",
    name: "Cuisine",
    description: "Des casseroles mijotent sur un fourneau en fonte.",
    pois: [
      { id: "cuisine-plan", name: "Plan de table", decoy: false },
      { id: "cuisine-carnet", name: "Carnet de recettes", decoy: false },
      { id: "cuisine-corbeille", name: "Corbeille de fruits", decoy: true },
    ],
  },
  {
    id: "cave",
    name: "Cave",
    description: "Des bouteilles poussiéreuses dorment sur des casiers en bois.",
    pois: [
      { id: "cave-inventaire", name: "Inventaire des bouteilles", decoy: false },
      { id: "cave-lampe", name: "Lampe de cave", decoy: false },
      { id: "cave-tonneau", name: "Vieux tonneau", decoy: true },
    ],
  },
  {
    id: "jardin",
    name: "Jardin",
    description: "Un jardin clos de haies fleuries entoure une petite serre.",
    pois: [
      { id: "jardin-outils", name: "Établi de jardin", decoy: false },
      { id: "jardin-carnet", name: "Carnet de semis", decoy: false },
      { id: "jardin-arrosoir", name: "Arrosoir en zinc", decoy: true },
    ],
  },
  {
    id: "bureau",
    name: "Bureau",
    description: "Un bureau de chêne croule sous les dossiers bien rangés.",
    pois: [
      { id: "bureau-agenda", name: "Agenda de la soirée", decoy: false },
      { id: "bureau-clefs", name: "Tableau des clefs", decoy: false },
      { id: "bureau-courrier", name: "Pile de courrier", decoy: true },
    ],
  },
];

const answerTemplates: Record<string, string> = {
  ou_etiez_vous: "J'étais dans une pièce du manoir, comme tout le monde.",
  qui_avez_vous_vu: "J'ai croisé un autre invité près du couloir, sans plus de détail.",
  parlez_moi_de_x: "Je n'ai rien de particulier à raconter sur cette personne.",
  confronte_a_piece: "Cette pièce ne change rien à ce que j'ai déjà dit.",
};

const suspectsNarration: Record<string, { answerTemplates: Record<string, string> }> = {};
for (const character of characters) {
  suspectsNarration[character.id] = { answerTemplates: { ...answerTemplates } };
}

const poisNarration: Record<string, { foundText: string }> = {};
for (const location of locations) {
  for (const poi of location.pois) {
    poisNarration[poi.id] = {
      foundText: `${poi.name} : ce détail ne mène à rien de décisif pour le moment.`,
    };
  }
}

export const manoirPack: ThemePack = {
  schemaVersion: 1,
  contentVersion: "1.0.0",
  themeId: "mendarium-manoir",
  title: "Le dîner du manoir Mendarium",
  subtitle: "Un dîner cosy qui tourne au mystère",
  characters,
  locations,
  edges: [
    ["salon", "bibliotheque"],
    ["salon", "cuisine"],
    ["salon", "bureau"],
    ["cuisine", "cave"],
    ["bureau", "jardin"],
  ],
  startLocationId: "salon",
  secrets: [
    {
      id: "liaison",
      label: "une correspondance secrète",
      revealTemplate: "{suspect} avoue avoir échangé des lettres en cachette.",
    },
    {
      id: "dette",
      label: "une dette de jeu",
      revealTemplate: "{suspect} confesse une dette de jeu jamais remboursée.",
    },
    {
      id: "vol",
      label: "un vol de bibelot",
      revealTemplate: "{suspect} reconnaît avoir emprunté un bibelot sans le dire.",
    },
    {
      id: "sortie-interdite",
      label: "une sortie après le couvre-feu",
      revealTemplate: "{suspect} admet être sorti en cachette après le dîner.",
    },
    {
      id: "trafic",
      label: "un trafic de plants de tomates",
      revealTemplate: "{suspect} avoue avoir troqué des plants de tomates contre un service à thé.",
    },
  ],
  mobiles: [
    { id: "heritage", label: "Hériter du manoir", method: "un rideau lourd" },
    { id: "jalousie", label: "Effacer une rivalité musicale", method: "un thé parfumé" },
    { id: "rancoeur", label: "Cacher une vieille rancœur", method: "un livre de comptes" },
    { id: "silence", label: "Faire taire un secret", method: "une horloge remontée" },
  ],
  narration: {
    briefing:
      "Bienvenue au manoir Mendarium. Le dîner de ce soir a pris un tour inattendu et chacun a sa version des faits.",
    intro:
      "Installez-vous, observez les lieux et questionnez les invités pour démêler le fil de la soirée.",
    outro_succes: "Bravo ! Votre enquête tient debout et la vérité éclate au grand jour.",
    outro_echec: "Le mystère reste entier cette fois-ci ; le manoir garde encore ses secrets.",
    suspects: suspectsNarration,
    pois: poisNarration,
  },
  evidenceTemplates: [
    {
      id: "tpl-presence",
      kind: "PRESENCE",
      slots: ["suspect", "lieu", "creneau"],
      text: "{suspect} était bien à {lieu} au créneau {creneau}.",
    },
    {
      id: "tpl-absence",
      kind: "ABSENCE",
      slots: ["suspect", "lieu", "creneau"],
      text: "{suspect} n'a pas pu se trouver à {lieu} au créneau {creneau}.",
    },
    {
      id: "tpl-temoignage",
      kind: "TESTIMONY",
      slots: ["objet", "suspect", "lieu"],
      text: "À propos de {objet}, {suspect} livre un témoignage qui situe la soirée à {lieu}.",
    },
    {
      id: "tpl-document",
      kind: "DOCUMENT",
      slots: ["lieu", "objet", "creneau"],
      text: "Un document retrouvé à {lieu} mentionne {objet} au créneau {creneau}.",
    },
    {
      id: "tpl-trace",
      kind: "TRACE_OBJECT",
      slots: ["objet", "lieu", "creneau"],
      text: "Une trace matérielle liée à {objet} est relevée à {lieu} au créneau {creneau}.",
    },
  ],
};
