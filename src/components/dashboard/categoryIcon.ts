import {
    ArrowLeftRight,
    Baby,
    Car,
    Dumbbell,
    GraduationCap,
    HeartPulse,
    Home,
    PawPrint,
    Plane,
    Receipt,
    Scale,
    Shirt,
    ShoppingCart,
    Utensils,
    Wallet,
    Zap,
    type LucideIcon,
} from "lucide-react";

const RULES: [RegExp, LucideIcon][] = [
    [/pareggio/, Scale],
    [/giroconto|quota|trasfer/, ArrowLeftRight],
    [/spesa|supermerc|aliment/, ShoppingCart],
    [/ristor|pizz|bar|pranz|cena|buoni pasto/, Utensils],
    [/casa|affitto|mutuo|condomin/, Home],
    [/bollett|luce|gas|acqua|utenz|internet|telefon/, Zap],
    [/auto|benzin|carbur|parchegg|treno|traspor|bus/, Car],
    [/scuol|libri|istruz|universit|asilo/, GraduationCap],
    [/salut|medic|farmac|dentist|visita/, HeartPulse],
    [/cane|veterin|animal|dante/, PawPrint],
    [/sport|palestr|piscin|calcio|danza/, Dumbbell],
    [/vacanz|viagg|hotel|volo/, Plane],
    [/abbigl|vestit|scarpe/, Shirt],
    [/bambin|figli|pannolin/, Baby],
    [/stipend|entrat|bonus|regalo/, Wallet],
];

/** Icona per una categoria (match per parole chiave sul nome/descrizione). */
export function categoryIcon(name?: string | null, description?: string | null): LucideIcon {
    for (const hay of [(description ?? "").toLowerCase().startsWith("pareggio") ? "pareggio" : "", name ?? "", description ?? ""]) {
        const s = hay.toLowerCase();
        if (!s) continue;
        for (const [re, icon] of RULES) if (re.test(s)) return icon;
    }
    return Receipt;
}
