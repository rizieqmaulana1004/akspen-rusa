// Generator Nama Tokoh AKSPEN RUSA.
// Basis: dataset nama asli per negara (lib/nameData.ts, dasmig MIT +
// sigpwned CC0, top ~140 nama depan L/P + marga per negara).
// Lapisan sendiri: era lampau/modern/masa depan, rasa genre, struktur
// nama asli tiap negara (marga di depan Jepang/Korea/Tiongkok, nama
// tengah Indonesia/Barat, bin/binti Arab), komposer suku kata Korea/
// Jepang/fantasi. Kombinasi ratusan ribu-jutaan: unlimited, masuk akal.
// Lokal tanpa API; rng bisa di-inject/seed buat tes.

import { COUNTRY_NAMES } from "./nameData.ts";

export type NameGender = "male" | "female" | "neutral";
export type NameGenre = "modern" | "romance" | "mystery" | "fantasy";
export type NameEra = "past" | "modern" | "future";
export type NameOrigin = string; // kunci COUNTRY_NAMES | "fantasy" | "mixed" | alias lama

export const NAME_GENDERS: readonly NameGender[] = ["male", "female", "neutral"];
export const NAME_GENRES: readonly NameGenre[] = ["modern", "romance", "mystery", "fantasy"];
export const NAME_ERAS: readonly NameEra[] = ["past", "modern", "future"];
export const NAME_ERA_LABELS: Record<NameEra, string> = {
  past: "Lampau", modern: "Modern", future: "Masa Depan",
};
export const NAME_ORIGINS: readonly string[] = [
  ...Object.keys(COUNTRY_NAMES), "fantasy", "mixed",
];
export const NAME_ORIGIN_LABELS: Record<string, string> = {
  ...Object.fromEntries(Object.entries(COUNTRY_NAMES).map(([k, v]) => [k, v.label])),
  fantasy: "Fantasi", mixed: "Campuran",
  international: "Barat", arabic: "Arab",
};

export interface GeneratedName {
  first: string; last: string; full: string;
  origin: string; gender: NameGender; genre: NameGenre; era: NameEra;
}
export interface GenerateNamesOptions {
  count?: number; origin?: NameOrigin; gender?: NameGender; genre?: NameGenre;
  era?: NameEra; withSurname?: boolean; rng?: () => number;
  seed?: string | number; exclude?: Iterable<string>;
}

