/**
 * Test parser + categorizzatore + deduplica sull'estratto Fideuram reale.
 * Uso: npx --yes tsx scripts/test-statement.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as XLSX from "xlsx";
import { parseStatementData, parseStatementRows, excelSerialToISO, fixSheetRange, type StatementRow } from "../src/lib/statement/parseStatement";
import { createCategorizer, type CategoryLike, type HistoryItem, type MemberLike } from "../src/lib/statement/categorize";
import { dedupeRows, type ExistingTx } from "../src/lib/statement/dedupe";

const ROOT = join(__dirname, "..");
const STATEMENT = join(ROOT, "lista_operazioni_31012026.xlsx");
const TRUTH = join(ROOT, "Rielaborazione spese 2025 gennaio.xlsx");

let failures = 0;
const check = (ok: boolean, msg: string) => {
    if (!ok) failures++;
    console.log(`${ok ? "  ✔" : "  ✘"} ${msg}`);
};
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(0)}% (${a}/${b})` : "n/d");
const eur = (n: number) => n.toFixed(2).padStart(8);

// ---------------------------------------------------------------- 1. Parser
console.log("\n=== 1. PARSER ===");
const buf = readFileSync(STATEMENT);
const parsed = parseStatementData(new Uint8Array(buf), "lista_operazioni_31012026.xlsx");
if (!parsed) throw new Error("Intestazione non trovata");
console.log(`Periodo ${parsed.from} → ${parsed.to}, ${parsed.rows.length} movimenti (fonte: ${parsed.source})`);
for (const r of parsed.rows) {
    console.log(
        `${r.date} ${eur(r.amount)}  ${r.merchant.padEnd(26)} carta:${(r.cardSuffix ?? "--").padEnd(3)} ${r.booked ? "   " : "[A]"} ${r.bankCategory}`,
    );
}
check(parsed.rows.length === 63, "63 movimenti letti (come dichiarato nel file, area del foglio corretta)");
check(parsed.rows[0].date === "2026-01-31", "seriale 46053 → 2026-01-31");
const merchants = parsed.rows.map(r => r.merchant);
for (const m of ["Esselunga", "Netflix", "Farmacia Comunale", "Lidl", "Conad Superstore Galil", "Amazon", "Papilla Bio", "D224", "Eurospar"]) {
    check(merchants.includes(m), `esercente pulito "${m}"`);
}
check(parsed.rows.filter(r => !r.booked).length === 6, "6 movimenti NON CONTABILIZZATI");
check(parsed.rows.find(r => r.merchant === "Farmacia Comunale")?.cardSuffix === "55", "carta XX55 riconosciuta");

// Stesso file letto con raw:false (date "1/31/26" in formato US)
const wb = XLSX.read(buf, { type: "buffer" });
fixSheetRange(wb.Sheets[wb.SheetNames[0]]);
const textRows = XLSX.utils.sheet_to_json<(string | null)[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: null });
const parsedText = parseStatementRows(textRows);
check(!!parsedText && parsedText.rows.length === 63 && parsedText.rows.every((r, i) => r.date === parsed.rows[i].date && r.amount === parsed.rows[i].amount),
    "date testuali M/d/yy e importi stringa → stesso risultato");
// CSV italiano con Dare/Avere
const csv = "Estratto conto\n\nData;Descrizione;Dare;Avere\n05/02/2026;PAGAMENTO POS ESSELUNGA MILANO;12,50;\n06/02/2026;BONIFICO DA FABIO ROSSI QUOTA;;600,00\n";
const parsedCsv = parseStatementData(csv, "x.csv");
check(!!parsedCsv && parsedCsv.rows.length === 2 && parsedCsv.rows[0].amount === -12.5 && parsedCsv.rows[1].amount === 600 && parsedCsv.rows[0].date === "2026-02-05",
    "CSV ; con colonne Dare/Avere");

// ---------------------------------------------------------------- 2. Ground truth
console.log("\n=== 2. GROUND TRUTH (Rielaborazione, righe Fideuram condiviso) ===");
const tw = XLSX.read(readFileSync(TRUTH), { type: "buffer" });
const truthRows = XLSX.utils.sheet_to_json<(string | number | null)[]>(tw.Sheets[tw.SheetNames[0]], { header: 1, raw: true, defval: null }).slice(1);
type Truth = { date: string; description: string; account: string; payer: string; beneficiary: string; category: string; amount: number };
const truth: Truth[] = truthRows
    .filter(r => typeof r[0] === "number" && r[6] !== null)
    .map(r => ({
        date: excelSerialToISO(r[0] as number) ?? "",
        description: String(r[1] ?? ""),
        account: String(r[2] ?? ""),
        payer: String(r[3] ?? ""),
        beneficiary: String(r[4] ?? "Famiglia"),
        category: String(r[5] ?? ""),
        amount: Number(r[6]),
    }));
const joint = truth.filter(t => t.account === "Fideuram condiviso");

const INCOME_CATS = new Set(["Stipendio", "Bonus/Regali", "Giroconto (Entrata)"]);
const catNames = [...new Set([...truth.map(t => t.category).filter(Boolean), "Altro", "Giroconto (Entrata)", "Giroconto (Uscita)"])];
const categories: CategoryLike[] = catNames.map((name, i) => ({ id: `c${i}`, name, type: INCOME_CATS.has(name) ? "income" : "expense" }));
const catId = (name: string) => categories.find(c => c.name === name)?.id ?? null;
const members: MemberLike[] = [
    { id: "m1", name: "Fabio", role: "parent" },
    { id: "m2", name: "Giulia", role: "parent" },
    { id: "m3", name: "Ludovica", role: "child" },
    { id: "m4", name: "Federico", role: "child" },
    { id: "m5", name: "Dante", role: "pet" },
];
const memberId = (name: string) => members.find(m => m.name === name)?.id ?? null;
console.log(`Categorie simulate: ${catNames.join(", ")}`);

// Abbinamento riga estratto ↔ ground truth: stesso importo, data più vicina (max 7 giorni)
const usedTruth = new Set<Truth>();
const pairs: { row: StatementRow; truth: Truth | null }[] = parsed.rows.map(row => {
    const cands = joint
        .filter(t => !usedTruth.has(t) && Math.abs(t.amount - Math.abs(row.amount)) < 0.005)
        .map(t => ({ t, d: Math.abs(new Date(t.date).getTime() - new Date(row.date).getTime()) / 86_400_000 }))
        .filter(x => x.d <= 7)
        .sort((a, b) => a.d - b.d);
    const t = cands[0]?.t ?? null;
    if (t) usedTruth.add(t);
    return { row, truth: t };
});

/** Righe in cui l'esercente non basta a capire cosa è stato comprato (es. plastilina all'Eurospar). */
const AMBIGUOUS = new Set(["D224", "Eurospar", "Prenatal"]);
const isAmazon = (r: StatementRow) => /amazon/i.test(r.merchant);

