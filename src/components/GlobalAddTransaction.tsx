"use client";

import { useCallback, useEffect, useState } from "react";
import { AddTransactionModal } from "./AddTransactionModal";
import { OPEN_ADD_TRANSACTION_EVENT } from "./BottomNav";
import { useToast } from "./ui/Toast";

export const TRANSACTIONS_CHANGED_EVENT = "transactions-changed";

/**
 * Montato una sola volta in AppLayout: apre il form "Nuova operazione" quando qualcuno
 * lancia `window.dispatchEvent(new CustomEvent('open-add-transaction'))` (es. il "+" della bottom nav)
 * e, dopo il salvataggio, notifica le pagine con l'evento `transactions-changed`.
 */
export function GlobalAddTransaction() {
    const [open, setOpen] = useState(false);
    const toast = useToast();

    useEffect(() => {
        const onOpen = () => setOpen(true);
        window.addEventListener(OPEN_ADD_TRANSACTION_EVENT, onOpen);
        return () => window.removeEventListener(OPEN_ADD_TRANSACTION_EVENT, onOpen);
    }, []);

    const handleClose = useCallback(() => setOpen(false), []);
    const handleSuccess = useCallback(() => {
        setOpen(false);
        window.dispatchEvent(new CustomEvent(TRANSACTIONS_CHANGED_EVENT));
        toast("Operazione salvata", "success");
    }, [toast]);

    if (!open) return null;
    return <AddTransactionModal onClose={handleClose} onSuccess={handleSuccess} />;
}
