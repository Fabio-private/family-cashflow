/**
 * CATEGORIZZAZIONE AUTOMATICA dei movimenti dell'estratto conto comune — modulo puro e testabile.
 *
 * Priorità:
 *   0. Amazon (Amazon / Amazon.it / AMZN / Prime / Marketplace) -> categoria dedicata "Amazon" (creata all'import se manca)
 *   1. Entrate: quote/giroconti dei genitori, assegno unico/INPS, stipendio
 *   2. Storico: esercente già visto sul conto comune -> categoria e beneficiario più frequenti
 *   3. Dizionario italiano di parole chiave (marchi e tipologie di negozio)
 *   4. Categoria assegnata dalla banca
 *   5. Fallback "Altro"
 * Ogni riga riceve SEMPRE una categoria. Le categorie app sono risolte per nome a runtime.
 */
import { normText, type StatementRow } from "./parseStatement";

type TxType = "expense" | "income";

export interface CategoryLike { id: string; name: string; type: TxType }
export interface MemberLike { id: string; name: string; role: string }
export interface HistoryItem {
    description: string | null;
    category_id: string | null;
    beneficiary_id: string | null;
    type: TxType;
}

export type Confidence = "high" | "medium" | "low";
export type SuggestionSource = "amazon" | "income" | "history" | "keyword" | "bank" | "fallback";

export interface Suggestion {
    type: TxType;
    /** id categoria; NEW_AMAZON_CATEGORY_ID se la categoria "Amazon" va creata all'import; null solo se la famiglia non ha categorie */
    categoryId: string | null;
    categoryName: string;
    /** null = Famiglia */
    beneficiaryId: string | null;
    /** Valorizzato solo quando il testo identifica il genitore (es. quota versata da Fabio) */
    payerId: string | null;
    description: string;
    confidence: Confidence;
    /** Motivo breve, in italiano: "Già visto 4 volte", "Supermercato", "Categoria banca" */
    reason: string;
    source: SuggestionSource;
}

export const AMAZON_CATEGORY_NAME = "Amazon";
/** Segnaposto: la categoria "Amazon" non esiste ancora e verrà creata al momento dell'import. */
export const NEW_AMAZON_CATEGORY_ID = "__new_amazon__";
/** Categorie "Altro" virtuali: create all'import se la famiglia non le ha (mai ripiegare su una categoria a caso). */
export const NEW_OTHER_EXPENSE_ID = "__new_other_expense__";
export const NEW_OTHER_INCOME_ID = "__new_other_income__";
/** Categorie che l'import crea al bisogno: id virtuale → nome e tipo. */
export const VIRTUAL_CATEGORIES: Record<string, { name: string; type: "expense" | "income" }> = {
    [NEW_AMAZON_CATEGORY_ID]: { name: AMAZON_CATEGORY_NAME, type: "expense" },
    [NEW_OTHER_EXPENSE_ID]: { name: "Altro", type: "expense" },
    [NEW_OTHER_INCOME_ID]: { name: "Altre entrate", type: "income" },
};

// ---------------------------------------------------------------------------
// Testo e chiavi esercente
// ---------------------------------------------------------------------------

/** Testo normalizzato per la ricerca di parole intere: solo lettere/cifre separate da spazio. */
const haystack = (...parts: (string | null | undefined)[]) =>
    ` ${normText(parts.filter(Boolean).join(" ")).replace(/[^a-z0-9&]+/g, " ").trim()} `;

const hasWord = (hay: string, kw: string) => hay.includes(` ${kw} `);

const KEY_STOPWORDS = new Set([
    // generiche
    "pagamento", "pos", "tramite", "effettuato", "su", "estero", "carta", "presso", "mediante", "acquisto",
    "supermercato", "superstore", "ipermercato", "market", "minimarket", "negozio", "store", "shop", "punto", "vendita",
    "di", "del", "della", "dei", "da", "e", "la", "il", "lo", "le", "al", "alla", "the", "and", "of",
    "sp", "spa", "srl", "snc", "sas", "srls", "ltd", "retail", "group", "italia", "via", "vi", "n", "com", "www", "it",
    // città frequenti
    "ravenna", "milano", "milan", "roma", "bologna", "torino", "napoli", "firenze", "rimini", "cesena", "forli",
    "faenza", "lugo", "cervia", "ferrara", "modena", "parma", "imola", "riccione", "luxembourg", "dublin",
]);

