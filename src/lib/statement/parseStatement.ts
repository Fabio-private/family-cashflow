/**
 * PARSER ESTRATTO CONTO (conto comune) — modulo puro, usabile anche da Node (test).
 *
 * Pensato per l'export "Lista operazioni" di Fideuram, ma robusto ad altri formati:
 * - cerca la riga di intestazione per NOME colonna (case/spazi/accenti insensibile);
 * - supporta importo unico con segno oppure colonne separate Dare/Avere, Entrate/Uscite;
 * - date come seriale Excel, dd/MM/yyyy, dd/MM/yy, M/d/yy (formato US dell'export con raw:false), yyyy-MM-dd;
 * - importi numerici o stringhe in formato italiano/inglese.
 * Se l'intestazione non viene trovata, `parseStatementFile` ripiega sul parser generico esistente.
 */
import * as XLSX from "xlsx";

export interface StatementRow {
    id: string;
    /** yyyy-MM-dd (data locale) */
    date: string;
    /** Con segno: negativo = uscita */
    amount: number;
    /** Esercente / controparte "pulito", es. "Esselunga" */
    merchant: string;
    /** Testo originale (operazione + dettagli) per ricerche e categorizzazione */
    rawText: string;
    /** Categoria assegnata dalla banca (può essere vuota) */
    bankCategory: string;
    /** Ultime 2 cifre della carta usata, se presenti (es. "63") */
    cardSuffix?: string;
    /** false = movimento "NON CONTABILIZZATO" (in attesa) */
    booked: boolean;
}

export interface ParsedStatement {
    rows: StatementRow[];
    /** "header" = colonne riconosciute per nome; "generic" = parser di ripiego */
    source: "header" | "generic";
    /** Date minima e massima dei movimenti (yyyy-MM-dd), null se vuoto */
    from: string | null;
    to: string | null;
}

type Cell = string | number | boolean | Date | null | undefined;

// ---------------------------------------------------------------------------
// Normalizzazione testo
// ---------------------------------------------------------------------------

/** minuscolo, senza accenti, spazi compattati */
export const normText = (s: unknown) =>
    String(s ?? "")
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();

// ---------------------------------------------------------------------------
// Intestazione
// ---------------------------------------------------------------------------

type ColKey = "date" | "operation" | "details" | "account" | "booked" | "category" | "amount" | "debit" | "credit";

/** Nomi accettati per ogni colonna, in ordine di preferenza (già normalizzati). */
const HEADER_NAMES: Record<ColKey, string[]> = {
    date: ["data", "data operazione", "data contabile", "data movimento", "data registrazione", "date", "data valuta"],
    operation: ["operazione", "descrizione operazione", "causale", "tipo operazione", "causale abi"],
    details: ["dettagli", "dettaglio", "descrizione", "descrizione estesa", "note", "beneficiario/ordinante", "controparte"],
    account: ["conto o carta", "conto", "carta", "rapporto"],
    booked: ["contabilizzazione", "stato", "stato operazione"],
    category: ["categoria", "categorie", "categoria banca"],
    amount: ["importo", "importo (eur)", "importo eur", "importo in euro", "amount", "movimento"],
    debit: ["dare", "uscite", "addebiti", "addebito", "importo dare"],
    credit: ["avere", "entrate", "accrediti", "accredito", "importo avere"],
};

type ColumnMap = Partial<Record<ColKey, number>>;

function matchHeader(row: Cell[]): ColumnMap | null {
    const cells = row.map(c => normText(c).replace(/[:.]$/, ""));
    const map: ColumnMap = {};
    (Object.keys(HEADER_NAMES) as ColKey[]).forEach(key => {
        for (const name of HEADER_NAMES[key]) {
            const idx = cells.findIndex((c, i) => c === name && !Object.values(map).includes(i));
            if (idx >= 0) {
                map[key] = idx;
                return;
            }
        }
    });
    const hasAmount = map.amount !== undefined || map.debit !== undefined || map.credit !== undefined;
    const hasText = map.operation !== undefined || map.details !== undefined;
    return map.date !== undefined && hasAmount && hasText ? map : null;
}

// ---------------------------------------------------------------------------
// Date
// ---------------------------------------------------------------------------

