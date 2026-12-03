export const movementCsvColumns = [
  "fecha", "tipo", "descripcion", "categoria", "cuenta", "importe", "moneda", "cuenta_destino", "importe_recibido", "moneda_destino", "tipo_de_cambio",
] as const;

export type MovementCsvRow = Record<typeof movementCsvColumns[number], string | number | null>;

export function movementCsv(rows: MovementCsvRow[]) {
  const escape = (value: string | number | null) => {
    const raw = String(value ?? "");
    const text = typeof value === "string" && /^(?:\s*[=+\-@]|[\t\r\n])/.test(raw) ? "'" + raw : raw;
    return `"${text.replaceAll('"', '""')}"`;
  };

  return [movementCsvColumns.join(";"), ...rows.map((row) => movementCsvColumns.map((column) => escape(row[column])).join(";"))].join("\r\n");
}
