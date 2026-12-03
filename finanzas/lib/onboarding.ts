import type { ModulePreferences } from "./modules";

export type Situation = "starting" | "savings" | "investments" | "both" | "later";
export type AccountType = "cash" | "bank" | "wallet" | "broker" | "custom";
export type OnboardingAccountDraft = { name: string; account_type: AccountType; currency: "ARS" | "USD"; opening_balance: number };

export const financialPriorities = {
  spending: { goal: "Entender mis gastos", metric: "Total gastado", habit: "Anotá lo que gastás para ver en qué se te va la plata." },
  saving: { goal: "Ahorrar más", metric: "Ingresos menos gastos", habit: "Anotá lo que gastás para saber cuánto te queda para ahorrar." },
  accounts: { goal: "Ordenar mis cuentas", metric: "Saldo disponible", habit: "Anotá lo que gastás para tener claro cuánto te queda en cada cuenta." },
};

export const financialObstacles = {
  forgetting: { label: "Me olvido de anotar gastos", action: "Anotar un gasto", href: "/registrar", description: "Empezá con el último gasto que recuerdes." },
  scattered: { label: "Tengo plata en distintos lugares", action: "Organizar mis cuentas", href: "/cuentas", description: "Empezá por la cuenta o billetera que más usás." },
  review: { label: "Tengo los datos dispersos y nunca los reviso", action: "Revisar mis movimientos", href: "/historial", description: "Usá el historial para encontrar gastos por fecha o categoría." },
};

export const financialRoutines = {
  immediate: { label: "Apenas hago un gasto", description: "Anotá cada gasto en el momento, mientras todavía lo tenés fresco." },
  daily: { label: "Al cerrar el día", description: "Juntá los gastos del día y anotalos de una vez." },
  weekly: { label: "Una vez por semana", description: "Reservá un rato para anotar pendientes y revisar tus totales." },
};

export type FinancialPreferences = {
  priority: keyof typeof financialPriorities;
  obstacle: keyof typeof financialObstacles;
  routine: keyof typeof financialRoutines;
};

export function readFinancialGoal(value: unknown): FinancialPreferences["priority"] | undefined {
  if (typeof value === "string" && Object.hasOwn(financialPriorities, value)) {
    return value as FinancialPreferences["priority"];
  }
}

export function readFinancialPreferences(value: unknown): FinancialPreferences | undefined {
  if (!value || typeof value !== "object") return;
  const { priority, obstacle, routine } = value as Partial<FinancialPreferences>;
  if (priority && obstacle && routine && Object.hasOwn(financialPriorities, priority)
    && Object.hasOwn(financialObstacles, obstacle) && Object.hasOwn(financialRoutines, routine)) {
    return { priority, obstacle, routine };
  }
}

export type OnboardingAnswers = {
  motivations: string[];
  situation: Situation | null;
  goals: string[];
  customGoal: string;
  accountsConfigured: boolean | null;
  accountDrafts: OnboardingAccountDraft[];
  portfolioDrafts: string[];
  completedAt: string | null;
  goal?: FinancialPreferences["priority"];
  modules?: ModulePreferences;
  preferences?: FinancialPreferences;
};

export const emptyOnboardingAnswers: OnboardingAnswers = {
  motivations: [],
  situation: null,
  goals: [],
  customGoal: "",
  accountsConfigured: null,
  accountDrafts: [],
  portfolioDrafts: [],
  completedAt: null,
};

export const onboardingStorageKey = "mis-finanzas:onboarding";

export function getOnboardingStorageKey(userId?: string | null) {
  return userId ? `${onboardingStorageKey}:${userId}` : onboardingStorageKey;
}

type OnboardingDraft = { step: number; choices: Partial<FinancialPreferences> };

export function loadOnboardingDraft(userId?: string): OnboardingDraft | undefined {
  if (typeof window === "undefined") return;
  try {
    const saved = localStorage.getItem(`${getOnboardingStorageKey(userId)}:draft`);
    if (!saved) return;
    const draft = JSON.parse(saved) as Partial<OnboardingDraft>;
    if (typeof draft.step !== "number" || !Number.isInteger(draft.step) || draft.step < 0) return;
    const { priority, obstacle, routine } = draft.choices ?? {};
    return {
      step: draft.step,
      choices: {
        ...(priority && Object.hasOwn(financialPriorities, priority) ? { priority } : {}),
        ...(obstacle && Object.hasOwn(financialObstacles, obstacle) ? { obstacle } : {}),
        ...(routine && Object.hasOwn(financialRoutines, routine) ? { routine } : {}),
      },
    };
  } catch {
    return undefined;
  }
}

export function saveOnboardingDraft(draft: OnboardingDraft | undefined, userId?: string) {
  try {
    const key = `${getOnboardingStorageKey(userId)}:draft`;
    if (draft) localStorage.setItem(key, JSON.stringify(draft));
    else localStorage.removeItem(key);
  } catch {
    // A browser with storage disabled can still continue through onboarding.
  }
}

export function loadOnboarding(userId?: string | null): OnboardingAnswers {
  if (typeof window === "undefined") return emptyOnboardingAnswers;
  try {
    const saved = localStorage.getItem(getOnboardingStorageKey(userId));
    return saved ? { ...emptyOnboardingAnswers, ...JSON.parse(saved) } : emptyOnboardingAnswers;
  } catch {
    return emptyOnboardingAnswers;
  }
}

export function saveOnboarding(answers: OnboardingAnswers, userId?: string | null) {
  if (typeof window !== "undefined") {
    localStorage.setItem(getOnboardingStorageKey(userId), JSON.stringify(answers));
  }
}

export function isOnboardingComplete(userId?: string | null) {
  return typeof window !== "undefined" && Boolean(loadOnboarding(userId).completedAt);
}