/**
 * "Supermercato Conad Galil Vi" -> { full: "conad galil", first: "conad" }
 * Minuscolo, senza numeri/punteggiatura/città/parole generiche, prime 2 parole significative.
 */
export function merchantKey(description: string | null | undefined): { full: string; first: string } {
    const tokens = normText(description)
        .replace(/[^a-z0-9 ]+/g, " ")
        .split(" ")
        .filter(t => t.length >= 2 && !/^\d+$/.test(t) && !KEY_STOPWORDS.has(t));
    return { full: tokens.slice(0, 2).join(" "), first: tokens[0] ?? "" };
}

// ---------------------------------------------------------------------------
// Concetti -> categorie app (risolte per nome)
// ---------------------------------------------------------------------------

type Concept =
    | "groceries" | "health" | "restaurant" | "transport" | "leisure" | "bills" | "home" | "kids"
    | "pets" | "clothing" | "gifts" | "fees" | "other"
    | "transferIn" | "benefit" | "salary" | "refund" | "otherIncome";

const CONCEPT_NAMES: Record<Concept, string[]> = {
    groceries: ["alimentari", "spesa", "supermercato", "generi alimentari", "cibo", "alimenti"],
    health: ["salute", "farmacia", "medicine", "sanita", "spese mediche", "benessere"],
    restaurant: ["ristorante", "ristoranti", "ristorazione", "bar", "pranzi e cene", "mangiare fuori", "cene"],
    transport: ["trasporti", "trasporto", "auto", "carburante", "benzina", "mobilita", "macchina"],
    leisure: ["svago", "tempo libero", "intrattenimento", "divertimento", "abbonamenti", "hobby"],
    bills: ["bollette", "bolletta", "utenze", "utenze e bollette"],
    home: ["casa", "arredamento", "manutenzione casa", "spese casa"],
    kids: ["istruzione", "scuola", "figli", "bambini", "infanzia", "asilo"],
    pets: ["animali", "animale", "cane", "pet", "veterinario"],
    clothing: ["abbigliamento", "vestiti", "scarpe", "moda"],
    gifts: ["regali", "regalo"],
    fees: ["spese bancarie", "commissioni", "banca"],
    other: ["altro", "altre spese", "varie"],
    transferIn: ["giroconto (entrata)", "giroconto entrata", "giroconto", "quota", "quote"],
    benefit: ["assegno unico", "assegno", "bonus", "inps", "bonus/regali"],
    salary: ["stipendio", "stipendi", "reddito"],
    refund: ["rimborsi", "rimborso", "cashback"],
    otherIncome: ["altro", "altre entrate", "varie"],
};

const FALLBACK: Partial<Record<Concept, Concept>> = {
    restaurant: "leisure",
    bills: "home",
    fees: "other",
    refund: "otherIncome",
    salary: "otherIncome",
    benefit: "otherIncome",
    transferIn: "otherIncome",
};

const CONCEPT_TYPE = (c: Concept): TxType =>
    c === "transferIn" || c === "benefit" || c === "salary" || c === "refund" || c === "otherIncome" ? "income" : "expense";