function evaluate(label: string, history: HistoryItem[], only?: Set<StatementRow>) {
    const categorize = createCategorizer({ categories, members, history });
    let ok = 0, tot = 0, okClear = 0, totClear = 0, okBen = 0;
    console.log(`\n--- ${label} (storico: ${history.length} movimenti) ---`);
    for (const { row, truth: t } of pairs) {
        if (only && !only.has(row)) continue;
        const s = categorize(row);
        const amazon = isAmazon(row);
        if (!t && !amazon) {
            console.log(`   ${row.merchant.padEnd(24)} → ${s.categoryName.padEnd(14)} [${s.reason}]  (nessuna ground truth)`);
            continue;
        }
        const good = amazon ? s.categoryName === "Amazon" : s.categoryName.toLowerCase() === t!.category.toLowerCase();
        const benGood = amazon || (s.beneficiaryId ?? null) === (t!.beneficiary === "Famiglia" ? null : memberId(t!.beneficiary));
        const ambiguous = !amazon && AMBIGUOUS.has(row.merchant);
        tot++; if (good) ok++; if (benGood) okBen++;
        if (!ambiguous) { totClear++; if (good) okClear++; }
        console.log(
            ` ${good ? "✔" : "✘"} ${row.merchant.padEnd(24)} → ${s.categoryName.padEnd(14)} [${s.reason}]  atteso: ${amazon ? "Amazon" : `${t!.category} (${t!.description}, ${t!.beneficiary})`}${ambiguous ? "  ·ambigua" : ""}`,
        );
    }
    console.log(`   Accuratezza categoria: tutte ${pct(ok, tot)} · non ambigue ${pct(okClear, totClear)} · beneficiario ${pct(okBen, tot)}`);
    return { ok, tot, okClear, totClear };
}

console.log("\n=== 3. CATEGORIZZAZIONE ===");
const before = evaluate("A) Storico vuoto", []);

// B) Storico = movimenti manuali di gennaio sul conto comune NON presenti nell'estratto (descrizioni "umane")
const manualHistory: HistoryItem[] = joint
    .filter(t => !usedTruth.has(t) && catId(t.category))
    .map(t => ({
        description: t.description,
        category_id: catId(t.category),
        beneficiary_id: t.beneficiary === "Famiglia" ? null : memberId(t.beneficiary),
        type: INCOME_CATS.has(t.category) ? "income" : "expense",
    }));
evaluate("B) Storico = inserimenti manuali di gennaio", manualHistory);

