export const optionalModules = {
  investments: { label: "Inversiones", description: "Registrá posiciones, compras y ventas." },
  commitments: { label: "Compromisos", description: "Organizá pagos, cuotas y vencimientos." },
  goals: { label: "Objetivos de ahorro", description: "Reservá parte de tu plata para una meta." },
  calendar: { label: "Calendario financiero", description: "Reuní cobros y vencimientos por fecha." },
  budgets: { label: "Presupuestos", description: "Planificá cuánto gastar por categoría." },
  debts: { label: "Tarjetas y deudas", description: "Seguí saldos y cuotas pendientes." },
  projections: { label: "Proyecciones", description: "Simulá cómo podría evolucionar tu patrimonio." },
  analysis: { label: "Análisis avanzado", description: "Compará períodos y tendencias." },
} as const;

export type ModuleId = keyof typeof optionalModules;
export type ModulePreferences = Record<ModuleId, boolean> & { includeInvestments: boolean };

export const defaultModules: ModulePreferences = {
  investments: true, includeInvestments: true, commitments: false, goals: false, calendar: false,
  budgets: false, debts: false, projections: false, analysis: false,
};

export const newUserModules: ModulePreferences = { ...defaultModules, investments: false, includeInvestments: false };

export function readModules(value: unknown): ModulePreferences {
  if (!value || typeof value !== "object") return { ...defaultModules };
  const result = { ...defaultModules };
  for (const key of Object.keys(result) as (keyof ModulePreferences)[]) {
    const saved = (value as Partial<ModulePreferences>)[key];
    if (typeof saved === "boolean") result[key] = saved;
  }
  return result;
}

export function hasModulePreferences(value: unknown): boolean {
  return Boolean(value && typeof value === "object" && typeof (value as Partial<ModulePreferences>).investments === "boolean");
}
