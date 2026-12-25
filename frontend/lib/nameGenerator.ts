// frontend/lib/nameGenerator.ts — character name generator for the
// Studio (Tokoh creation). Indonesian + international name pools by
// gender and genre flavor. Pure + unit tested; the rng is injectable
// (or seedable) so results are reproducible in tests.
//
//   generateNames({ count: 8, origin: "indonesian", gender: "female",
//                   genre: "romance", seed: "novel-1" })

export type NameOrigin = "indonesian" | "international" | "mixed";
export type NameGender = "male" | "female" | "neutral";
export type NameGenre = "modern" | "fantasy" | "romance" | "mystery";

export const NAME_ORIGINS: readonly NameOrigin[] = [
  "indonesian",
  "international",
  "mixed",
];
export const NAME_GENDERS: readonly NameGender[] = [
  "male",
  "female",
  "neutral",
];
export const NAME_GENRES: readonly NameGenre[] = [
  "modern",
  "fantasy",
  "romance",
  "mystery",
];

export interface GeneratedName {
  first: string;
  /** "" when withSurname is false. */
  last: string;
  full: string;
  origin: Exclude<NameOrigin, "mixed">;
  gender: NameGender;
  genre: NameGenre;
}

export interface GenerateNamesOptions {
  count?: number;
  origin?: NameOrigin;
  gender?: NameGender;
  genre?: NameGenre;
  withSurname?: boolean;
  /** Injectable rng returning [0, 1). Wins over seed. */
  rng?: () => number;
  /** Deterministic seed (string hashed, number used directly). */
  seed?: string | number;
  /** Full names to avoid (e.g. existing Tokoh), case-insensitive. */
  exclude?: Iterable<string>;
}

