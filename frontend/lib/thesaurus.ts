// frontend/lib/thesaurus.ts — small built-in synonym thesaurus for
// the AKSPEN RUSA writing editor: common novel words in Indonesian
// and English (berkata/melihat/berjalan/…, say/look/walk/…) so an
// author can swap an overused word without leaving the editor.
// Deliberately small and hand-curated — no network, no scraping.
// Pure data + lookup, unit tested in lib/microHelpers.test.ts.
//
// Lookup is case-insensitive and also matches a word that appears
// as a *synonym* of a headword (lookup "berujar" finds the berkata
// entry), returning the headword plus the other synonyms.

export type ThesaurusLang = "id" | "en";

export interface ThesaurusResult {
  /** The word as the author typed it (trimmed, punctuation stripped). */
  word: string;
  lang: ThesaurusLang;
  /** Headword of the entry that matched (may differ from `word`). */
  headword: string;
  /** Synonyms to offer, never containing `word` itself. */
  synonyms: string[];
}

export const THESAURUS_ID: Readonly<Record<string, readonly string[]>> = {
  berkata: ["berujar", "bertutur", "menyampaikan", "mengucapkan", "berbicara", "menuturkan", "bersuara"],
  melihat: ["memandang", "menatap", "mengamati", "menyaksikan", "melirik", "memperhatikan", "menengok"],
  berjalan: ["melangkah", "beranjak", "menyusuri", "beriring", "melenggang", "berkelana", "menapak"],
  besar: ["agung", "raksasa", "luas", "megah", "dahsyat", "gigantis", "akbar"],
  kecil: ["mungil", "mini", "sempit", "secuil", "remeh", "kerdil", "sepele"],
  cepat: ["lekas", "gesit", "sigap", "tangkas", "segera", "kilat", "lincah"],
  marah: ["geram", "murka", "berang", "gusar", "dongkol", "naik pitam", "kesal"],
  senang: ["gembira", "bahagia", "riang", "sukacita", "ceria", "girang", "lega"],
  sedih: ["murung", "duka", "pilu", "nelangsa", "sendu", "berduka", "galau"],
  takut: ["gentar", "ngeri", "cemas", "waswas", "ketakutan", "gemetar", "kecut"],
  berlari: ["berpacu", "meluncur", "melesat", "bergegas", "kabur", "melarikan diri"],
  menangis: ["meneteskan air mata", "terisak", "meraung", "sesenggukan", "berlinang"],
  tertawa: ["terkekeh", "terbahak", "tersenyum lebar", "tergelak", "cekikikan"],
  berpikir: ["merenung", "mempertimbangkan", "berangan", "mengira", "menimbang", "berpikir keras"],
  merasa: ["merasakan", "mengalami", "menyadari", "mengecap", "menikmati"],
  gelap: ["kelam", "pekat", "suram", "remang", "gulita", "buram"],
  terang: ["cerah", "benderang", "gemilang", "bercahaya", "silau", "jernih"],
  kuat: ["tangguh", "perkasa", "kokoh", "gagah", "bertenaga", "teguh"],
  lemah: ["rapuh", "lunglai", "tak berdaya", "ringkih", "lembek", "lesu"],
  cantik: ["elok", "jelita", "anggun", "menawan", "rupawan", "ayu"],
  indah: ["elok", "memukau", "menawan", "asri", "memesona", "sempurna"],
  buruk: ["jelek", "hancur", "rusak", "bobrok", "menyedihkan", "parah"],
  baik: ["budiman", "dermawan", "ramah", "tulus", "penyayang", "santun"],
  jahat: ["kejam", "bengis", "zalim", "licik", "durjana", "sadis"],
  diam: ["hening", "sunyi", "membisu", "bungkam", "senyap", "tak bersuara"],
  berteriak: ["menjerit", "memekik", "meraung", "berseru", "menghardik", "melengking"],
  memegang: ["menggenggam", "meraih", "menjepit", "mencengkeram", "menyentuh"],
  membuka: ["menguak", "menyingkap", "membentangkan", "mengungkap", "merentangkan"],
  menutup: ["mengatupkan", "menyelubungi", "menutupi", "mengunci", "memampatkan"],
  datang: ["tiba", "muncul", "hadir", "berkunjung", "menjelang", "sampai"],
  pergi: ["berangkat", "meninggalkan", "beranjak", "menghilang", "berlalu", "cabut"],
  duduk: ["bersila", "bertengger", "berjongkok", "menetap", "bersandar"],
  berdiri: ["tegak", "menjulang", "beranjak bangun", "bertahan", "menegakkan diri"],
  tidur: ["terlelap", "tertidur", "beristirahat", "memejamkan mata", "terlena"],
  bangun: ["terjaga", "sadar", "bangkit", "terbangun", "menggeliat"],
  cinta: ["kasih", "sayang", "asmara", "rindu", "hasrat", "pujaan"],
  benci: ["dendam", "muak", "jijik", "antipati", "kesumat", "geram"],
  lelah: ["penat", "capek", "letih", "lesu", "lunglai", "kehabisan tenaga"],
  sakit: ["nyeri", "perih", "ngilu", "pedih", "mendera", "tersiksa"],
  dingin: ["sejuk", "beku", "menggigil", "anyep", "membeku"],
  panas: ["terik", "membara", "mendidih", "hangat", "menyengat", "berkobar"],
};