/** Risolve un concetto in una categoria reale della famiglia (match esatto, poi "contiene", poi fallback). */
export function createCategoryResolver(categories: CategoryLike[]) {
    const norm = categories.map(c => ({ c, n: normText(c.name) }));
    const cache = new Map<string, CategoryLike | null>();

    const direct = (concept: Concept): CategoryLike | null => {
        const type = CONCEPT_TYPE(concept);
        const pool = norm.filter(x => x.c.type === type);
        const names = CONCEPT_NAMES[concept];
        for (const name of names) {
            const hit = pool.find(x => x.n === name);
            if (hit) return hit.c;
        }
        for (const name of names) {
            const hit = pool.find(x => ` ${x.n.replace(/[^a-z0-9]+/g, " ")} `.includes(` ${name} `));
            if (hit) return hit.c;
        }
        return null;
    };

    const resolve = (concept: Concept): CategoryLike | null => {
        if (cache.has(concept)) return cache.get(concept) ?? null;
        let cur: Concept | undefined = concept;
        let found: CategoryLike | null = null;
        const seen = new Set<Concept>();
        while (cur && !found && !seen.has(cur)) {
            seen.add(cur);
            found = direct(cur);
            cur = FALLBACK[cur];
        }
        if (!found) {
            // MAI la prima categoria disponibile (es. "Abbigliamento" in ordine alfabetico):
            // si usa "Altro"/"Altre entrate", creata all'import se non esiste.
            const type = CONCEPT_TYPE(concept);
            found = direct(type === "income" ? "otherIncome" : "other")
                ?? (type === "income"
                    ? { id: NEW_OTHER_INCOME_ID, ...VIRTUAL_CATEGORIES[NEW_OTHER_INCOME_ID] }
                    : { id: NEW_OTHER_EXPENSE_ID, ...VIRTUAL_CATEGORIES[NEW_OTHER_EXPENSE_ID] });
        }
        cache.set(concept, found);
        return found;
    };

    const amazon = categories.find(c => c.type === "expense" && normText(c.name) === "amazon") ?? null;
    return { resolve, amazon };
}

// ---------------------------------------------------------------------------
// Dizionario parole chiave
// ---------------------------------------------------------------------------

interface KeywordRule {
    concept: Concept;
    reason: string;
    keywords: string[];
    /** "pet": beneficiario = l'unico animale della famiglia */
    beneficiary?: "pet";
    /** Parole generiche: se la banca indica una categoria diversa, vince la banca */
    weak?: boolean;
}