/** Deterministic mulberry32 rng; string seeds are FNV-1a hashed. */
export function seededRng(seed: string | number): () => number {
  let state: number;
  if (typeof seed === "number") {
    state = seed >>> 0;
  } else {
    state = 0x811c9dc5;
    for (let i = 0; i < seed.length; i += 1) {
      state ^= seed.charCodeAt(i);
      state = Math.imul(state, 0x01000193);
    }
    state >>>= 0;
  }
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Pool = Record<NameGender, readonly string[]>;
type ConcreteOrigin = Exclude<NameOrigin, "mixed">;

const FIRST: Record<ConcreteOrigin, Record<NameGenre, Pool>> = {
  indonesian: {
    modern: {
      male: ["Raka", "Bima", "Dimas", "Fajar", "Galih", "Hendra", "Ilham", "Joko", "Krisna", "Lukman", "Nanda", "Putra", "Rizky", "Surya", "Teguh", "Wahyu"],
      female: ["Alya", "Bella", "Citra", "Dewi", "Eka", "Fitri", "Gita", "Hana", "Intan", "Kirana", "Laras", "Maya", "Nadia", "Putri", "Ratna", "Sinta"],
      neutral: ["Arka", "Bintang", "Cahaya", "Damar", "Embun", "Fajar", "Galang", "Lintang", "Nara", "Rembulan", "Senja", "Tirta"],
    },
    fantasy: {
      male: ["Arya", "Bayu", "Cakra", "Damar", "Erlangga", "Gajah", "Hanuman", "Indra", "Jaya", "Kala", "Laksamana", "Mahesa", "Naga", "Pandu", "Rimba", "Saka"],
      female: ["Ayu", "Bulan", "Cempaka", "Diah", "Elang", "Gading", "Hapsari", "Indah", "Jelita", "Kencana", "Laksmi", "Melati", "Ningrum", "Puspita", "Rara", "Sekar"],
      neutral: ["Angin", "Bara", "Cakra", "Dewata", "Embun", "Guntur", "Hujan", "Kilat", "Langit", "Mendung", "Ombak", "Petir"],
    },
    romance: {
      male: ["Aditya", "Bagas", "Candra", "Dian", "Edo", "Fikri", "Gilang", "Hadi", "Irfan", "Jati", "Kurnia", "Laksana", "Mahardika", "Nugraha", "Prasetyo", "Rangga"],
      female: ["Amara", "Bunga", "Cantika", "Dara", "Elisa", "Farah", "Gemala", "Harum", "Indira", "Juwita", "Kartika", "Lestari", "Maharani", "Nirmala", "Permata", "Rania"],
      neutral: ["Asmara", "Cinta", "Damar", "Embun", "Fajar", "Harum", "Kasih", "Lintang", "Mega", "Nara", "Rindu", "Senja"],
    },
    mystery: {
      male: ["Arman", "Baskara", "Cahyo", "Darma", "Eko", "Fauzi", "Gunawan", "Haris", "Iwan", "Jatmiko", "Kusuma", "Lutfi", "Mulyadi", "Nurdin", "Purnomo", "Rahmat"],
      female: ["Ani", "Berta", "Cahya", "Darmi", "Endang", "Farida", "Giyati", "Hartini", "Ismi", "Juminten", "Kusmiati", "Lasmi", "Murni", "Ningsih", "Parmi", "Rahayu"],
      neutral: ["Bayang", "Damar", "Embun", "Gerimis", "Kabut", "Lintang", "Malam", "Nara", "Petir", "Rahasia", "Senja", "Tirta"],
    },
  },
  international: {
    modern: {
      male: ["Alex", "Ben", "Chris", "David", "Ethan", "Felix", "George", "Henry", "Ivan", "Jack", "Kevin", "Liam", "Marcus", "Noah", "Oliver", "Peter"],
      female: ["Anna", "Beth", "Clara", "Diana", "Emma", "Fiona", "Grace", "Hannah", "Iris", "Julia", "Kate", "Lena", "Mia", "Nora", "Olivia", "Paula"],
      neutral: ["Alex", "Avery", "Casey", "Devon", "Ellis", "Finley", "Harper", "Jamie", "Jordan", "Kai", "Logan", "Morgan", "Quinn", "Reese", "Riley", "Skyler"],
    },
    fantasy: {
      male: ["Alden", "Bran", "Cedric", "Dorian", "Elric", "Fenris", "Gareth", "Hadrian", "Icarus", "Jareth", "Kael", "Lucian", "Magnus", "Orin", "Percival", "Ronan"],
      female: ["Aeliana", "Brienne", "Celeste", "Daphne", "Elowen", "Freya", "Giselle", "Helena", "Isolde", "Juniper", "Kaida", "Lyra", "Morwen", "Nerissa", "Ophelia", "Rowena"],
      neutral: ["Ash", "Briar", "Cinder", "Dusk", "Ember", "Frost", "Gale", "Haven", "Indigo", "Juniper", "Keir", "Lark", "Mist", "North", "Onyx", "Rune"],
    },
    romance: {
      male: ["Adrian", "Benedict", "Caleb", "Dante", "Elias", "Fabian", "Gabriel", "Hugo", "Isaac", "Julian", "Kai", "Leon", "Mateo", "Nathaniel", "Oscar", "Rafael"],
      female: ["Amelia", "Beatrice", "Camille", "Delia", "Elena", "Florence", "Genevieve", "Hazel", "Isabella", "Josephine", "Lila", "Margaux", "Natalia", "Odette", "Penelope", "Rosalie"],
      neutral: ["Amour", "Blair", "Ciel", "Dove", "Eden", "Fleur", "Harper", "Iris", "Jules", "Lark", "Marin", "Noel", "Ocean", "Rene", "Sage", "Vale"],
    },
    mystery: {
      male: ["Arthur", "Basil", "Conrad", "Dexter", "Edmund", "Finn", "Gideon", "Hector", "Ignacio", "Jasper", "Kieran", "Lazarus", "Mortimer", "Nathan", "Orson", "Silas"],
      female: ["Agatha", "Beatrix", "Cordelia", "Daphne", "Esther", "Felicity", "Guinevere", "Harriet", "Irene", "Josephine", "Kitty", "Lavender", "Millicent", "Nadia", "Ottilie", "Prudence"],
      neutral: ["Ash", "Blair", "Cipher", "Dorian", "Echo", "Fable", "Gray", "Hollis", "Indigo", "Jude", "Keir", "Lane", "Marlowe", "Noir", "Onyx", "Quill"],
    },
  },
};

const LAST: Record<ConcreteOrigin, Record<NameGenre, readonly string[]>> = {
  indonesian: {
    modern: ["Pratama", "Saputra", "Wijaya", "Kusuma", "Nugroho", "Santoso", "Hidayat", "Ramadhan", "Putra", "Anggraini", "Lestari", "Maharani", "Nugraha", "Permana", "Setiawan", "Utama"],
    fantasy: ["Wijayakusuma", "Nusantara", "Cakrawala", "Mahardika", "Puspanagara", "Bayuaji", "Kertanegara", "Suryanagara", "Wirasena", "Adiwangsa", "Nagaputra", "Rimbawana", "Sakti", "Tirtayasa", "Wijaya", "Yudhistira"],
    romance: ["Anggraini", "Cahyani", "Dewanti", "Fitriani", "Handayani", "Indriani", "Kartikasari", "Larasati", "Maheswari", "Nurfadila", "Paramitha", "Rahmawati", "Salsabila", "Utami", "Wulandari", "Yuliana"],
    mystery: ["Hartono", "Gunawan", "Salim", "Halim", "Wibowo", "Sutrisno", "Prabowo", "Kurniawan", "Firmansyah", "Hakim", "Maulana", "Rachman", "Syahputra", "Tanjung", "Wahyudi", "Zainuddin"],
  },
  international: {
    modern: ["Smith", "Johnson", "Brown", "Taylor", "Miller", "Davis", "Garcia", "Wilson", "Moore", "Anderson", "Thomas", "Jackson", "White", "Harris", "Martin", "Clark"],
    fantasy: ["Stormwind", "Ravenwood", "Thornvale", "Emberfall", "Nightshade", "Ironhart", "Wolfsbane", "Starfall", "Duskwood", "Frostmere", "Goldleaf", "Shadowmere", "Brightblade", "Moonwhisper", "Ashborne", "Winterfell"],
    romance: ["Beaumont", "Delacroix", "Moreau", "Rossi", "Conti", "Valente", "Ashford", "Fairchild", "Hartwell", "Kingsley", "Lovell", "Marlowe", "Rosewood", "Sinclair", "Valentine", "Winslow"],
    mystery: ["Blackwood", "Crane", "Doyle", "Frost", "Grimm", "Holloway", "Irons", "Kane", "Locke", "Marlowe", "Noir", "Poole", "Quill", "Raven", "Stone", "Vane"],
  },
};

function pick<T>(rng: () => number, pool: readonly T[]): T {
  const i = Math.min(pool.length - 1, Math.max(0, Math.floor(rng() * pool.length)));
  return pool[i];
}

/**
 * Generate `count` unique full names. Uniqueness is on the full name
 * (case-insensitive) and also respects `exclude`. When the plain pool
 * is exhausted (e.g. no surname + large count) double first names are
 * used before giving up, so the returned length is `count` unless the
 * request is absurd (> 5000, capped).
 */
export function generateNames(options: GenerateNamesOptions = {}): GeneratedName[] {
  const count = Math.max(0, Math.min(5000, Math.floor(options.count ?? 8)));
  const origin = options.origin ?? "indonesian";
  const gender = options.gender ?? "neutral";
  const genre = options.genre ?? "modern";
  const withSurname = options.withSurname ?? true;
  const rng = options.rng ?? (options.seed !== undefined ? seededRng(options.seed) : Math.random);
  const seen = new Set<string>();
  for (const name of options.exclude ?? []) seen.add(name.trim().toLowerCase());

  const out: GeneratedName[] = [];
  let attempts = 0;
  while (out.length < count && attempts < count * 60 + 200) {
    attempts += 1;
    const concrete: ConcreteOrigin =
      origin === "mixed" ? (rng() < 0.5 ? "indonesian" : "international") : origin;
    const firstPool = FIRST[concrete][genre][gender];
    let first = pick(rng, firstPool);
    // Pool-exhaustion fallback: second given name keeps names unique.
    if (attempts > count * 20 + 100) {
      const second = pick(rng, firstPool);
      if (second !== first) first = `${first} ${second}`;
    }
    const last = withSurname ? pick(rng, LAST[concrete][genre]) : "";
    const full = last ? `${first} ${last}` : first;
    const key = full.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ first, last, full, origin: concrete, gender, genre });
  }
  return out;
}

/** Convenience: one name (or null when everything is excluded). */
export function generateName(options: GenerateNamesOptions = {}): GeneratedName | null {
  return generateNames({ ...options, count: 1 })[0] ?? null;
}