export function seededRng(seed: string | number): () => number {
  let state: number;
  if (typeof seed === "number") state = seed >>> 0;
  else {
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

type Rng = () => number;
const pick = <T,>(rng: Rng, pool: readonly T[]): T =>
  pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
const w = (s: string): string[] => [...new Set(s.split(" ").filter(Boolean))];

const ALIAS: Record<string, string> = { international: "american", arabic: "saudi" };
const FAMILY_FIRST = new Set(["japanese", "korean", "chinese"]);
const MIDDLE_NAME = new Set(["indonesian", "american", "british", "filipino", "brazilian", "mexican", "spanish", "italian", "french", "german", "dutch", "malaysian", "singaporean"]);
const ARABIC = new Set(["saudi", "egyptian"]);

/* ---------- Lapisan era ---------- */
const PAST_ID = {
  male: w("Djoko Sutrisna Sutrisno Soesilo Soeprapto Soewarno Soetomo Soetrisno Soetrisna Soehadi Soehardjo Soehari Soeharjo Soeharna Soeharyanto Soeharyo Soeharyono Slamet Wagiman Wagimin Wagino Wagiran Wagiyanto Wagiyono Wagiyoto Wagiyudi Wagiyudo Wagiyuda"),
  female: w("Aminah Siti Sri Rukmini Hartini Sumarni Sumarti Sumartini Suminah Suminar Suminarsih Suminarti"),
  neutral: w("Slamet Wagiman Wagimin Wagino Wagiran"),
};
const PAST_ARAB = {
  male: w("Umar Usman Ali Hasan Husein Hamzah Bilal Salman Khalid Tariq Amr Zayd Saad Talha Zubayr"),
  female: w("Khadijah Fatimah Aisyah Hafshah Zaynab Ruqayyah Maryam Asiyah Hajar Safiyyah Maymunah Juwayriyah Ramlah Sawdah Hindun Asma Nusaybah Sumayyah"),
};
const PAST_BARAT = {
  male: w("Arthur Basil Conrad Dexter Edmund Finn Gideon Hector Jasper Kieran Lazarus Mortimer Nathan Orson Silas Walter Ernest Harold Herbert Clarence Chester Floyd Lloyd Vernon Elmer"),
  female: w("Agatha Beatrix Cordelia Daphne Esther Felicity Guinevere Harriet Irene Josephine Kitty Lavender Millicent Nadia Ottilie Prudence Ethel Mabel Florence Gertrude Hazel Lillian Pearl Violet"),
};
const FUTURE_ID = w("Arka Nara Kai Kei Ken Kian Kiara Kiana Kiani Keira Keisha Keenan Keanu Keisha Keisha");
const FUTURE_BARAT_MALE = w("Nova Orion Atlas Cosmo Vega Astra Zenith Onyx Jett Kai Renzo Elio");
const FUTURE_BARAT_FEMALE = w("Nova Luna Stella Aurora Lyra Vega Astra Celeste Seren Astraea Elora");
// Nama netral Indonesia modern yang wajar dipakai orang,
// bukan kata alam dirangkai ("Hujan Wahyu", "Malam Rahasia").
const NEUTRAL_ID = w("Arka Nara Damar Fajar Galang Tirta Bayu Candra Dika Eka Gita Hana Indra Kirana Mega Nadia Raka Rani Rian Rina Rizky Sari Satria Sekar Tania Tari Tia Vina Wulan Yoga Yuda Yudi Ayu Bagus Bima Citra Dedi Deni Desi Dewi Diah Dian Dimas Dina Dini Dita Dodi Dwi Eko Ela Eli Elin Elisa Ema Emi Ena Eni Era Eri Erna Erni Ester Eti Eva Evi Fani Fari Fatin Feri Fika Fiki Fina Fini Fira Firda Firman Firna");
const ID_BAD_FIRST = new Set(w("Lie Bang Lim Moch Muh Cak Lalu Ong Raden Teuku Gusti Dewa Made Ketut Nyoman Wayan Putu Kadek Komang Ngurah Gede"));

/** Ejaan lama Indonesia: Djoko, Tjahjo, Soesilo, Boedi, Agoes, Joesuf. */
function pastSpellingID(name: string, rng: Rng): string {
  return name.split(" ").map((part) => {
    let n = part;
    if (n.startsWith("J")) n = "Dj" + n.slice(1);
    else if (n.startsWith("C")) n = "Tj" + n.slice(1);
    else if (n.startsWith("Y")) n = "J" + n.slice(1);
    if (rng() < 0.75) n = n.replace(/^([^aeiouAEIOU]*?)u/i, (_m, pre) => pre + (pre ? "oe" : "Oe"));
    return n;
  }).join(" ");
}

/* ---------- Komposer suku kata terkontrol ---------- */
const JP_PREFIX = w("Ha Yu So Ka Ta Da Ryu Sho Kei Nao To Ko Ma Hi Aki Asa Hika Kao Mako Rei Rin Mei Aoi Yui Hina Yuna Saku Aka Hima Ichi Koha Mio Nana Rio Saki");
const JP_SUFFIX_MALE = w("ki to ta shi ya ma ro su ke ji hei sei go");
const JP_SUFFIX_FEMALE = w("mi na ka ri yo ko ho no sa ki ra me ne se te");
const KR_FIRST = w("Min Seo Do Yeo Ha Ji Jun Hyun Joon Young Chae Da Eun Ga Hye In Jae Kyu Mi Na Ra Sa Tae Woo Ye Yu");
const KR_SECOND_MALE = w("jun ho woo seo hyun min su tae jae hoon gun chan hyuk kyu mo ram seok sin ung yeol");
const KR_SECOND_FEMALE = w("yeon yun woo a yoon eun u ia rin na mi hee sook ja ok sun soon kyung ran sim");
const FANTASY_MALE = w("Alden Bran Cedric Dorian Elric Fenris Gareth Hadrian Icarus Jareth Kael Lucian Magnus Orin Percival Ronan");
const FANTASY_FEMALE = w("Aeliana Brienne Celeste Daphne Elowen Freya Giselle Helena Isolde Juniper Kaida Lyra Morwen Nerissa Ophelia Rowena");
const FANTASY_NEUTRAL = w("Ash Briar Cinder Dusk Ember Frost Gale Haven Indigo Juniper Keir Lark Mist North Onyx Rune");
const HOUSE_A = w("Storm Raven Thorn Ember Night Iron Wolf Star Dusk Frost Gold Shadow Bright Moon Ash Winter Stone River Oak Elm Birch Cedar Maple Willow Hazel Rowan Alder Aspen Juniper Laurel Olive Pine Spruce Walnut");
const HOUSE_B = w("wind wood vale fall shade hart bane mere leaf blade whisper borne fell ford gar helm mond rick sten tor vard wyn");

function cap(s: string): string { return s.charAt(0).toUpperCase() + s.slice(1); }

function givenPool(origin: string, gender: NameGender): string[] {
  const c = COUNTRY_NAMES[origin];
  if (!c) return gender === "male" ? FANTASY_MALE : gender === "female" ? FANTASY_FEMALE : FANTASY_NEUTRAL;
  if (origin === "indonesian") {
    if (gender === "male") return c.male.filter((n) => !ID_BAD_FIRST.has(n));
    if (gender === "female") return c.female.filter((n) => !ID_BAD_FIRST.has(n));
  }
  if (gender === "male") return c.male;
  if (gender === "female") return c.female;
  return origin === "indonesian" ? NEUTRAL_ID : [...c.male.slice(0, 60), ...c.female.slice(0, 60)];
}

function pickGiven(rng: Rng, origin: string, gender: NameGender, genre: NameGenre, era: NameEra): string {
  if (origin === "fantasy") {
    return pick(rng, gender === "male" ? FANTASY_MALE : gender === "female" ? FANTASY_FEMALE : FANTASY_NEUTRAL);
  }
  if (era === "past" && genre !== "fantasy") {
    if (origin === "indonesian") {
      return pick(rng, gender === "male" ? PAST_ID.male : gender === "female" ? PAST_ID.female : PAST_ID.neutral);
    }
    if (ARABIC.has(origin) && gender !== "neutral") {
      return pick(rng, gender === "male" ? PAST_ARAB.male : PAST_ARAB.female);
    }
    if ((origin === "american" || origin === "british") && gender !== "neutral" && rng() < 0.7) {
      return pick(rng, gender === "male" ? PAST_BARAT.male : PAST_BARAT.female);
    }
    // negara lain: separuh belakang pool = nama kurang tren, rasa lampau
    const pool = givenPool(origin, gender);
    return pick(rng, pool.slice(Math.floor(pool.length / 2)));
  }
  if (era === "future" && genre !== "fantasy" && rng() < 0.85) {
    if (origin === "indonesian") return pick(rng, FUTURE_ID);
    if (origin === "american" || origin === "british") return pick(rng, gender === "male" ? FUTURE_BARAT_MALE : FUTURE_BARAT_FEMALE);
    const short = givenPool(origin, gender).filter((n) => n.replace(/[^A-Za-z]/g, "").length <= 5);
    if (short.length > 8) return pick(rng, short);
  }
  if (origin === "japanese" && rng() < 0.45) {
    return cap(pick(rng, JP_PREFIX) + pick(rng, gender === "female" ? JP_SUFFIX_FEMALE : JP_SUFFIX_MALE));
  }
  if (origin === "korean" && rng() < 0.7) {
    return pick(rng, KR_FIRST) + pick(rng, gender === "female" ? KR_SECOND_FEMALE : KR_SECOND_MALE);
  }
  let pool = givenPool(origin, gender);
  if (origin === "chinese") pool = pool.filter((n) => !/^(Rain|Rainbow|Icey|Lily|Apple|Candy|Crystal|Daisy|Grace|Happy|Joy|Lucky|Merry|Moon|Ocean|Pearl|Ruby|Sky|Snow|Star|Sunny|Windy|Sammi|Jessie|Holly|Coco|Mimi|Vivi|Yoyo|Kiki|Momo|Nana|Tina|Vina|Wina|Xina|Yina|Zina)$/.test(n));
  if (genre === "romance") {
    const soft = pool.filter((n) => /[aeiouy]$/i.test(n));
    if (soft.length > 10 && rng() < 0.75) pool = soft;
  } else if (genre === "mystery" || genre === "fantasy") {
    if (rng() < 0.6) pool = pool.slice(Math.floor(pool.length / 3));
  }
  return pick(rng, pool);
}

function pickSurname(rng: Rng, origin: string, gender: NameGender, genre: NameGenre): string {
  if (origin === "fantasy" || (genre === "fantasy" && rng() < 0.45)) {
    let house = pick(rng, HOUSE_A) + pick(rng, HOUSE_B);
    if (/(.)\1\1/.test(house) || /ww|gar$|wyn$/.test(house)) house = pick(rng, HOUSE_A) + pick(rng, HOUSE_B);
    return house;
  }
  const c = COUNTRY_NAMES[origin];
  let pool = c.surnames;
  if (origin === "korean") pool = w("Kim Lee Park Choi Jung Kang Cho Yoon Jang Lim Han Shin Seo Kwon Hwang Ahn Yang Song Hong Jeon Ko Moon Bae Baek Heo Nam Shim Ha Sung Cha Ju Woo Ku Na Jin Ji Chae Won Bang Gong Ham Yeom Byun Yeo No Do Seok Sun Son Seong");
  if (origin === "saudi") pool = pool.filter((n) => !/^(Khan|Mondal|Jaan|Kumar|Singh|Ali|Ahmed|Ahmad|Sharma|Molla|Shekh|Sheikh|Hossain|Islam|Rahman|Uddin)$/.test(n));
  if (origin === "indonesian") pool = pool.filter((n) => n.length >= 3 && !ID_BAD_FIRST.has(n));
  if (origin === "indonesian" && gender === "male") pool = pool.filter((n) => !/(wati|dari|yani|ningsih|astuti|sari|ningrum|ningtyas|rahayu)$/i.test(n));
  if (origin === "indonesian" && gender === "female") pool = pool.filter((n) => !/(wan|man|nto|rno|ono|anto|arto|arto)$/i.test(n) || /^(Setiawan|Kurniawan|Gunawan|Hartawan|Dermawan|Budiwan)$/.test(n) === false);
  let last = pick(rng, pool.length > 10 ? pool : c.surnames);
  if (origin === "indonesian") {
    if (gender === "female") last = last.replace(/Saputra$/, "Saputri").replace(/Putra$/, "Putri");
    if (gender === "male") last = last.replace(/Saputri$/, "Saputra").replace(/Putri$/, "Putra");
  }
  return last;
}

function buildName(rng: Rng, origin: string, gender: NameGender, genre: NameGenre, era: NameEra, withSurname: boolean): GeneratedName {
  const first = pickGiven(rng, origin, gender, genre, era);
  let last = withSurname ? pickSurname(rng, origin, gender, genre) : "";
  let full = first;

  if (last && FAMILY_FIRST.has(origin)) {
    full = `${last} ${first}`;
  } else if (last && ARABIC.has(origin)) {
    if (rng() < 0.3) {
      const father = pick(rng, COUNTRY_NAMES[origin].male);
      full = `${first} ${gender === "female" ? "binti" : "bin"} ${father} ${last}`;
    } else full = `${first} ${last}`;
  } else if (last && MIDDLE_NAME.has(origin)) {
    const r = rng();
    if (r < 0.35) {
      let middle = era === "past" && origin === "indonesian" ? pick(rng, gender === "female" ? PAST_ID.female : PAST_ID.male) : pick(rng, givenPool(origin, gender));
      if (middle === first || middle.slice(0,4) === first.slice(0,4)) middle = pick(rng, givenPool(origin, gender === "neutral" ? "male" : gender));
      full = middle !== first ? `${first} ${middle} ${last}` : `${first} ${last}`;
    } else if (origin === "indonesian" && r < 0.5) {
      let middle = era === "past" && origin === "indonesian" ? pick(rng, gender === "female" ? PAST_ID.female : PAST_ID.male) : pick(rng, givenPool(origin, gender));
      if (middle === first || middle.slice(0,4) === first.slice(0,4)) middle = pick(rng, givenPool(origin, gender === "neutral" ? "male" : gender));
      if (middle !== first) { full = `${first} ${middle}`; last = middle; }
      else full = `${first} ${last}`;
    } else full = `${first} ${last}`;
  } else if (last) {
    full = `${first} ${last}`;
  }

  if (origin === "indonesian" && era === "past" && genre !== "fantasy") {
    full = pastSpellingID(full, rng);
    const parts = full.split(" ");
    return { first: parts[0], last: parts.slice(1).join(" "), full, origin, gender, genre, era };
  }
  return { first, last, full, origin, gender, genre, era };
}

export function generateNames(options: GenerateNamesOptions = {}): GeneratedName[] {
  const count = Math.max(0, Math.min(5000, Math.floor(options.count ?? 8)));
  const rawOrigin = options.origin ?? "indonesian";
  const origin = ALIAS[rawOrigin] ?? rawOrigin;
  const gender = options.gender ?? "neutral";
  const genre = options.genre ?? "modern";
  const era = options.era ?? "modern";
  const withSurname = options.withSurname ?? true;
  const rng = options.rng ?? (options.seed !== undefined ? seededRng(options.seed) : Math.random);
  const seen = new Set<string>();
  for (const name of options.exclude ?? []) seen.add(name.trim().toLowerCase());
  const concrete = [...Object.keys(COUNTRY_NAMES), "fantasy"];

  const out: GeneratedName[] = [];
  let attempts = 0;
  while (out.length < count && attempts < count * 80 + 500) {
    attempts += 1;
    const o = origin === "mixed" ? pick(rng, concrete) : origin;
    const name = buildName(rng, o, gender, genre, era, withSurname);
    const key = name.full.toLowerCase();
    if (seen.has(key)) continue;
    if (name.first && name.last && name.first.toLowerCase() === name.last.toLowerCase()) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

export function generateName(options: GenerateNamesOptions = {}): GeneratedName | null {
  return generateNames({ ...options, count: 1 })[0] ?? null;
}
