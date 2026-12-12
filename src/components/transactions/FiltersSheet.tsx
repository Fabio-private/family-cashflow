"use client";

import type { ReactNode } from "react";
import { Download } from "lucide-react";
import { Sheet } from "@/components/ui/Sheet";
import type { Account, Category, FamilyMember } from "@/lib/types";
import { KIND_LABEL, accountLabel, parentsOf } from "@/lib/familyScope";
import { KINDS, type TxFilters } from "./filters";
import { sortAccounts } from "./helpers";

interface Props {
    open: boolean;
    onClose: () => void;
    filters: TxFilters;
    onChange: (patch: Partial<TxFilters>) => void;
    onReset: () => void;
    onExport: () => void;
    resultCount: number;
    members: FamilyMember[];
    categories: Category[];
    accounts: Account[];
}

function Group({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div>
            <p className="field-label">{label}</p>
            <div className="flex flex-wrap gap-2">{children}</div>
        </div>
    );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
    return (
        <button type="button" aria-pressed={active} onClick={onClick} className={`chip min-h-11 ${active ? "chip-active" : ""}`}>
            {children}
        </button>
    );
}

export function FiltersSheet({ open, onClose, filters, onChange, onReset, onExport, resultCount, members, categories, accounts }: Props) {
    const parents = parentsOf(members);
    const payerOptions = filters.payer && !parents.some(p => p.id === filters.payer)
        ? [...parents, ...members.filter(m => m.id === filters.payer)]
        : parents;
    const cats = categories
        .filter(c => filters.type === "all" || c.type === filters.type)
        .sort((a, b) => a.name.localeCompare(b.name));
    const memberFilter = members.find(m => m.id === filters.member);
    const toggle = (key: keyof TxFilters, value: string) =>
        onChange({ [key]: filters[key] === value ? "" : value } as Partial<TxFilters>);

    return (
        <Sheet open={open} onClose={onClose} title="Filtri" subtitle={`${resultCount} movimenti`}
            footer={
                <div className="flex gap-3">
                    <button type="button" onClick={onReset} className="btn-secondary flex-1">Azzera filtri</button>
                    <button type="button" onClick={onClose} className="btn-primary flex-1">Mostra {resultCount}</button>
                </div>
            }>
            <div className="space-y-5 pt-1">
                <label className="flex items-center gap-3 min-h-14 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 cursor-pointer">
                    <span className="flex-1">
                        <span className="block text-[15px] font-bold text-slate-800">Mostra anche movimenti personali</span>
                        <span className="block text-xs text-slate-500">Spese di Fabio o Giulia per sé, entrate su conti personali, uscite quota.</span>
                    </span>
                    <input type="checkbox" className="sr-only peer" checked={filters.showPersonal}
                        onChange={e => onChange({ showPersonal: e.target.checked, kind: !e.target.checked && filters.kind === "personal" ? "" : filters.kind })} />
                    <span aria-hidden className="relative shrink-0 w-12 h-7 rounded-full bg-slate-300 peer-checked:bg-indigo-600 transition after:absolute after:top-1 after:left-1 after:w-5 after:h-5 after:rounded-full after:bg-white after:shadow after:transition peer-checked:after:translate-x-5" />
                </label>

                {memberFilter && (
                    <Group label="Persona (paga o beneficia)">
                        <Chip active onClick={() => onChange({ member: "" })}>{memberFilter.name} ✕</Chip>
                    </Group>
                )}

                <Group label="Chi paga">
                    <Chip active={!filters.payer} onClick={() => onChange({ payer: "" })}>Tutti</Chip>
                    {payerOptions.map(p => (
                        <Chip key={p.id} active={filters.payer === p.id} onClick={() => toggle("payer", p.id)}>{p.name}</Chip>
                    ))}
                </Group>

                <Group label="Per chi">
                    <Chip active={!filters.beneficiary} onClick={() => onChange({ beneficiary: "" })}>Tutti</Chip>
                    <Chip active={filters.beneficiary === "family"} onClick={() => toggle("beneficiary", "family")}>Famiglia</Chip>
                    {members.map(m => (
                        <Chip key={m.id} active={filters.beneficiary === m.id} onClick={() => toggle("beneficiary", m.id)}>{m.name}</Chip>
                    ))}
                </Group>

                <Group label="Tipo">
                    <Chip active={!filters.kind} onClick={() => onChange({ kind: "" })}>Tutti</Chip>
                    {KINDS.filter(k => k !== "personal" || filters.showPersonal).map(k => (
                        <Chip key={k} active={filters.kind === k} onClick={() => toggle("kind", k)}>{KIND_LABEL[k]}</Chip>
                    ))}
                </Group>

                <Group label="Conto">
                    <Chip active={!filters.account} onClick={() => onChange({ account: "" })}>Tutti</Chip>
                    {sortAccounts(accounts).map(a => (
                        <Chip key={a.id} active={filters.account === a.id} onClick={() => toggle("account", a.id)}>{accountLabel(a)}</Chip>
                    ))}
                </Group>

                <Group label="Categoria">
                    <Chip active={!filters.category} onClick={() => onChange({ category: "" })}>Tutte</Chip>
                    {cats.map(c => (
                        <Chip key={c.id} active={filters.category === c.id} onClick={() => toggle("category", c.id)}>{c.name}</Chip>
                    ))}
                </Group>

                <button type="button" onClick={onExport} disabled={resultCount === 0} className="btn-secondary w-full">
                    <Download size={18} /> Esporta CSV ({resultCount})
                </button>
            </div>
        </Sheet>
    );
}
