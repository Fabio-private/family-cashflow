"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { FamilyMember } from "@/lib/types";

const STORAGE_KEY = "family_member";

interface AuthContextType {
    /** Profilo attivo (scelto in /select-profile e salvato in localStorage). */
    member: FamilyMember | null;
    /** True finché il profilo salvato non è stato letto da localStorage. */
    loading: boolean;
    selectMember: (member: FamilyMember) => void;
    /** Esce dal profilo: AppLayout riporta a /select-profile. */
    signOut: () => void;
    /** Alias di signOut pensato per il pulsante "Cambia profilo". */
    switchProfile: () => void;
    /** Ricarica il profilo attivo dal DB (es. dopo un cambio ruolo). */
    refreshMember: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function readStored(): FamilyMember | null {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.id === "string" && typeof parsed.name === "string") {
            return parsed as FamilyMember;
        }
    } catch (e) {
        console.error("Profilo salvato non valido:", e);
    }
    localStorage.removeItem(STORAGE_KEY);
    return null;
}

function writeStored(m: FamilyMember | null) {
    try {
        if (m) localStorage.setItem(STORAGE_KEY, JSON.stringify(m));
        else localStorage.removeItem(STORAGE_KEY);
    } catch {
        /* storage pieno o disabilitato (es. navigazione privata): ignoriamo */
    }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
    const [member, setMember] = useState<FamilyMember | null>(null);
    const [loading, setLoading] = useState(true);

    /**
     * Verifica che il profilo esista ancora sul DB e ne aggiorna i dati (nome, ruolo, famiglia).
     * Se il membro è stato eliminato lo togliamo; se la rete non risponde teniamo quello salvato.
     */
    const validate = useCallback(async (saved: FamilyMember) => {
        const { data, error } = await supabase
            .from("family_members")
            .select("*")
            .eq("id", saved.id)
            .maybeSingle();
        if (error) return; // offline / errore temporaneo: manteniamo il profilo locale
        if (!data) {
            writeStored(null);
            setMember(cur => (cur?.id === saved.id ? null : cur));
            return;
        }
        const fresh = data as FamilyMember;
        writeStored(fresh);
        setMember(cur => (cur?.id === fresh.id ? fresh : cur));
    }, []);

    useEffect(() => {
        const saved = readStored();
        // eslint-disable-next-line react-hooks/set-state-in-effect -- lettura one-shot di localStorage dopo l'idratazione
        setMember(saved);
        setLoading(false);
        if (saved) void validate(saved);

        // Sincronizza tra più schede/finestre aperte
        const onStorage = (e: StorageEvent) => {
            if (e.key !== STORAGE_KEY) return;
            setMember(readStored());
        };
        window.addEventListener("storage", onStorage);
        return () => window.removeEventListener("storage", onStorage);
    }, [validate]);

    const selectMember = useCallback((m: FamilyMember) => {
        setMember(m);
        writeStored(m);
    }, []);

    const signOut = useCallback(() => {
        setMember(null);
        writeStored(null);
    }, []);

    const refreshMember = useCallback(async () => {
        if (member) await validate(member);
    }, [member, validate]);

    const value = useMemo<AuthContextType>(
        () => ({ member, loading, selectMember, signOut, switchProfile: signOut, refreshMember }),
        [member, loading, selectMember, signOut, refreshMember]
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
    const context = useContext(AuthContext);
    if (context === undefined) {
        throw new Error("useAuth must be used within an AuthProvider");
    }
    return context;
}
