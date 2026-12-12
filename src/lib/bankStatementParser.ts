import * as XLSX from 'xlsx';
import { BankTransaction } from './types';
import { fixSheetRange } from './statement/parseStatement';

/** Importo: "-12", "12,50", "1.234,56", "1,234.56", "+30.00" */
const AMOUNT_RE = /^[-+]?(\d{1,3}([.,]\d{3})+|\d+)([.,]\d+)?$/;

/**
 * Parse Excel file from Fideuram bank statements
 * Uses simple approach: only DATE and AMOUNT for matching
 */
export async function parseExcelFile(file: File): Promise<BankTransaction[]> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = (e) => {
            try {
                const data = e.target?.result;
                const workbook = XLSX.read(data, { type: 'binary' });
                const sheetName = workbook.SheetNames[0];
                const worksheet = workbook.Sheets[sheetName];
                fixSheetRange(worksheet);

                // Convert to array of arrays
                const rows: (string | number | null)[][] = XLSX.utils.sheet_to_json(worksheet, {
                    header: 1,
                    raw: false,
                    defval: null
                });

                // Find header row and data rows
                const transactions: BankTransaction[] = [];

                // Fideuram format: data can be in various columns, need to scan all
                for (let i = 0; i < rows.length; i++) {
                    const row = rows[i];

                    // Skip completely empty rows
                    if (!row || row.every(cell => !cell)) continue;

                    // Try to find date, description and amount by scanning all columns
                    let dateStr: string | number | null = null;
                    let description = '';
                    let amountStr: string | number | null = null;

                    for (let colIdx = 0; colIdx < row.length; colIdx++) {
                        const cell = row[colIdx];
                        if (!cell) continue;

                        const cellStr = String(cell).trim();

                        // Try to identify if it's a date (DD/MM/YYYY or Excel number)
                        if (!dateStr) {
                            if (cellStr.match(/\d{1,2}\/\d{1,2}\/\d{4}/) || (typeof cell === 'number' && cell > 40000 && cell < 50000)) {
                                const parsedDate = parseDateString(cell);
                                if (parsedDate) {
                                    dateStr = cell;
                                    continue;
                                }
                            }
                        }

                        // Try to identify if it's an amount (number with possible - sign, comma/dot decimal)
                        if (!amountStr && AMOUNT_RE.test(cellStr.replace(/[€\s]/g, ''))) {
                            const parsedAmount = parseAmountString(cell);
                            if (!isNaN(parsedAmount) && parsedAmount !== 0) {
                                amountStr = cell;
                                continue;
                            }
                        }

                        // Skip currency cells and short codes
                        if (cellStr === 'EUR' || cellStr === 'USD' || cellStr.length < 3) continue;

                        // Otherwise, it might be description (if it's a longer string)
                        if (!description && cellStr.length >= 3 && !cellStr.match(/^\d+$/)) {
                            description = cellStr;
                        }
                    }

                    // Validate we have date and amount
                    if (dateStr && amountStr) {
                        const parsedDate = parseDateString(dateStr);
                        const parsedAmount = parseAmountString(amountStr);

                        if (parsedDate && !isNaN(parsedAmount) && parsedAmount !== 0) {
                            transactions.push({
                                id: `bank_${i}_${Date.now()}`,
                                date: parsedDate,
                                description: description || 'Transazione bancaria',
                                amount: parsedAmount,
                                raw: row
                            });
                        }
                    }
                }

                resolve(transactions);
            } catch (error) {
                reject(error);
            }
        };

        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsBinaryString(file);
    });
}

/**
 * Parse date string from Excel (handles various formats)
 */
function parseDateString(dateStr: string | number): string | null {
    if (!dateStr) return null;

    try {
        // If it's an Excel serial date number
        if (typeof dateStr === 'number') {
            const date = XLSX.SSF.parse_date_code(dateStr);
            return `${date.y}-${String(date.m).padStart(2, '0')}-${String(date.d).padStart(2, '0')}`;
        }

        // If it's a string, try to parse it
        const str = String(dateStr).trim();

        // Try DD/MM/YYYY format (common in Italy)
        const ddmmyyyyMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        if (ddmmyyyyMatch) {
            const [, day, month, year] = ddmmyyyyMatch;
            return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
        }

        // Try YYYY-MM-DD format
        const yyyymmddMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
        if (yyyymmddMatch) {
            const [, year, month, day] = yyyymmddMatch;
            return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
        }

        // Try parsing as Date (formattata in ora LOCALE: toISOString() è UTC e può slittare di un giorno)
        const date = new Date(str);
        if (!isNaN(date.getTime())) {
            return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
        }

        return null;
    } catch {
        return null;
    }
}

/**
 * Parse amount string (handles negative values, decimals, currency symbols)
 */
function parseAmountString(amountStr: string | number): number {
    if (typeof amountStr === 'number') return amountStr;
    if (!amountStr) return NaN;

    // Remove currency symbols and spaces
    let cleaned = String(amountStr).replace(/[€$£\s]/g, '');

    // Gestisce sia "1.234,56" (it) sia "1,234.56" (en): il separatore decimale è l'ultimo
    // tra '.' e ','; l'altro è il separatore delle migliaia. (Prima "1.234,56" diventava 1.234.)
    const lastDot = cleaned.lastIndexOf('.');
    const lastComma = cleaned.lastIndexOf(',');
    if (lastDot !== -1 && lastComma !== -1) {
        const dec = lastDot > lastComma ? '.' : ',';
        const thousands = dec === '.' ? ',' : '.';
        cleaned = cleaned.split(thousands).join('').replace(dec, '.');
    } else if (lastComma !== -1) {
        // Solo virgole: più occorrenze = migliaia, una sola = decimali
        cleaned = (cleaned.match(/,/g)!.length > 1) ? cleaned.split(',').join('') : cleaned.replace(',', '.');
    } else if (lastDot !== -1 && cleaned.match(/\./g)!.length > 1) {
        cleaned = cleaned.split('.').join('');
    }

    return parseFloat(cleaned);
}