const pad2 = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad2(m)}-${pad2(d)}`;
const validYMD = (y: number, m: number, d: number) => {
    if (!(y > 1900 && y < 2200 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return false;
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
};

/** Seriale Excel -> yyyy-MM-dd (calendario locale, nessun fuso orario coinvolto). */
export function excelSerialToISO(serial: number): string | null {
    if (!Number.isFinite(serial) || serial < 20000 || serial > 80000) return null;
    const p = XLSX.SSF.parse_date_code(serial);
    return p && validYMD(p.y, p.m, p.d) ? iso(p.y, p.m, p.d) : null;
}

/** Ordine giorno/mese per le date con "/" o ".": deciso sull'intera colonna. */
export type DayMonthOrder = "dmy" | "mdy";

const SLASH_DATE = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})(?:\s.*)?$/;

/**
 * Rileva se una colonna di date testuali è in formato US (M/d/yy) o italiano (d/M/yy).
 * Se almeno una data ha il secondo numero > 12 (e il primo ≤ 12) è US; altrimenti italiano.
 */
export function detectDayMonthOrder(values: Cell[]): DayMonthOrder {
    let us = 0;
    let it = 0;
    for (const v of values) {
        if (typeof v !== "string") continue;
        const m = v.trim().match(SLASH_DATE);
        if (!m) continue;
        const a = Number(m[1]);
        const b = Number(m[2]);
        if (b > 12 && a <= 12) us++;
        else if (a > 12 && b <= 12) it++;
    }
    return us > it ? "mdy" : "dmy";
}

export function parseDateCell(v: Cell, order: DayMonthOrder = "dmy"): string | null {
    if (v === null || v === undefined || v === "") return null;
    if (v instanceof Date) return isNaN(v.getTime()) ? null : iso(v.getFullYear(), v.getMonth() + 1, v.getDate());
    if (typeof v === "number") return excelSerialToISO(v);
    const s = String(v).trim();
    if (/^\d{5}(\.\d+)?$/.test(s)) return excelSerialToISO(Number(s));

    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) {
        const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
        return validYMD(y, mo, d) ? iso(y, mo, d) : null;
    }
    m = s.match(SLASH_DATE);
    if (m) {
        let a = Number(m[1]);
        let b = Number(m[2]);
        let y = Number(m[3]);
        if (m[3].length === 2) y += y < 70 ? 2000 : 1900;
        // L'ordine della colonna vale salvo date impossibili (es. 31/01 letta come mdy)
        let [d, mo] = order === "mdy" ? [b, a] : [a, b];
        if (mo > 12 && d <= 12) [d, mo] = [mo, d];
        a = d;
        b = mo;
        return validYMD(y, b, a) ? iso(y, b, a) : null;
    }
    return null;
}

// ---------------------------------------------------------------------------
// Importi
// ---------------------------------------------------------------------------

/** 12 | "-12,50" | "1.234,56" | "1,234.56" | "€ -30.41" | "(12,00)" -> numero (NaN se non valido) */
export function parseAmountCell(v: Cell): number {
    if (v === null || v === undefined || v === "") return NaN;
    if (typeof v === "number") return v;
    let s = String(v).trim().replace(/[€$£\s ]|EUR/gi, "");
    let neg = false;
    if (/^\(.*\)$/.test(s)) {
        neg = true;
        s = s.slice(1, -1);
    }
    if (s.endsWith("-")) {
        neg = true;
        s = s.slice(0, -1);
    }
    if (!/^[-+]?[\d.,]+$/.test(s)) return NaN;
    const lastDot = s.lastIndexOf(".");
    const lastComma = s.lastIndexOf(",");
    if (lastDot !== -1 && lastComma !== -1) {
        const dec = lastDot > lastComma ? "." : ",";
        const thousands = dec === "." ? "," : ".";
        s = s.split(thousands).join("").replace(dec, ".");
    } else if (lastComma !== -1) {
        s = (s.match(/,/g) || []).length > 1 ? s.split(",").join("") : s.replace(",", ".");
    } else if (lastDot !== -1 && (s.match(/\./g) || []).length > 1) {
        s = s.split(".").join("");
    } else if (lastDot !== -1 && /^[-+]?\d{1,3}\.\d{3}$/.test(s)) {
        // "1.234" senza decimali: in un estratto italiano è quasi sempre migliaia
        s = s.replace(".", "");
    }
    const n = parseFloat(s);
    return neg ? -Math.abs(n) : n;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

// ---------------------------------------------------------------------------
// Pulizia esercente
// ---------------------------------------------------------------------------

/** Operazioni "contenitore": l'esercente vero è nei dettagli. */
const GENERIC_OPERATION = /^(pagamento|pagam\.?|acquisto|addebito|operazione|transazione)\b.*\b(pos|carta|estero|contactless|online|bancomat)\b|^(pagamento|acquisto)( carta| pos)?$|^pos\b/i;

/** Città frequenti negli export (rimosse in coda all'esercente). */
const CITIES = new Set([
    "ravenna", "milano", "milan", "roma", "rome", "bologna", "torino", "napoli", "firenze", "venezia", "genova",
    "verona", "padova", "rimini", "cesena", "forli", "faenza", "lugo", "cervia", "ferrara", "modena", "parma",
    "reggio", "imola", "riccione", "cesenatico", "bergamo", "brescia", "trieste", "bari", "palermo", "catania",
    "luxembourg", "lussemburgo", "dublin", "dublino", "amsterdam", "london", "londra", "paris", "parigi",
    "italia", "italy", "it", "ita", "irl", "lux", "nld", "gbr", "fra", "deu", "esp",
]);

/** Suffissi societari e parole di indirizzo troncate. */
const TRAILING_NOISE = new Set([
    "sp", "spa", "s.p.a", "s.p.a.", "srl", "s.r.l", "s.r.l.", "snc", "sas", "srls", "ltd", "llc", "inc", "gmbh", "sa", "bv", "sarl", "eu",
    "retail", "group", "italia", "via", "vi", "v", "viale", "piazza", "p.zza", "corso", "c.so", "n", "n.", "nr", "c",
]);

const LOWER_WORDS = new Set(["di", "del", "della", "dei", "delle", "da", "e", "la", "il", "lo", "le", "al", "alla", "in"]);

function titleCase(s: string): string {
    return s
        .split(" ")
        .filter(Boolean)
        .map((w, i) => {
            if (/\d/.test(w) || /^[A-Z&]{2,3}$/.test(w) && /&/.test(w)) return w.toUpperCase(); // D224, H&M
            const lw = w.toLowerCase();
            if (i > 0 && LOWER_WORDS.has(lw)) return lw;
            return lw.charAt(0).toUpperCase() + lw.slice(1);
        })
        .join(" ");
}

/**
 * "EFFETTUATO IL 25/01/2026 ALLE ORE 1811 MEDIANTE LA CARTA 4138 XXXX XXXX XX63 PRESSO Esselunga Ravenna Ravenna" -> "Esselunga"
 * "FARMACIA COMUNALE N. 10 VIA27/010934 Carta N.4138 XXXX XXXX XX55ABI 06270 COD.3081609/000165" -> "Farmacia Comunale"
 * "NETFLIX.COM Milan" -> "Netflix" · "Lidl 357" -> "Lidl" · "Amazon.it" -> "Amazon"
 */
export function cleanMerchant(input: string): string {
    let s = String(input ?? "").replace(/\s+/g, " ").trim();
    if (!s) return "";

    // "EFFETTUATO IL … PRESSO <esercente>"
    const presso = s.match(/\bpresso\s+(.+)$/i);
    if (presso && /^effettuat/i.test(s)) s = presso[1];

    s = s
        .replace(/\([a-z]{2}\)/gi, " ") // "(ra)" sigla provincia
        .replace(/\.(?:euo?|com|it)\d{4,}\b/gi, "") // "Bolt.euo2612101220"
        .replace(/\s+(?:via|viale|v\.le|piazza|p\.za|p\.zza|corso|c\.so|largo|strada|loc\.?)\s.*$/i, "") // indirizzo
        .replace(/\s*carta\s*n\.?\s*\d.*$/i, "") // "Carta N.4138 XXXX…" e tutto ciò che segue
        .replace(/\bABI\s*\d.*$/i, "")
        .replace(/\bCOD\.?\s*\d.*$/i, "")
        .replace(/\d{2}\/\d{4,}.*$/, "") // "VIA27/010934" (data/ora attaccata)
        .replace(/\b\d{4}\s+x{4}\s+x{4}\s+x{2}\d{2}\b/gi, "")
        .replace(/\b(www\.)/gi, "")
        .replace(/\.(com|it|eu|de|fr|es|co\.uk|net|org)\b/gi, "")
        .replace(/\*/g, " ")
        .replace(/[,;:]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    // Token troncato dall'export ("Lor..") e numeri civici / punto vendita
    let tokens = s.split(" ").filter(Boolean);
    tokens = tokens.filter((t, i) => !(i === tokens.length - 1 && /\.\.+$/.test(t)));
    tokens = tokens
        .map(t => t.replace(/\.+$/, ""))
        .filter(t => t && !/^\d+([/.-]\d+)*$/.test(t) && !/^n\.?\d*$/i.test(t) && !/^#\d+$/.test(t))
        // codici punto vendita misti lettere+cifre ("IT0494", "I049", "SUD45"), tranne la prima parola
        .filter((t, i) => i === 0 || !(/\d/.test(t) && /[a-z]/i.test(t)));

    // Coda: città, suffissi societari, indirizzi troncati (lasciando almeno una parola)
    const isNoise = (t: string) => CITIES.has(t.toLowerCase()) || TRAILING_NOISE.has(t.toLowerCase());
    let changed = true;
    while (changed && tokens.length > 1) {
        changed = false;
        const last = tokens[tokens.length - 1];
        // Parola ripetuta in coda ("Ravenna Ravenna", "Cervia Cervia"): è la città
        if (tokens.length > 2 && last.toLowerCase() === tokens[tokens.length - 2].toLowerCase()) {
            tokens.splice(-2, 2);
            changed = true;
        } else if (isNoise(last)) {
            tokens.pop();
            changed = true;
        }
    }
    // Prefissi generici quando c'è un nome dopo
    while (tokens.length > 1 && /^(supermercato|ipermercato|minimarket|market|negozio|punto|pv|pdv)$/i.test(tokens[0])) tokens.shift();

    return titleCase(tokens.join(" ")).slice(0, 60);
}

/** Controparte di un bonifico/giroconto, se riconoscibile nel testo. */
function extractCounterparty(text: string): string | null {
    const patterns = [
        /\b(?:ord(?:inante)?|da)[:.]?\s+([A-Za-z][A-Za-z' .]{2,40}?)(?=\s+(?:causale|cro|trn|iban|ric|bic|data|a favore|per|$)|[,;]|$)/i,
        /\b(?:a favore di|benef(?:iciario)?|a)[:.]?\s+([A-Za-z][A-Za-z' .]{2,40}?)(?=\s+(?:causale|cro|trn|iban|bic|data|per|$)|[,;]|$)/i,
    ];
    for (const re of patterns) {
        const m = text.match(re);
        if (m) {
            const name = cleanMerchant(m[1]);
            if (name.length >= 3) return name;
        }
    }
    return null;
}

/** Toglie forme societarie e il token troncato finale ("Amazon Payments Europe S.C.A. AMAZO"). */
function stripCompany(name: string): string {
    return String(name ?? "")
        .replace(/\b(s\.?\s?c\.?\s?a|s\.?\s?p\.?\s?a|s\.?\s?r\.?\s?l|s\.?\s?a\.?\s?r\.?\s?l|s\.?\s?n\.?\s?c|s\.?\s?a\.?\s?s|societa'?\b.*|soc\.?\s?coop.*|eu\s+s\.?\s?a\.?\s?r\.?\s?l)\.?(?=\s|$).*$/i, "")
        .replace(/\s+/g, " ")
        .trim();
}

/** Sceglie tra "Operazione" e "Dettagli" il testo che contiene l'esercente e lo pulisce. */
export function pickMerchant(operation: string, details: string): string {
    const op = String(operation ?? "").trim();
    const det = String(details ?? "").trim();
    const both = `${op} ${det}`;

    // Addebito diretto SDD: "Addebito Diretto Disposto A Favore Di SORGENIA S P A MANDATO …" / "Nome Sorgenia S P A Mandato …"
    const sdd = /addebito diretto/i.test(op)
        ? (op.match(/a favore di\s+(.+?)(?:\s+mandato\b|$)/i) ?? det.match(/\bnome\s+(.+?)(?:\s+mandato\b|$)/i))
        : null;
    if (sdd) {
        const name = cleanMerchant(stripCompany(sdd[1]));
        if (name) return name;
    }
    // Bonifico ricevuto: "Bonifico (Istantaneo) Disposto Da BALDI GIULIA" (si usa SOLO il mittente:
    // nel dettaglio il beneficiario è il conto cointestato, con entrambi i nomi)
    const inbound = op.match(/^bonifico(?:\s+istantaneo)?\s+disposto\s+da\s+(.+)$/i);
    if (inbound) return `Bonifico da ${cleanMerchant(stripCompany(inbound[1]))}`;
    const outbound = op.match(/^bonifico(?:\s+istantaneo)?\s+disposto\s+a\s+favore\s+di\s+(.+)$/i);
    if (outbound) return `Bonifico a ${cleanMerchant(stripCompany(outbound[1]))}`;
    if (/^prelievo\b/i.test(op)) return "Prelievo contanti";

    if (/\b(bonifico|giroconto|girofondi|sepa credit|accredito)\b/i.test(both) && !/\bpresso\b/i.test(det)) {
        const cp = extractCounterparty(det) ?? extractCounterparty(op);
        const kind = /giroconto|girofondi/i.test(both) ? "Giroconto" : "Bonifico";
        if (cp) return `${kind} ${cp}`;
    }

    if (op && !GENERIC_OPERATION.test(op)) {
        const cleaned = cleanMerchant(op);
        if (cleaned) return cleaned;
    }
    if (det) {
        const cleaned = cleanMerchant(det);
        if (cleaned) return cleaned;
    }
    return cleanMerchant(op) || "Movimento bancario";
}

/** Ultime 2 cifre carta: "…XXXX XX63 PRESSO" / "…XX55ABI" -> "63" / "55" */
export function extractCardSuffix(text: string): string | undefined {
    const m = String(text ?? "").match(/x{2}(\d{2})(?!\d)/i);
    return m ? m[1] : undefined;
}

// ---------------------------------------------------------------------------
// Parsing righe
// ---------------------------------------------------------------------------

const MAX_HEADER_SCAN = 60;

/** Trova l'intestazione e converte le righe. Restituisce null se l'intestazione non c'è. */
export function parseStatementRows(rows: Cell[][]): ParsedStatement | null {
    let headerIdx = -1;
    let cols: ColumnMap | null = null;
    for (let i = 0; i < Math.min(rows.length, MAX_HEADER_SCAN); i++) {
        const m = matchHeader(rows[i] ?? []);
        if (m) {
            headerIdx = i;
            cols = m;
            break;
        }
    }
    if (!cols || headerIdx < 0) return null;
    const c = cols;
    const get = (r: Cell[], k: ColKey): Cell => (c[k] !== undefined ? r[c[k] as number] : null);

    const body = rows.slice(headerIdx + 1);
    const order = detectDayMonthOrder(body.map(r => get(r ?? [], "date")));
    const out: StatementRow[] = [];

    body.forEach((r, i) => {
        if (!r || r.every(x => x === null || x === undefined || String(x).trim() === "")) return;
        const date = parseDateCell(get(r, "date"), order);
        if (!date) return;

        let amount: number;
        if (c.amount !== undefined) {
            amount = parseAmountCell(get(r, "amount"));
        } else {
            const debit = parseAmountCell(get(r, "debit"));
            const credit = parseAmountCell(get(r, "credit"));
            const d = Number.isFinite(debit) ? Math.abs(debit) : 0;
            const cr = Number.isFinite(credit) ? Math.abs(credit) : 0;
            amount = cr - d;
        }
        if (!Number.isFinite(amount) || Math.abs(amount) < 0.005) return;

        const operation = String(get(r, "operation") ?? "").trim();
        const details = String(get(r, "details") ?? "").trim();
        const bookedRaw = normText(get(r, "booked"));
        const rawText = [operation, details].filter(Boolean).join(" · ");

        out.push({
            id: `st_${headerIdx + 1 + i}_${date}_${Math.round(Math.abs(amount) * 100)}`,
            date,
            amount: round2(amount),
            merchant: pickMerchant(operation, details),
            rawText,
            bankCategory: String(get(r, "category") ?? "").trim(),
            cardSuffix: extractCardSuffix(rawText),
            booked: !/\bnon\b|attesa|pending|sospes|da contabilizzare/.test(bookedRaw),
        });
    });

    return withRange(out, "header");
}

function withRange(rows: StatementRow[], source: ParsedStatement["source"]): ParsedStatement {
    const dates = rows.map(r => r.date).sort();
    return { rows, source, from: dates[0] ?? null, to: dates[dates.length - 1] ?? null };
}

/**
 * Ricalcola l'area del foglio dalle celle reali. Gli export Fideuram dichiarano
 * un'area sbagliata (es. A1:J33 con 370+ righe): senza questo si leggerebbero
 * solo le prime righe dell'estratto.
 */
export function fixSheetRange(ws: XLSX.WorkSheet): void {
    let maxR = -1, maxC = -1;
    for (const k of Object.keys(ws)) {
        if (k.startsWith("!")) continue;
        const { r, c } = XLSX.utils.decode_cell(k);
        if (r > maxR) maxR = r;
        if (c > maxC) maxC = c;
    }
    if (maxR < 0) return;
    const declared = ws["!ref"] ? XLSX.utils.decode_range(ws["!ref"]) : null;
    if (!declared || declared.e.r < maxR || declared.e.c < maxC) {
        ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(maxR, declared?.e.r ?? 0), c: Math.max(maxC, declared?.e.c ?? 0) } });
    }
}

/** Prima sheet del workbook come matrice di celle grezze (date come seriali, importi come numeri). */
export function workbookToRows(wb: XLSX.WorkBook): Cell[][] {
    const out: Cell[][] = [];
    for (const name of wb.SheetNames) {
        fixSheetRange(wb.Sheets[name]);
        const rows = XLSX.utils.sheet_to_json<Cell[]>(wb.Sheets[name], { header: 1, raw: true, defval: null, blankrows: false });
        if (rows.length) return rows;
        out.push(...rows);
    }
    return out;
}

/** Parsing da contenuto binario (ArrayBuffer/Uint8Array) o testo CSV. Puro: usato da test e pagina. */
export function parseStatementData(data: ArrayBuffer | Uint8Array | string, fileName = ""): ParsedStatement | null {
    const isCsv = typeof data === "string" || /\.(csv|txt)$/i.test(fileName);
    let wb: XLSX.WorkBook;
    if (isCsv) {
        const text = typeof data === "string" ? data : new TextDecoder("utf-8").decode(data);
        // Excel italiano esporta CSV con ";": SheetJS lo riconosce, ma forziamo il separatore più frequente
        const firstLines = text.split(/\r?\n/).slice(0, 30).join("\n");
        const semi = (firstLines.match(/;/g) || []).length;
        const comma = (firstLines.match(/,/g) || []).length;
        wb = XLSX.read(text.replace(/^﻿/, ""), { type: "string", FS: semi > comma ? ";" : ",", raw: true });
    } else {
        wb = XLSX.read(data instanceof Uint8Array ? data : new Uint8Array(data), { type: "array" });
    }
    return parseStatementRows(workbookToRows(wb));
}

/**
 * Parsing di un File dal browser. Se non trova l'intestazione usa il parser generico
 * (`bankStatementParser`) e ne adatta l'output; se anche quello non trova nulla, lancia un errore chiaro.
 */
export async function parseStatementFile(file: File): Promise<ParsedStatement> {
    if (!/\.(xlsx|xls|csv|txt)$/i.test(file.name)) {
        throw new Error("Formato non supportato: carica il file Excel (.xlsx, .xls) o CSV esportato dalla banca.");
    }
    const buf = await file.arrayBuffer();
    let parsed: ParsedStatement | null = null;
    try {
        parsed = parseStatementData(buf, file.name);
    } catch {
        parsed = null;
    }
    if (parsed && parsed.rows.length > 0) return parsed;

    const { parseExcelFile } = await import("../bankStatementParser");
    let generic: Awaited<ReturnType<typeof parseExcelFile>> = [];
    try {
        generic = await parseExcelFile(file);
    } catch {
        generic = [];
    }
    if (generic.length === 0) {
        throw new Error(
            parsed
                ? "Il file è stato letto ma non contiene movimenti."
                : "File non riconosciuto: non trovo le colonne Data, Operazione e Importo. Usa l'export «Lista operazioni» di Fideuram in Excel.",
        );
    }
    return withRange(
        generic.map((b, i) => ({
            id: `gen_${i}_${b.date}_${Math.round(Math.abs(b.amount) * 100)}`,
            date: b.date,
            amount: round2(b.amount),
            merchant: pickMerchant(b.description, ""),
            rawText: b.description,
            bankCategory: "",
            cardSuffix: extractCardSuffix(b.description),
            booked: true,
        })),
        "generic",
    );
}