export const THESAURUS_EN: Readonly<Record<string, readonly string[]>> = {
  say: ["utter", "murmur", "remark", "declare", "whisper", "announce", "reply"],
  look: ["gaze", "stare", "glance", "peer", "watch", "observe", "eye"],
  walk: ["stride", "stroll", "wander", "march", "pace", "trudge", "amble"],
  big: ["huge", "vast", "enormous", "massive", "grand", "immense", "towering"],
  small: ["tiny", "little", "slight", "narrow", "miniature", "modest", "petite"],
  fast: ["swift", "rapid", "quick", "brisk", "hasty", "fleet", "speedy"],
  angry: ["furious", "enraged", "livid", "irritated", "seething", "outraged", "cross"],
  happy: ["joyful", "delighted", "cheerful", "glad", "elated", "content", "merry"],
  sad: ["sorrowful", "gloomy", "melancholy", "downcast", "mournful", "blue", "wistful"],
  afraid: ["terrified", "fearful", "anxious", "petrified", "uneasy", "panicked", "dreading"],
  run: ["dash", "sprint", "race", "flee", "bolt", "charge", "hurry"],
  cry: ["weep", "sob", "wail", "whimper", "shed tears", "bawl"],
  laugh: ["chuckle", "giggle", "roar", "snicker", "grin", "cackle"],
  think: ["ponder", "consider", "muse", "wonder", "reflect", "reckon"],
  feel: ["sense", "experience", "perceive", "notice", "undergo"],
  dark: ["dim", "shadowy", "murky", "gloomy", "pitch-black", "dusky"],
  bright: ["radiant", "brilliant", "gleaming", "vivid", "luminous", "dazzling"],
  strong: ["mighty", "sturdy", "powerful", "tough", "resilient", "stout"],
  weak: ["frail", "feeble", "fragile", "limp", "powerless", "faint"],
  beautiful: ["lovely", "stunning", "graceful", "radiant", "enchanting", "fair"],
  ugly: ["hideous", "plain", "unsightly", "dreadful", "ghastly", "repulsive"],
  good: ["kind", "noble", "generous", "gentle", "honest", "virtuous"],
  evil: ["wicked", "cruel", "vile", "sinister", "ruthless", "malicious"],
  silent: ["quiet", "still", "hushed", "mute", "wordless", "soundless"],
  shout: ["scream", "yell", "bellow", "shriek", "roar", "cry out"],
  hold: ["grip", "clutch", "grasp", "seize", "clasp", "carry"],
  open: ["unfold", "reveal", "uncover", "spread", "unlock", "part"],
  close: ["shut", "seal", "fasten", "cover", "slam", "latch"],
  come: ["arrive", "appear", "approach", "enter", "reach", "emerge"],
  go: ["leave", "depart", "vanish", "head out", "withdraw", "flee"],
  sit: ["perch", "settle", "squat", "rest", "lounge"],
  stand: ["rise", "tower", "remain", "straighten", "loom"],
  sleep: ["slumber", "doze", "rest", "drift off", "nap"],
  wake: ["awaken", "stir", "rise", "come to", "snap awake"],
  love: ["adore", "cherish", "treasure", "long for", "worship"],
  hate: ["loathe", "despise", "detest", "resent", "abhor"],
  tired: ["exhausted", "weary", "drained", "worn out", "sleepy"],
  sick: ["ill", "aching", "nauseous", "feverish", "ailing"],
  cold: ["chilly", "freezing", "icy", "frosty", "numb"],
  hot: ["scorching", "burning", "blazing", "searing", "sweltering"],
};

const TABLES: Record<ThesaurusLang, Readonly<Record<string, readonly string[]>>> = {
  id: THESAURUS_ID,
  en: THESAURUS_EN,
};

/** All headwords for a language (menu / "words we know" listing). */
export function thesaurusHeadwords(lang: ThesaurusLang): string[] {
  return Object.keys(TABLES[lang]);
}

function normalizeWord(word: string): string {
  return word.trim().toLowerCase().replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
}

function lookupIn(
  table: Readonly<Record<string, readonly string[]>>,
  normalized: string,
): { headword: string; synonyms: string[] } | null {
  const direct = table[normalized];
  if (direct) return { headword: normalized, synonyms: [...direct] };
  for (const [headword, synonyms] of Object.entries(table)) {
    if (synonyms.some((s) => s.toLowerCase() === normalized)) {
      return {
        headword,
        synonyms: [headword, ...synonyms.filter((s) => s.toLowerCase() !== normalized)],
      };
    }
  }
  return null;
}

/**
 * Synonyms for `word`. With no `lang`, Indonesian is searched
 * first, then English. Returns null when the word is unknown —
 * the editor should simply not offer the menu then.
 */
export function lookupSynonyms(
  word: string,
  lang?: ThesaurusLang,
): ThesaurusResult | null {
  const normalized = normalizeWord(word);
  if (!normalized) return null;
  const langs: ThesaurusLang[] = lang ? [lang] : ["id", "en"];
  for (const candidate of langs) {
    const hit = lookupIn(TABLES[candidate], normalized);
    if (hit) {
      return {
        word: normalized,
        lang: candidate,
        headword: hit.headword,
        synonyms: hit.synonyms.filter((s) => s.toLowerCase() !== normalized),
      };
    }
  }
  return null;
}

/** Convenience: just the synonym list, [] when unknown. */
export function synonymsFor(word: string, lang?: ThesaurusLang): string[] {
  return lookupSynonyms(word, lang)?.synonyms ?? [];
}
