import {describe, it, expect, vi} from "vitest";

// Mock do firebase-admin para o initializeApp()não quebrar
vi.mock("firebase-admin/app", () => ({initializeApp: vi.fn()}));
vi.mock("firebase-admin/firestore", () => ({
  FieldValue: {serverTimestamp: vi.fn(), delete: vi.fn()},
  getFirestore: vi.fn(),
  Timestamp: {},
}));
vi.mock("firebase-functions", () => ({
  logger: {error: vi.fn()},
  setGlobalOptions: vi.fn(),
}));
vi.mock("firebase-functions/v2/https", () => ({
  HttpsError: class extends Error {},
  onCall: vi.fn((fn) => fn),
}));
vi.mock("firebase-functions/v2/firestore", () => ({
  onDocumentWritten: vi.fn((_, handler) => handler),
}));
vi.mock("firebase-functions/v2/scheduler", () => ({
  onSchedule: vi.fn((_, fn) => fn),
}));
vi.mock("firebase-functions/params", () => ({
  defineSecret: vi.fn(() => ({value: () => ""})),
}));
vi.mock("nodemailer", () => ({default: {createTransport: vi.fn()}}));

import {
  generateCode,
  dateInSaoPaulo,
  isWorkshopDurationAllowed,
  isWorkshopOfferingAvailable,
  isWorkshopParticipantCountAllowed,
  isWorkshopSlotAllowed,
  isBorrowingAllowed,
  isUserProfileComplete,
  normalizeOverduePolicy,
  workshopTimesOverlap,
} from "./index.js";

describe("generateCode", () => {
  it("gera código de 6 caracteres do alfabeto permitido", () => {
    const code = generateCode(new Set());
    expect(code).toHaveLength(6);
    expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
  });

  it("evita códigos existentes", () => {
    const existing = new Set(["AAAAAA"]);
    for (let i = 0; i < 50; i++) {
      expect(generateCode(existing)).not.toBe("AAAAAA");
    }
  });
});

describe("dateInSaoPaulo", () => {
  it("retorna formato YYYY-MM-DD", () => {
    const result = dateInSaoPaulo(0);
    expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("soma dias corretamente", () => {
    const hoje = dateInSaoPaulo(0);
    const amanha = dateInSaoPaulo(1);
    const hojeDate = new Date(hoje + "T00:00:00Z");
    const amanhaDate = new Date(amanha + "T00:00:00Z");
    const diffMs = amanhaDate.getTime() - hojeDate.getTime();
    expect(diffMs).toBe(86400000);
  });
});

describe("workshop schedule validation", () => {
  const settings = {
    weekdays: {start: "08:00", end: "17:00"},
    saturday: {start: "13:00", end: "17:00"},
    blockedDates: [],
    offerings: ["Robótica"],
  };

  it("permite horários dentro do expediente e recusa domingos", () => {
    expect(isWorkshopSlotAllowed("2026-12-07", "08:00", "09:00", settings)).toBe(true);
    expect(isWorkshopSlotAllowed("2026-12-07", "07:00", "08:00", settings)).toBe(false);
    expect(isWorkshopSlotAllowed("2026-12-13", "13:00", "14:00", settings)).toBe(false);
  });

  describe("borrowing restrictions", () => {
    it("allows unrestricted and expired restrictions but blocks active ones and disabled accounts", () => {
      const now = Date.now();
      expect(isBorrowingAllowed({}, "productsUntil", now)).toBe(true);
      expect(isBorrowingAllowed({
        borrowingRestrictions: {
          productsUntil: {toMillis: () => now - 1},
        },
      }, "productsUntil", now)).toBe(true);
      expect(isBorrowingAllowed({
        borrowingRestrictions: {
          productsUntil: {toMillis: () => now + 1},
        },
      }, "productsUntil", now)).toBe(false);
      expect(isBorrowingAllowed({accountStatus: "disabled"}, "booksUntil", now))
        .toBe(false);
    });

    it("keeps the suspension threshold later than the warning threshold", () => {
      const policy = normalizeOverduePolicy({warnAfterDays: 30});
      expect(policy.warnAfterDays).toBe(30);
      expect(policy.blockAfterDays).toBe(31);
    });
  });

  describe("user profile completion", () => {
    it("requires a full name and a valid phone number", () => {
      expect(isUserProfileComplete({name: "Ana Silva", phone: "(84) 99999-1234"})).toBe(true);
      expect(isUserProfileComplete({name: "Ana", phone: "(84) 99999-1234"})).toBe(false);
      expect(isUserProfileComplete({name: "Ana Silva", phone: "12345"})).toBe(false);
      expect(isUserProfileComplete({name: "Ana Silva"})).toBe(false);
    });
  });

  it("só permite sábado à tarde e respeita datas bloqueadas", () => {
    expect(isWorkshopSlotAllowed("2026-12-12", "12:00", "13:00", settings)).toBe(false);
    expect(isWorkshopSlotAllowed("2026-12-12", "13:00", "14:00", settings)).toBe(true);
    expect(isWorkshopSlotAllowed("2026-12-12", "13:00", "14:00", {
      ...settings,
      blockedDates: [{date: "2026-12-12", reason: "Evento"}],
    })).toBe(false);
  });

  it("não considera horários consecutivos como conflito", () => {
    expect(workshopTimesOverlap("10:00", "11:00", "09:00", "10:00")).toBe(false);
    expect(workshopTimesOverlap("09:30", "10:30", "09:00", "10:00")).toBe(true);
  });

  it("só aceita oficinas cadastradas pelo administrador", () => {
    expect(isWorkshopOfferingAvailable("Robótica", settings)).toBe(true);
    expect(isWorkshopOfferingAvailable("robótica", settings)).toBe(true);
    expect(isWorkshopOfferingAvailable("Música", settings)).toBe(false);
    expect(isWorkshopOfferingAvailable("Apresentação do espaço", settings)).toBe(true);
  });

  it("exige no mínimo 2 horas nas oficinas e aceita apresentação de 1 a 2 horas", () => {
    expect(isWorkshopDurationAllowed("Robótica", "09:00", "10:59")).toBe(false);
    expect(isWorkshopDurationAllowed("Robótica", "09:00", "11:00")).toBe(true);
    expect(isWorkshopDurationAllowed("Robótica", "09:00", "13:00")).toBe(true);
    expect(isWorkshopDurationAllowed("Apresentação do espaço", "09:00", "10:00")).toBe(true);
    expect(isWorkshopDurationAllowed("Apresentação do espaço", "09:00", "10:30")).toBe(true);
    expect(isWorkshopDurationAllowed("Apresentação do espaço", "09:00", "11:00")).toBe(true);
    expect(isWorkshopDurationAllowed("Apresentação do espaço", "09:00", "11:01")).toBe(false);
  });

  it("limita a quantidade de participantes entre 1 e 40", () => {
    expect(isWorkshopParticipantCountAllowed(1)).toBe(true);
    expect(isWorkshopParticipantCountAllowed(40)).toBe(true);
    expect(isWorkshopParticipantCountAllowed(41)).toBe(false);
    expect(isWorkshopParticipantCountAllowed(1.5)).toBe(false);
  });
});
