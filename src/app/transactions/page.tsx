"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Skeleton } from "@/components/ui/EmptyState";
import { TransactionsView } from "@/components/transactions/TransactionsView";

/** Movimenti. Parametri URL opzionali: ?month=yyyy-MM&category=<id>&member=<id>&kind=<FamilyKind> */
export default function TransactionsPage() {
    return (
        <Suspense fallback={<TransactionsFallback />}>
            <TransactionsWithParams />
        </Suspense>
    );
}

function TransactionsWithParams() {
    const sp = useSearchParams();
    // key: se cambiano i parametri (es. link dalla Home) i filtri ripartono da quelli dell'URL.
    return (
        <TransactionsView
            key={sp.toString()}
            initial={{ month: sp.get("month"), category: sp.get("category"), member: sp.get("member"), kind: sp.get("kind") }}
        />
    );
}

function TransactionsFallback() {
    return (
        <div className="max-w-3xl mx-auto space-y-3">
            <Skeleton className="h-9 w-48" />
            <Skeleton className="h-14" />
            <Skeleton className="h-12" />
            <Skeleton className="h-20" />
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
        </div>
    );
}