const RULES: KeywordRule[] = [
    {
        concept: "pets", reason: "Animali", beneficiary: "pet",
        keywords: ["veterinario", "veterinaria", "clinica veterinaria", "ambulatorio veterinario", "arcaplanet", "zooplus",
            "maxi zoo", "maxizoo", "isola dei tesori", "zoomegastore", "petstore", "pet store", "toelettatura", "pet shop"],
    },
    {
        concept: "groceries", reason: "Supermercato",
        keywords: ["esselunga", "conad", "coop", "ipercoop", "lidl", "eurospar", "despar", "interspar", "spar", "carrefour",
            "pam", "panorama", "aldi", "penny", "md", "eurospin", "famila", "naturasi", "sigma", "crai", "tigre", "decò", "deco",
            "bennet", "iperal", "simply", "todis", "a&o", "alimentari", "fruttivendolo", "frutta", "macelleria",
            "panificio", "forno", "salumeria", "pescheria", "said", "prozis", "supermercato", "superstore", "ipermercato"],
    },
    { concept: "groceries", reason: "Alimentari", weak: true, keywords: ["bio", "iper", "market", "minimarket"] },
    {
        concept: "health", reason: "Salute",
        keywords: ["farmacia", "farmacie", "parafarmacia", "medico", "medica", "medici", "ospedale", "ausl", "asl", "ticket",
            "dentista", "odontoiatrico", "ottica", "ottico", "salmoiraghi", "grandvision", "laboratorio analisi", "poliambulatorio",
            "pediatra", "fisioterapia", "sanitaria", "clinica"],
    },
    {
        concept: "restaurant", reason: "Ristorante/bar",
        keywords: ["ristorante", "ristorazione", "trattoria", "osteria", "pizzeria", "pizza", "gelateria", "gelato", "sushi",
            "mcdonald", "mcdonalds", "burger", "burger king", "kfc", "poke", "piadineria", "piadina", "pasticceria", "caffe",
            "caffetteria", "autogrill", "roadhouse", "old wild west", "deliveroo", "just eat", "glovo", "papilla", "kebab", "braceria"],
    },
    { concept: "restaurant", reason: "Bar", weak: true, keywords: ["bar", "pub", "bistrot"] },
    {
        concept: "transport", reason: "Carburante/trasporti",
        keywords: ["eni", "enilive", "q8", "esso", "ip", "tamoil", "agip", "api", "gpl", "metano", "distributore", "carburanti",
            "carburante", "benzina", "stazione di servizio", "autostrade", "autostrada", "telepass", "trenitalia", "italo",
            "parcheggio", "parking", "easypark", "mycicero", "start romagna", "taxi", "uber", "freenow", "bolt", "welcomepickups", "cabify", "lyft", "ryanair", "easyjet",
            "officina", "gommista", "revisione", "autolavaggio"],
    },
    {
        concept: "leisure", reason: "Abbonamento/svago",
        keywords: ["netflix", "spotify", "spotifyit", "bagno", "lido", "beach", "stabilimento balneare", "piscina", "hotel", "albergo", "b&b", "airbnb", "booking", "agriturismo", "campeggio", "disney", "disney plus", "prime video", "dazn", "now tv", "nowtv", "sky", "cinema",
            "uci", "the space", "apple com bill", "itunes", "google play", "playstation", "nintendo", "steam", "youtube",
            "teatro", "museo", "parco", "mirabilandia", "piscina", "palestra"],
    },
    {
        concept: "home", reason: "Casa",
        keywords: ["ikea", "leroy merlin", "leroy", "brico", "bricocenter", "bricoman", "obi", "happy casa", "maison du monde",
            "maisons du monde", "tiger", "flying tiger", "action", "tedi", "ferramenta", "casa", "mondo convenienza",
            "euronics", "mediaworld", "unieuro", "expert", "comet", "acqua e sapone", "tigota", "caddy", "risparmio casa"],
    },
    {
        concept: "bills", reason: "Bolletta",
        keywords: ["enel", "hera", "a2a", "iren", "plenitude", "sorgenia", "edison", "acea", "acqua", "gas", "luce",
            "condominio", "tim", "vodafone", "iliad", "fastweb", "windtre", "wind", "ho mobile", "kena", "very mobile",
            "tari", "bolletta", "octopus", "octopus energy", "e on", "eon", "illumia", "engie", "green network"],
    },
    {
        concept: "kids", reason: "Figli",
        keywords: ["prenatal", "chicco", "scuola", "asilo", "nido", "mensa", "libreria", "cartoleria", "giochi", "toys",
            "toys center", "giocattoli", "imaginarium", "lego", "la feltrinelli", "feltrinelli", "mondadori", "giunti"],
    },
    {
        concept: "clothing", reason: "Abbigliamento",
        keywords: ["zara", "h&m", "hm", "ovs", "decathlon", "calzedonia", "intimissimi", "tezenis", "benetton", "primark",
            "kiabi", "terranova", "bershka", "pull and bear", "stradivarius", "mango", "pittarello", "scarpe", "footlocker",
            "foot locker", "piazza italia", "original marines", "coin", "upim", "shein", "abbigliamento", "calzature", "pepco", "globo", "kik", "kik tessili", "luis evolution", "primark", "benetton", "intimissimi", "tezenis"],
    },
    { concept: "fees", reason: "Spese bancarie", keywords: ["commissioni", "commissione", "canone", "imposta di bollo", "bollo", "spese tenuta conto", "competenze"] },
];

/** Amazon: categoria dedicata, sopra lo storico. */
const AMAZON_RE = / (amazon|amzn|amazon it|amazon prime|prime video amazon|amazon marketplace|amz) /;

function matchRule(hay: string): KeywordRule | null {
    // Prima le parole chiave "forti" (marchi, tipologie), poi quelle generiche
    for (const weak of [false, true]) {
        for (const rule of RULES) {
            if (!!rule.weak !== weak) continue;
            if (rule.keywords.some(kw => hasWord(hay, normText(kw).replace(/[^a-z0-9&]+/g, " ").trim()))) return rule;
        }
    }
    return null;
}

// ---------------------------------------------------------------------------
// Categoria banca -> concetto
// ---------------------------------------------------------------------------

export function bankCategoryConcept(bankCategory: string): Concept | null {
    const b = normText(bankCategory);
    if (!b || /altre uscite|altre entrate|^altro|non categorizzat|varie/.test(b)) return null;
    if (/alimentar|supermercat|spesa/.test(b)) return "groceries";
    if (/farmac|salute|medic|sanit|benessere/.test(b)) return "health";
    if (/ristorant|\bbar\b|caffe|pasti/.test(b)) return "restaurant";
    if (/carbur|trasport|autostrad|pedagg|parchegg|mobilita|\bauto\b|viaggi/.test(b)) return "transport";
    if (/tv|internet|telefon|utenz|bollett|luce|gas|acqua|energia/.test(b)) return "bills";
    if (/infanzia|istruzione|scuola|figli|bambin/.test(b)) return "kids";
    if (/animal/.test(b)) return "pets";
    if (/abbigliam|vestiti|calzat|moda/.test(b)) return "clothing";
    if (/casa|arredam|elettrodomest|manutenz/.test(b)) return "home";
    if (/svago|tempo libero|spettacol|sport|cultura|hobby|abbonament/.test(b)) return "leisure";
    if (/regal/.test(b)) return "gifts";
    if (/commission|bancari|interessi/.test(b)) return "fees";
    return null;
}