// C) + metà delle righe dell'estratto già importate/corrette (description = esercente pulito)
const matched = pairs.filter(p => p.truth && !isAmazon(p.row));
const learned = matched.filter((_, i) => i % 2 === 1);
const heldOut = new Set(matched.filter((_, i) => i % 2 === 0).map(p => p.row));
const learnedHistory: HistoryItem[] = learned.map(p => ({
    description: p.row.merchant,
    category_id: catId(p.truth!.category),
    beneficiary_id: p.truth!.beneficiary === "Famiglia" ? null : memberId(p.truth!.beneficiary),
    type: "expense",
}));
console.log(`\nStorico appreso (metà): ${learned.map(p => `${p.row.merchant}→${p.truth!.category}`).join(", ")}`);
const after = evaluate("C) Storico = B + metà estratto corretto (valutazione su TUTTE)", [...manualHistory, ...learnedHistory]);
evaluate("C') idem, solo righe NON usate come storico", [...manualHistory, ...learnedHistory], heldOut);
check(after.okClear >= before.okClear, "l'apprendimento non peggiora");
check(before.okClear / before.totClear >= 0.8, "accuratezza non ambigue ≥ 80% già senza storico");

// Entrate
const cz = createCategorizer({ categories, members, history: [] });
const inc = cz({ amount: 600, merchant: "Bonifico Fabio Rossi", rawText: "Bonifico a vostro favore · ORD. FABIO ROSSI QUOTA MENSILE", bankCategory: "" });
check(inc.categoryName === "Giroconto (Entrata)" && inc.payerId === "m1", `bonifico da Fabio → ${inc.categoryName}, payer ${inc.payerId}`);
const au = cz({ amount: 571.3, merchant: "Bonifico Inps", rawText: "Accredito INPS assegno unico", bankCategory: "" });
check(au.categoryName === "Bonus/Regali", `assegno unico → ${au.categoryName}`);
const vet = cz({ amount: -45, merchant: "Clinica Veterinaria San Rocco", rawText: "", bankCategory: "" });
check(vet.beneficiaryId === "m5" && vet.categoryName === "Altro", `veterinario → Dante (${vet.categoryName})`);
const unk = cz({ amount: -12, merchant: "Pippo Snc", rawText: "Pagamento Pos Pippo Snc", bankCategory: "Altre uscite" });
check(unk.categoryName === "Altro", "esercente sconosciuto → Altro");

// ---------------------------------------------------------------- 4. Deduplica
console.log("\n=== 4. DEDUPLICA ===");
const toDedupe = parsed.rows.map(r => ({ id: r.id, date: r.date, amount: Math.abs(r.amount), type: (r.amount < 0 ? "expense" : "income") as "expense" | "income" }));
const first = dedupeRows(toDedupe, []);
check([...first.values()].every(v => v.status === "new"), "primo import: tutte nuove");
const inserted: ExistingTx[] = parsed.rows.map((r, i) => ({
    id: `tx${i}`,
    // Simula la data spostata di un giorno quando il movimento passa da "in attesa" a contabilizzato
    date: r.booked ? r.date : new Date(new Date(r.date).getTime() - 86_400_000).toISOString().slice(0, 10),
    amount: Math.abs(r.amount),
    type: r.amount < 0 ? "expense" : "income",
    payer_id: "m1",
}));
const second = dedupeRows(toDedupe, inserted);
const dup = [...second.values()].filter(v => v.status === "duplicate").length;
check(dup === parsed.rows.length, `re-import: ${dup}/${parsed.rows.length} duplicate`);
check(new Set([...second.values()].map(v => v.matchId)).size === parsed.rows.length, "ogni movimento app abbinato una sola volta");
const quota = dedupeRows(
    [{ id: "q", date: "2026-01-24", amount: 600, type: "income", isTransferIn: true, payerId: "m1" }],
    [{ id: "home", date: "2026-01-31", amount: 600, type: "income", payer_id: "m1", categoryName: "Giroconto (Entrata)" }],
);
check(quota.get("q")?.status === "duplicate", "quota 600 € del 24/01 = quota registrata dalla Home il 31/01");
const quotaOther = dedupeRows(
    [{ id: "q", date: "2026-01-24", amount: 600, type: "income", isTransferIn: true, payerId: "m2" }],
    [{ id: "home", date: "2026-01-31", amount: 600, type: "income", payer_id: "m1", categoryName: "Giroconto (Entrata)" }],
);
check(quotaOther.get("q")?.status === "new", "quota di Giulia non abbinata alla quota di Fabio");

console.log(`\n${failures === 0 ? "TUTTO OK" : `${failures} controlli falliti`}`);
process.exit(failures === 0 ? 0 : 1);
