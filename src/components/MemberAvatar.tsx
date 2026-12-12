import type { MemberRole } from "@/lib/types";

/** Palette locale (niente servizi esterni): colore stabile in base al nome. */
const PALETTE = [
    "bg-indigo-100 text-indigo-700",
    "bg-rose-100 text-rose-700",
    "bg-emerald-100 text-emerald-700",
    "bg-amber-100 text-amber-800",
    "bg-sky-100 text-sky-700",
    "bg-violet-100 text-violet-700",
    "bg-teal-100 text-teal-700",
];

function hash(s: string) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return Math.abs(h);
}

export function initialsOf(name?: string | null) {
    const parts = (name || "?").trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return "?";
    if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function avatarTone(name?: string | null) {
    return PALETTE[hash(name || "") % PALETTE.length];
}

const SIZES = {
    sm: "w-8 h-8 text-xs rounded-xl",
    md: "w-11 h-11 text-base rounded-2xl",
    lg: "w-14 h-14 text-xl rounded-2xl",
    xl: "w-16 h-16 text-2xl rounded-3xl",
};

export function MemberAvatar({ name, role, size = "md", className = "" }: {
    name?: string | null;
    role?: MemberRole | string | null;
    size?: keyof typeof SIZES;
    className?: string;
}) {
    return (
        <span
            aria-hidden
            className={`inline-flex shrink-0 items-center justify-center font-extrabold select-none ${SIZES[size]} ${avatarTone(name)} ${className}`}
        >
            {role === "pet" ? "🐾" : initialsOf(name)}
        </span>
    );
}

export const ROLE_LABEL: Record<MemberRole, string> = {
    parent: "Genitore",
    child: "Figlio",
    pet: "Animale",
};