// ---------------------------------------------------------------------------
// Categorizzatore
// ---------------------------------------------------------------------------

export interface CategorizeContext {
    categories: CategoryLike[];
    members: MemberLike[];
    /** Movimenti passati della famiglia sul conto comune */
    history: HistoryItem[];
}

type Combo = { categoryId: string; beneficiaryId: string | null; count: number };

function buildHistoryIndex(history: HistoryItem[], validCategory: (id: string, type: TxType) => boolean) {
    const full = new Map<string, Map<string, Combo>>();
    const first = new Map<string, Map<string, Combo>>();
    const add = (idx: Map<string, Map<string, Combo>>, key: string, h: HistoryItem) => {
        if (!key || !h.category_id) return;
        const k = `${h.type}|${key}`;
        const combos = idx.get(k) ?? new Map<string, Combo>();
        const ck = `${h.category_id}|${h.beneficiary_id ?? ""}`;
        const c = combos.get(ck) ?? { categoryId: h.category_id, beneficiaryId: h.beneficiary_id, count: 0 };
        c.count++;
        combos.set(ck, c);
        idx.set(k, combos);
    };
    for (const h of history) {
        if (!h.category_id || !validCategory(h.category_id, h.type)) continue;
        const desc = normText(h.description);
        if (!desc || desc.startsWith("pareggio spese")) continue;
        const key = merchantKey(h.description);
        add(full, key.full, h);
        if (key.first.length >= 4) add(first, key.first, h);
    }

    const pick = (combos: Map<string, Combo>) => {
        const byCat = new Map<string, number>();
        let total = 0;
        combos.forEach(c => {
            byCat.set(c.categoryId, (byCat.get(c.categoryId) ?? 0) + c.count);
            total += c.count;
        });
        const [catId, catCount] = [...byCat.entries()].sort((a, b) => b[1] - a[1])[0];
        const ben = [...combos.values()].filter(c => c.categoryId === catId).sort((a, b) => b.count - a.count)[0];
        return { categoryId: catId, beneficiaryId: ben.beneficiaryId, count: catCount, total };
    };

    return (type: TxType, description: string) => {
        const key = merchantKey(description);
        const hit = (key.full && full.get(`${type}|${key.full}`)) || (key.first.length >= 4 && first.get(`${type}|${key.first}`)) || null;
        return hit ? pick(hit) : null;
    };
}

/** Crea la funzione di categorizzazione per una famiglia (indici costruiti una volta sola). */
export function createCategorizer(ctx: CategorizeContext) {
    const { resolve, amazon } = createCategoryResolver(ctx.categories);
    const catById = new Map(ctx.categories.map(c => [c.id, c]));
    const parents = ctx.members.filter(m => m.role === "parent");
    const pets = ctx.members.filter(m => m.role === "pet");
    const history = buildHistoryIndex(ctx.history, (id, type) => catById.get(id)?.type === type);

    const make = (
        type: TxType,
        cat: CategoryLike | null,
        rest: Omit<Suggestion, "type" | "categoryId" | "categoryName">,
    ): Suggestion => ({
        type,
        categoryId: cat?.id ?? null,
        categoryName: cat?.name ?? "Altro",
        ...rest,
    });

    return function categorize(row: Pick<StatementRow, "amount" | "merchant" | "rawText" | "bankCategory">): Suggestion {
        const type: TxType = row.amount < 0 ? "expense" : "income";
        const hay = haystack(row.merchant, row.rawText);
        const description = row.merchant || "Movimento bancario";
        const base = { beneficiaryId: null, payerId: null, description };

        // 0. Amazon: sempre nella sua categoria (anche sopra lo storico)
        if (type === "expense" && AMAZON_RE.test(hay)) {
            return {
                type,
                categoryId: amazon?.id ?? NEW_AMAZON_CATEGORY_ID,
                categoryName: amazon?.name ?? AMAZON_CATEGORY_NAME,
                ...base,
                description: "Amazon",
                confidence: "high",
                reason: "Amazon",
                source: "amazon",
            };
        }

        // 1. Entrate riconoscibili dal testo
        if (type === "income") {
            // Se il mittente è noto ("Bonifico da X") si guarda solo quello: nel dettaglio
            // del bonifico compaiono come beneficiari entrambi i genitori.
            const sender = row.merchant.match(/^bonifico da\s+(.+)$/i)?.[1];
            const senderHay = sender ? haystack(sender) : hay;
            const parent = parents.find(p => {
                const n = normText(p.name).replace(/[^a-z0-9 ]+/g, " ").trim();
                return n.length >= 2 && hasWord(senderHay, n);
            });
            const isTransfer = /( giroconto | girofondi | quota | ricarica | versamento )/.test(hay);
            if (parent || isTransfer) {
                return make(type, resolve("transferIn"), {
                    ...base,
                    payerId: parent?.id ?? null,
                    description: parent ? `Giroconto da ${parent.name}` : description,
                    confidence: parent ? "high" : "medium",
                    reason: parent ? `Quota di ${parent.name}` : "Giroconto",
                    source: "income",
                });
            }
            if (/( assegno unico | assegno | inps | assegni familiari )/.test(hay)) {
                return make(type, resolve("benefit"), { ...base, description: "Assegno unico", confidence: "high", reason: "Assegno unico/INPS", source: "income" });
            }
            if (/( stipendio | emolumenti | retribuzione | cedolino )/.test(hay)) {
                return make(type, resolve("salary"), { ...base, confidence: "medium", reason: "Stipendio", source: "income" });
            }
            if (/( rimborso | storno | cashback | reso )/.test(hay) || AMAZON_RE.test(hay)) {
                return make(type, resolve("refund"), { ...base, confidence: "medium", reason: "Rimborso", source: "income" });
            }
        }

        // 2. Storico della famiglia
        const seen = history(type, description);
        if (seen) {
            const cat = catById.get(seen.categoryId) ?? null;
            const strong = seen.count >= 2 && seen.count / seen.total >= 0.6;
            return make(type, cat, {
                ...base,
                beneficiaryId: seen.beneficiaryId,
                confidence: strong ? "high" : "medium",
                reason: seen.count === 1 ? "Già visto 1 volta" : `Già visto ${seen.count} volte`,
                source: "history",
            });
        }

        if (type === "income") {
            return make(type, resolve("otherIncome"), { ...base, confidence: "low", reason: "Entrata", source: "fallback" });
        }

        // 3. Dizionario + 4. categoria banca
        const rule = matchRule(hay);
        const bankConcept = bankCategoryConcept(row.bankCategory);
        if (rule && !(rule.weak && bankConcept && bankConcept !== rule.concept)) {
            const agrees = !bankConcept || bankConcept === rule.concept;
            return make(type, resolve(rule.concept), {
                ...base,
                beneficiaryId: rule.beneficiary === "pet" && pets.length === 1 ? pets[0].id : null,
                confidence: rule.weak ? "medium" : agrees ? "high" : "medium",
                reason: rule.reason,
                source: "keyword",
            });
        }
        if (bankConcept) {
            return make(type, resolve(bankConcept), {
                ...base,
                beneficiaryId: bankConcept === "pets" && pets.length === 1 ? pets[0].id : null,
                confidence: "medium",
                reason: "Categoria banca",
                source: "bank",
            });
        }

        // 5. Nessun indizio
        const transferOut = /( bonifico | sepa | disposizione )/.test(hay);
        const cash = /( prelievo | prelevamento | atm | bancomat )/.test(hay);
        return make(type, resolve("other"), {
            ...base,
            confidence: "low",
            reason: transferOut ? "Bonifico" : cash ? "Prelievo" : "Non riconosciuto",
            source: "fallback",
        });
    };
}

export type Categorizer = ReturnType<typeof createCategorizer>;
