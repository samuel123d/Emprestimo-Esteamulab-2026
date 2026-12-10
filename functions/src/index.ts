import {randomBytes, randomInt, randomUUID} from "node:crypto";
import {initializeApp} from "firebase-admin/app";
import {FieldValue, getFirestore, Timestamp} from "firebase-admin/firestore";
import {logger, setGlobalOptions} from "firebase-functions";
import {onDocumentWritten} from "firebase-functions/v2/firestore";
import {HttpsError, onCall} from "firebase-functions/v2/https";
import {onSchedule} from "firebase-functions/v2/scheduler";
import {defineSecret} from "firebase-functions/params";
import nodemailer from "nodemailer";

initializeApp();
setGlobalOptions({maxInstances: 10, region: "us-central1"});

const smtpUser = defineSecret("SMTP_USER");
const smtpAppPassword = defineSecret("SMTP_APP_PASSWORD");
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const staleClaimMilliseconds = 15 * 60 * 1000;
const codeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const spacePresentationTitle = "Apresentação do espaço";

interface WorkshopRequestRecord {
  date?: string;
  startTime?: string;
  endTime?: string;
  title?: string;
  responsible?: string;
  requesterId?: string;
  requesterName?: string;
  requesterEmail?: string;
  participantCount?: number;
  school?: string;
  notes?: string;
  bookingId?: string;
  status?: string;
}

interface WorkshopHours {
  start: string;
  end: string;
}

interface WorkshopSettings {
  weekdays: WorkshopHours;
  saturday: WorkshopHours;
  blockedDates: {date: string; reason: string}[];
  offerings: string[];
}

interface OverduePolicy {
  warnAfterDays: number;
  blockAfterDays: number;
  baseSuspensionDays: number;
  extraDaysPerOverdueLoan: number;
  maxSuspensionDays: number;
  scope: "products" | "books" | "both";
}

const defaultOverduePolicy: OverduePolicy = {
  warnAfterDays: 1,
  blockAfterDays: 7,
  baseSuspensionDays: 7,
  extraDaysPerOverdueLoan: 7,
  maxSuspensionDays: 30,
  scope: "both",
};

const defaultWorkshopSettings: WorkshopSettings = {
  weekdays: {start: "08:00", end: "17:00"},
  saturday: {start: "13:00", end: "17:00"},
  blockedDates: [],
  offerings: [
    "Pensamento Computacional",
    "Concepção da Abordagem STEAM",
    "Placas Controladoras I",
    "Placas Controladoras II",
    "Prototipação, Modelagem Impressão 3D",
    "IA Generativa e Modelos de Linguagens (LLM)",
    "Robótica Educativa e IoT",
    "BNCC computação na Educação Básica",
    "Serra, Furadeira e Ferramentas de bancada",
    "Metodologias Ativas I: Aprendizagem Baseada em Projetos",
    "Metodologias Ativas I",
    "Metodologias Ativas II",
    "Workshop de IA para educação infantil e anos iniciais",
  ],
};

/**
 * Creates a reservation only when its requested dates do not conflict.
 */
export const createLoanReservation = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Entre para reservar um produto.");
  }

  const itemId = request.data?.itemId;
  const inicio = request.data?.inicio;
  const devolucao = request.data?.devolucao;
  if (
    typeof itemId !== "string" ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(itemId) ||
    !isCalendarDate(inicio) ||
    !isCalendarDate(devolucao)
  ) {
    throw new HttpsError("invalid-argument", "Produto ou datas inválidos.");
  }

  const db = getFirestore();
  const [profileSnapshot, settingsSnapshot] = await Promise.all([
    db.collection("users").doc(request.auth.uid).get(),
    db.collection("settings").doc("app").get(),
  ]);
  const profile = profileSnapshot.data();
  if (!profile || profile.role !== "user") {
    throw new HttpsError(
      "permission-denied",
      "Somente usuários podem criar uma reserva.",
    );
  }
  assertBorrowingAllowed(profile, "productsUntil");

  const maxDays = Number.isInteger(settingsSnapshot.data()?.maxDias) ?
    Math.max(1, Math.min(settingsSnapshot.data()?.maxDias, 365)) :
    30;
  const duration = calendarDayDifference(inicio, devolucao);
  if (
    inicio < dateInSaoPaulo(0) ||
    duration < 1 ||
    duration > maxDays
  ) {
    throw new HttpsError(
      "invalid-argument",
      `A devolução deve ocorrer entre 1 e ${maxDays} dias após o início.`,
    );
  }

  const itemRef = db.collection("items").doc(itemId);
  const availabilityRef = db.collection("itemAvailability").doc(itemId);
  const loanRef = db.collection("loans").doc();
  const code = generateLoanCode();
  const deliveryCode = generateLoanCode(code);
  const loan: Loan & Record<string, string> = {
    itemId,
    userId: request.auth.uid,
    nome: typeof profile.name === "string" ? profile.name : "",
    contato: typeof profile.email === "string" ? profile.email : "",
    inicio,
    devolucao,
    codigo: code,
    codigoEntrega: deliveryCode,
    status: "reservado",
    criado: dateInSaoPaulo(0),
  };
  if (!loan.nome || !loan.contato) {
    throw new HttpsError(
      "failed-precondition",
      "Seu perfil está incompleto. Atualize-o antes de reservar.",
    );
  }

  await db.runTransaction(async (transaction) => {
    const itemSnapshot = await transaction.get(itemRef);
    if (!itemSnapshot.exists) {
      throw new HttpsError("not-found", "Este produto não existe mais.");
    }

    await transaction.get(availabilityRef);
    const existingLoans = await transaction.get(
      db.collection("loans").where("itemId", "==", itemId),
    );
    const periods = existingLoans.docs
      .map((snapshot) => snapshot.data() as Loan)
      .filter((existing) =>
        existing.status === "reservado" || existing.status === "emprestado"
      )
      .map(availabilityPeriod);

    if (periods.some((period) =>
      inicio <= period.devolucao && devolucao >= period.inicio
    )) {
      throw new HttpsError(
        "already-exists",
        "Esse período já foi reservado. Escolha outras datas.",
      );
    }

    transaction.create(loanRef, loan);
    transaction.set(availabilityRef, {
      periods: [...periods, {inicio, devolucao, status: "reservado"}]
        .sort((left, right) => left.inicio.localeCompare(right.inicio)),
      updatedAt: FieldValue.serverTimestamp(),
    });
  });

  return {id: loanRef.id, ...loan};
});

/**
 * Rebuilds the sanitized public schedule, including loans created before deployment.
 */
export const refreshItemAvailability = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Entre para consultar os produtos.");
  }
  await refreshAvailabilityProjection(getFirestore());
  return {success: true};
});

/**
 * Keeps public availability synchronized without exposing borrower details or codes.
 */
export const syncLoanAvailability = onDocumentWritten(
  "loans/{loanId}",
  async (event) => {
    const previous = event.data?.before.data() as Loan | undefined;
    const current = event.data?.after.data() as Loan | undefined;
    const itemIds = new Set(
      [previous?.itemId, current?.itemId]
        .filter((itemId): itemId is string => Boolean(itemId)),
    );
    const db = getFirestore();
    await Promise.all(
      [...itemIds].map((itemId) => rebuildItemAvailability(db, itemId)),
    );
  },
);

export const requestWorkshopBooking = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Entre para solicitar uma oficina.");
  }

  const date = request.data?.date;
  const title = request.data?.title;
  const startTime = request.data?.startTime;
  const endTime = request.data?.endTime;
  const participantCount = request.data?.participantCount;
  const school = request.data?.school;
  const notes = request.data?.notes;
  if (
    !isCalendarDate(date) ||
    typeof title !== "string" ||
    title.trim().length < 2 ||
    title.trim().length > 100 ||
    !isClockTime(startTime) ||
    !isClockTime(endTime) ||
    startTime >= endTime ||
    !isWorkshopParticipantCountAllowed(participantCount) ||
    typeof school !== "string" ||
    school.trim().length < 2 ||
    school.trim().length > 120 ||
    (notes !== undefined && (typeof notes !== "string" || notes.length > 1000))
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Confira a data, horário, oficina, escola e número de participantes.",
    );
  }
  if (!isWorkshopDurationAllowed(title.trim(), startTime, endTime)) {
    throw new HttpsError(
      "invalid-argument",
      title.trim().toLocaleLowerCase("pt-BR") ===
        spacePresentationTitle.toLocaleLowerCase("pt-BR") ?
        "A apresentação do espaço deve durar entre 1 e 2 horas." :
        "A reserva de uma oficina deve ter no mínimo 2 horas.",
    );
  }
  if (date < dateInSaoPaulo(0)) {
    throw new HttpsError("invalid-argument", "Escolha um dia futuro ou hoje.");
  }

  const db = getFirestore();
  const requesterId = request.auth.uid;
  const profileSnapshot = await db.collection("users").doc(requesterId).get();
  const profile = profileSnapshot.data();
  if (!profile || profile.role !== "user") {
    throw new HttpsError(
      "permission-denied",
      "Somente usuários podem solicitar oficinas.",
    );
  }
  if (profile.accountStatus && profile.accountStatus !== "active") {
    throw new HttpsError(
      "permission-denied",
      "Sua conta está desativada. Fale com a equipe do ESTEAMULAB.",
    );
  }
  const requesterName = typeof profile.name === "string" ?
    profile.name.trim() :
    "";
  const requesterEmail = typeof profile.email === "string" ?
    profile.email.trim() :
    "";
  if (!requesterName || !emailPattern.test(requesterEmail)) {
    throw new HttpsError(
      "failed-precondition",
      "Seu perfil precisa ter nome e e-mail válidos para solicitar uma oficina.",
    );
  }

  const requestRef = db.collection("workshopRequests").doc();
  const scheduleRef = db.collection("workshopSchedule").doc(requestRef.id);
  const settingsRef = db.collection("workshopSettings").doc("schedule");
  const workshopTitle = title.trim();
  await db.runTransaction(async (transaction) => {
    const [settingsSnapshot, dayBookings] = await Promise.all([
      transaction.get(settingsRef),
      transaction.get(db.collection("workshopSchedule").where("date", "==", date)),
    ]);
    const settings = parseWorkshopSettings(settingsSnapshot.data());
    if (!isWorkshopOfferingAvailable(workshopTitle, settings)) {
      throw new HttpsError(
        "failed-precondition",
        "Esta oficina não está mais na lista de atividades oferecidas.",
      );
    }
    if (!isWorkshopSlotAllowed(date, startTime, endTime, settings)) {
      throw new HttpsError(
        "failed-precondition",
        "O dia está fechado, bloqueado ou o horário escolhido está fora do expediente.",
      );
    }

    const overlaps = dayBookings.docs.some((bookingSnapshot) => {
      const booking = bookingSnapshot.data();
      return (
        (booking.status === "pending" || booking.status === "confirmed") &&
        workshopTimesOverlap(startTime, endTime, booking.startTime, booking.endTime)
      );
    });
    if (overlaps) {
      throw new HttpsError(
        "already-exists",
        "Este horário acabou de ser solicitado ou confirmado. Escolha outro período.",
      );
    }

    transaction.create(requestRef, {
      date,
      startTime,
      endTime,
      title: workshopTitle,
      responsible: requesterName,
      requesterId,
      requesterName,
      requesterEmail,
      participantCount,
      school: school.trim(),
      notes: typeof notes === "string" ? notes.trim() : "",
      bookingId: scheduleRef.id,
      status: "pending",
      createdAt: FieldValue.serverTimestamp(),
    });
    transaction.create(scheduleRef, {
      date,
      startTime,
      endTime,
      title: workshopTitle,
      responsible: requesterName,
      requestId: requestRef.id,
      status: "pending",
    });
  });

  return {id: requestRef.id, date, startTime, endTime, status: "pending"};
});

export const updateWorkshopHours = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Entre como administrador.");
  }
  const db = getFirestore();
  const adminSnapshot = await db.collection("users").doc(request.auth.uid).get();
  if (adminSnapshot.data()?.role !== "admin") {
    throw new HttpsError(
      "permission-denied",
      "Somente administradores podem alterar os horários.",
    );
  }

  const weekdays = request.data?.weekdays;
  const saturday = request.data?.saturday;
  if (
    !isClockTime(weekdays?.start) ||
    !isClockTime(weekdays?.end) ||
    weekdays.start >= weekdays.end ||
    !isClockTime(saturday?.start) ||
    !isClockTime(saturday?.end) ||
    saturday.start < "12:00" ||
    saturday.start >= saturday.end
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Informe horários válidos; sábado só pode abrir a partir das 12:00.",
    );
  }

  const settingsRef = db.collection("workshopSettings").doc("schedule");
  await db.runTransaction(async (transaction) => {
    const current = await transaction.get(settingsRef);
    const settings = parseWorkshopSettings(current.data());
    transaction.set(settingsRef, {
      weekdays: {start: weekdays.start, end: weekdays.end},
      saturday: {start: saturday.start, end: saturday.end},
      blockedDates: settings.blockedDates,
      offerings: settings.offerings,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
  return {success: true};
});

export const updateWorkshopOfferings = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Entre como administrador.");
  }
  const offerings = request.data?.offerings;
  if (
    !Array.isArray(offerings) ||
    offerings.length < 1 ||
    offerings.length > 40 ||
    offerings.some((title: unknown) =>
      typeof title !== "string" || title.trim().length < 2 || title.trim().length > 100
    )
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Cadastre até 40 oficinas, com nomes entre 2 e 100 caracteres.",
    );
  }
  const normalized = offerings.map((title: string) => title.trim());
  const uniqueTitles = new Set(normalized.map(title => title.toLocaleLowerCase("pt-BR")));
  if (uniqueTitles.size !== normalized.length) {
    throw new HttpsError("invalid-argument", "Remova nomes de oficinas duplicados.");
  }

  const db = getFirestore();
  const adminSnapshot = await db.collection("users").doc(request.auth.uid).get();
  if (adminSnapshot.data()?.role !== "admin") {
    throw new HttpsError(
      "permission-denied",
      "Somente administradores podem alterar as oficinas oferecidas.",
    );
  }

  const settingsRef = db.collection("workshopSettings").doc("schedule");
  await db.runTransaction(async (transaction) => {
    const current = await transaction.get(settingsRef);
    const settings = parseWorkshopSettings(current.data());
    transaction.set(settingsRef, {
      ...settings,
      offerings: normalized,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
  return {success: true};
});

export const setWorkshopDateBlock = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Entre como administrador.");
  }
  const date = request.data?.date;
  const blocked = request.data?.blocked;
  const reason = request.data?.reason;
  if (
    !isCalendarDate(date) ||
    typeof blocked !== "boolean" ||
    (reason !== undefined && (typeof reason !== "string" || reason.length > 120))
  ) {
    throw new HttpsError("invalid-argument", "Data ou motivo de bloqueio inválido.");
  }
  if (date < dateInSaoPaulo(0)) {
    throw new HttpsError("invalid-argument", "Só é possível alterar dias futuros.");
  }

  const db = getFirestore();
  const adminSnapshot = await db.collection("users").doc(request.auth.uid).get();
  if (adminSnapshot.data()?.role !== "admin") {
    throw new HttpsError(
      "permission-denied",
      "Somente administradores podem bloquear ou liberar datas.",
    );
  }

  const settingsRef = db.collection("workshopSettings").doc("schedule");
  await db.runTransaction(async (transaction) => {
    const [settingsSnapshot, dayBookings] = await Promise.all([
      transaction.get(settingsRef),
      transaction.get(db.collection("workshopSchedule").where("date", "==", date)),
    ]);
    const settings = parseWorkshopSettings(settingsSnapshot.data());
    const existing = settings.blockedDates.filter(block => block.date !== date);

    if (blocked && dayBookings.docs.some(snapshot => {
      const status = snapshot.data().status;
      return status === "pending" || status === "confirmed";
    })) {
      throw new HttpsError(
        "failed-precondition",
        "Cancele primeiro os agendamentos pendentes ou confirmados deste dia.",
      );
    }
    if (blocked) {
      existing.push({date, reason: typeof reason === "string" ? reason.trim() : ""});
    }

    transaction.set(settingsRef, {
      ...settings,
      blockedDates: existing,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
  return {success: true};
});

export const decideWorkshopBooking = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Entre como administrador.");
  }
  const requestId = request.data?.requestId;
  const decision = request.data?.decision;
  if (
    typeof requestId !== "string" ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(requestId) ||
    !["approve", "reject", "cancel"].includes(decision)
  ) {
    throw new HttpsError("invalid-argument", "Solicitação ou decisão inválida.");
  }

  const db = getFirestore();
  const adminSnapshot = await db.collection("users").doc(request.auth.uid).get();
  if (adminSnapshot.data()?.role !== "admin") {
    throw new HttpsError(
      "permission-denied",
      "Somente administradores podem decidir solicitações.",
    );
  }

  const requestRef = db.collection("workshopRequests").doc(requestId);
  const adminId = request.auth.uid;
  await db.runTransaction(async (transaction) => {
    const requestSnapshot = await transaction.get(requestRef);
    if (!requestSnapshot.exists) {
      throw new HttpsError("not-found", "Solicitação não encontrada.");
    }
    const workshop = requestSnapshot.data() as WorkshopRequestRecord;
    const scheduleRef = workshop.bookingId ?
        db.collection("workshopSchedule").doc(workshop.bookingId) :
      null;
    const scheduleSnapshot = scheduleRef ?
      await transaction.get(scheduleRef) :
      null;

    if (decision === "approve" && workshop.status !== "pending") {
      throw new HttpsError(
        "failed-precondition",
        "Somente solicitações pendentes podem ser aprovadas.",
      );
    }
    if (decision === "reject" && workshop.status !== "pending") {
      throw new HttpsError(
        "failed-precondition",
        "Somente solicitações pendentes podem ser recusadas.",
      );
    }
    if (decision === "cancel" && workshop.status !== "confirmed") {
      throw new HttpsError(
        "failed-precondition",
        "Somente oficinas confirmadas podem ser canceladas.",
      );
    }
    if (!scheduleRef || !scheduleSnapshot?.exists) {
      throw new HttpsError(
        "failed-precondition",
        "O dia da solicitação não está mais reservado.",
      );
    }
    if ((scheduleSnapshot.data() as {requestId?: string}).requestId !== requestId) {
      throw new HttpsError(
        "failed-precondition",
        "A reserva do dia não corresponde a esta solicitação.",
      );
    }
    if (decision === "approve" && workshop.date! < dateInSaoPaulo(0)) {
      throw new HttpsError(
        "failed-precondition",
        "A data já passou e não pode ser aprovada.",
      );
    }

    const status = decision === "approve" ?
      "confirmed" :
      decision === "reject" ? "rejected" : "cancelled";
    transaction.update(requestRef, {
      status,
      decidedAt: FieldValue.serverTimestamp(),
      decidedBy: adminId,
    });
    if (decision === "approve") {
      transaction.update(scheduleRef, {status: "confirmed"});
    } else {
      transaction.delete(scheduleRef);
    }
  });

  return {success: true};
});

export const manageUserAccount = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Entre como administrador.");
  }
  const db = getFirestore();
  const adminSnapshot = await db.collection("users").doc(request.auth.uid).get();
  if (adminSnapshot.data()?.role !== "admin") {
    throw new HttpsError(
      "permission-denied",
      "Somente administradores podem gerenciar contas.",
    );
  }

  const userId = request.data?.userId;
  const action = request.data?.action;
  if (
    typeof userId !== "string" ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(userId) ||
    !["message", "warn", "block", "deactivate", "reactivate"].includes(action)
  ) {
    throw new HttpsError("invalid-argument", "Usuário ou ação inválidos.");
  }

  const userRef = db.collection("users").doc(userId);
  const notificationRef = db.collection("userNotifications").doc(
    `admin_${randomUUID()}`,
  );
  let notification: {type: string; title: string; message: string} | undefined;
  let update: FirebaseFirestore.UpdateData<FirebaseFirestore.DocumentData> = {};

  if (action === "message" || action === "warn") {
    const message = request.data?.message;
    if (typeof message !== "string" || message.trim().length < 2 || message.length > 1000) {
      throw new HttpsError(
        "invalid-argument",
        "A mensagem precisa ter entre 2 e 1000 caracteres.",
      );
    }
    notification = {
      type: "moderation",
      title: action === "warn" ? "Advertência do ESTEAMULAB" : "Mensagem do administrador",
      message: message.trim(),
    };
  } else if (action === "block") {
    const durationDays = request.data?.durationDays;
    const scope = request.data?.scope;
    if (
      !Number.isInteger(durationDays) ||
      durationDays < 1 ||
      durationDays > 365 ||
      !["products", "books", "both"].includes(scope)
    ) {
      throw new HttpsError("invalid-argument", "Informe uma duração e um escopo válidos.");
    }
    notification = {
      type: "moderation",
      title: "Suspensão temporária de empréstimos",
      message: `Novos empréstimos estão suspensos por ${durationDays} dia(s).`,
    };
    update = {borrowingRestrictions: {scope, durationDays}};
  } else if (action === "deactivate") {
    update = {accountStatus: "disabled"};
  } else {
    update = {accountStatus: "active"};
    notification = {
      type: "moderation",
      title: "Acesso reativado",
      message: "O acesso à sua conta no ESTEAMULAB foi reativado.",
    };
  }

  await db.runTransaction(async (transaction) => {
    const userSnapshot = await transaction.get(userRef);
    const user = userSnapshot.data();
    if (!userSnapshot.exists || user?.role !== "user") {
      throw new HttpsError("not-found", "Usuário comum não encontrado.");
    }

    if (action === "block") {
      const currentRestrictions = user.borrowingRestrictions || {};
      const newRestriction = update.borrowingRestrictions as {
        scope: "products" | "books" | "both";
        durationDays: number;
      };
      const restrictionFields = newRestriction.scope === "both" ?
        ["productsUntil", "booksUntil"] :
        newRestriction.scope === "books" ? ["booksUntil"] : ["productsUntil"];
      const borrowingRestrictions = {...currentRestrictions};
      let until = Timestamp.fromDate(
        new Date(Date.now() + newRestriction.durationDays * 86400000),
      );
      for (const field of restrictionFields) {
        const existing = currentRestrictions[field] as Timestamp | undefined;
        if (existing && existing.toMillis() > until.toMillis()) until = existing;
      }
      for (const field of restrictionFields) {
        borrowingRestrictions[field] = until;
      }
      update = {borrowingRestrictions};
      if (notification) {
        notification.message = `Novas reservas de ${
          newRestriction.scope === "both" ?
            "produtos e livros" :
            newRestriction.scope === "books" ? "livros" : "produtos"
        } estão suspensas por ${newRestriction.durationDays} dia(s), até ${formatTimestamp(until)}.`;
      }
    }

    if (Object.keys(update).length) transaction.update(userRef, update);
    if (notification) {
      transaction.create(notificationRef, {
        userId,
        ...notification,
        read: false,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
  });

  return {success: true};
});

export const updateOverduePolicy = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Entre como administrador.");
  }
  const db = getFirestore();
  const adminSnapshot = await db.collection("users").doc(request.auth.uid).get();
  if (adminSnapshot.data()?.role !== "admin") {
    throw new HttpsError(
      "permission-denied",
      "Somente administradores podem alterar as regras de atraso.",
    );
  }

  const policy = request.data as Partial<OverduePolicy>;
  if (
    !Number.isInteger(policy?.warnAfterDays) ||
    policy.warnAfterDays! < 1 ||
    policy.warnAfterDays! > 30 ||
    !Number.isInteger(policy?.blockAfterDays) ||
    policy.blockAfterDays! <= policy.warnAfterDays! ||
    policy.blockAfterDays! > 365 ||
    !Number.isInteger(policy?.baseSuspensionDays) ||
    policy.baseSuspensionDays! < 1 ||
    policy.baseSuspensionDays! > 30 ||
    !Number.isInteger(policy?.extraDaysPerOverdueLoan) ||
    policy.extraDaysPerOverdueLoan! < 0 ||
    policy.extraDaysPerOverdueLoan! > 30 ||
    !Number.isInteger(policy?.maxSuspensionDays) ||
    policy.maxSuspensionDays! < policy.baseSuspensionDays! ||
    policy.maxSuspensionDays! > 365 ||
    !["products", "books", "both"].includes(policy?.scope || "")
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Confira os limites da política: o bloqueio deve começar depois do aviso e as durações precisam ser válidas.",
    );
  }

  await db.collection("moderationSettings").doc("overduePolicy").set({
    warnAfterDays: policy.warnAfterDays,
    blockAfterDays: policy.blockAfterDays,
    baseSuspensionDays: policy.baseSuspensionDays,
    extraDaysPerOverdueLoan: policy.extraDaysPerOverdueLoan,
    maxSuspensionDays: policy.maxSuspensionDays,
    scope: policy.scope,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: request.auth.uid,
  });
  return {success: true};
});

export const notifyWorkshopAdmins = onDocumentWritten(
  {
    document: "workshopRequests/{requestId}",
    retry: true,
    secrets: [smtpUser, smtpAppPassword],
  },
  async (event) => {
    const previous = event.data?.before.exists ?
      event.data.before.data() as WorkshopRequestRecord :
      undefined;
    const current = event.data?.after.exists ?
      event.data.after.data() as WorkshopRequestRecord :
      undefined;
    if (!current) return;

    let subject: string;
    let action: string;
    if (!previous) {
      subject = `Nova solicitação de oficina: ${current.title || "sem título"}`;
      action = "solicitada e aguardando aprovação";
    } else {
      if (previous.status === current.status) return;
      action = current.status === "confirmed" ?
        "aprovada" :
        current.status === "rejected" ?
          "recusada" :
          current.status === "cancelled" ? "cancelada" : "";
      if (!action) return;
      subject = `Oficina ${action}: ${current.title || "sem título"}`;
    }

    await sendAdminNotification(
      getFirestore(),
      event.id,
      subject,
      [
        `A oficina "${current.title || "sem título"}" foi ${action}.`,
        `Data: ${formatNotificationDate(current.date)}.`,
        `Horário: ${current.startTime || "não informado"}–${current.endTime || "não informado"}.`,
        `Responsável: ${current.requesterName || current.responsible || "não informado"}.`,
        `Escola: ${current.school || "não informada"}.`,
        `Participantes: ${current.participantCount ?? "não informado"}.`,
        `Observações: ${current.notes || "nenhuma"}.`,
        `E-mail: ${current.requesterEmail || "não informado"}.`,
      ].join("\n"),
    );
  },
);

export const notifyWorkshopRequester = onDocumentWritten(
  {
    document: "workshopRequests/{requestId}",
    retry: true,
  },
  async (event) => {
    const previous = event.data?.before.exists ?
      event.data.before.data() as WorkshopRequestRecord :
      undefined;
    const current = event.data?.after.exists ?
      event.data.after.data() as WorkshopRequestRecord :
      undefined;
    if (!current || typeof current.requesterId !== "string") return;
    if (previous && previous.status === current.status) return;

    const activity = current.status === "pending" ?
      "Sua solicitação está aguardando confirmação da equipe." :
      current.status === "confirmed" ?
        "Sua solicitação foi confirmada." :
        current.status === "rejected" ?
          "Sua solicitação foi recusada. Consulte a equipe se precisar de mais informações." :
          current.status === "cancelled" ? "Sua solicitação foi cancelada." : "";
    if (!activity) return;

    const date = formatNotificationDate(current.date);
    await createUserNotification(
      getFirestore(),
      current.requesterId,
      `workshop_${event.id}`,
      {
        type: "workshop",
        title: current.status === "pending" ? "Solicitação recebida" : "Atualização da oficina",
        message: `${activity} ${current.title || "Oficina"} · ${date} · ${current.startTime || "--:--"}–${current.endTime || "--:--"}.`,
      },
    );
  },
);

export const notifyProductLoanAdmins = makeLoanAdminNotification(
  "loans/{loanId}",
  "produto",
);

export const notifyBookLoanAdmins = makeLoanAdminNotification(
  "bookLoans/{loanId}",
  "livro",
);

export const notifyProductLoanOwners = makeUserLoanNotification(
  "loans/{loanId}",
  "produto",
);

export const notifyBookLoanOwners = makeUserLoanNotification(
  "bookLoans/{loanId}",
  "livro",
);

async function refreshAvailabilityProjection(
  db: FirebaseFirestore.Firestore,
): Promise<void> {
  const [loansSnapshot, availabilitySnapshot] = await Promise.all([
    db.collection("loans").get(),
    db.collection("itemAvailability").get(),
  ]);
  const periodsByItem = new Map<string, ReturnType<typeof availabilityPeriod>[]>();
  for (const snapshot of loansSnapshot.docs) {
    const loan = snapshot.data() as Loan;
    if (
      !loan.itemId ||
      (loan.status !== "reservado" && loan.status !== "emprestado")
    ) {
      continue;
    }
    const periods = periodsByItem.get(loan.itemId) || [];
    periods.push(availabilityPeriod(loan));
    periodsByItem.set(loan.itemId, periods);
  }

  const operations = new Map<string, {
    ref: FirebaseFirestore.DocumentReference;
    data?: {periods: ReturnType<typeof availabilityPeriod>[]};
  }>();
  for (const [itemId, periods] of periodsByItem) {
    operations.set(itemId, {
      ref: db.collection("itemAvailability").doc(itemId),
      data: {
        periods: periods.sort((left, right) =>
          left.inicio.localeCompare(right.inicio)
        ),
      },
    });
  }
  for (const snapshot of availabilitySnapshot.docs) {
    if (!periodsByItem.has(snapshot.id)) {
      operations.set(snapshot.id, {ref: snapshot.ref});
    }
  }

  const entries = [...operations.values()];
  for (let offset = 0; offset < entries.length; offset += 450) {
    const batch = db.batch();
    for (const entry of entries.slice(offset, offset + 450)) {
      if (entry.data) {
        batch.set(entry.ref, {
          ...entry.data,
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        batch.delete(entry.ref);
      }
    }
    await batch.commit();
  }
}

async function rebuildItemAvailability(
  db: FirebaseFirestore.Firestore,
  itemId: string,
): Promise<void> {
  const loans = await db.collection("loans")
    .where("itemId", "==", itemId)
    .get();
  const periods = loans.docs
    .map((snapshot) => snapshot.data() as Loan)
    .filter((loan) =>
      loan.status === "reservado" || loan.status === "emprestado"
    )
    .map(availabilityPeriod)
    .sort((left, right) => left.inicio.localeCompare(right.inicio));
  const ref = db.collection("itemAvailability").doc(itemId);
  if (periods.length) {
    await ref.set({periods, updatedAt: FieldValue.serverTimestamp()});
  } else {
    await ref.delete();
  }
}

function availabilityPeriod(loan: Loan): {
  inicio: string;
  devolucao: string;
  status: string;
} {
  const retiradaDate = typeof loan.retirado === "string" ?
    loan.retirado.slice(0, 10) :
    "";
  return {
    inicio: isCalendarDate(loan.inicio) ?
      loan.inicio :
      isCalendarDate(retiradaDate) ?
        retiradaDate :
        isCalendarDate(loan.criado) ? loan.criado : dateInSaoPaulo(0),
    devolucao: isCalendarDate(loan.devolucao) ?
      loan.devolucao :
      dateInSaoPaulo(0),
    status: loan.status || "reservado",
  };
}

function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isClockTime(value: unknown): value is string {
  return typeof value === "string" &&
    /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function parseWorkshopSettings(
  value?: FirebaseFirestore.DocumentData,
): WorkshopSettings {
  const weekdays = value?.weekdays as Partial<WorkshopHours> | undefined;
  const saturday = value?.saturday as Partial<WorkshopHours> | undefined;
  const rawBlockedDates = value?.blockedDates;
  const blockedDates = Array.isArray(rawBlockedDates) ?
    rawBlockedDates.filter((entry): entry is {date: string; reason: string} =>
      typeof entry === "object" &&
      entry !== null &&
      isCalendarDate(entry.date) &&
      typeof entry.reason === "string"
    ) :
    defaultWorkshopSettings.blockedDates;
  const rawOfferings = value?.offerings;
  const parsedOfferings = Array.isArray(rawOfferings) ?
    rawOfferings.filter((title): title is string =>
      typeof title === "string" && title.trim().length >= 2 && title.trim().length <= 100
    ).map(title => title.trim()) :
    [];
  const offerings = parsedOfferings.length ?
    parsedOfferings :
    defaultWorkshopSettings.offerings;

  return {
    weekdays: {
      start: isClockTime(weekdays?.start) ?
        weekdays.start :
        defaultWorkshopSettings.weekdays.start,
      end: isClockTime(weekdays?.end) ?
        weekdays.end :
        defaultWorkshopSettings.weekdays.end,
    },
    saturday: {
      start: isClockTime(saturday?.start) ?
        saturday.start :
        defaultWorkshopSettings.saturday.start,
      end: isClockTime(saturday?.end) ?
        saturday.end :
        defaultWorkshopSettings.saturday.end,
    },
    blockedDates,
    offerings,
  };
}

export function isWorkshopOfferingAvailable(
  title: string,
  settings: WorkshopSettings,
): boolean {
  const normalizedTitle = title.trim().toLocaleLowerCase("pt-BR");
  if (normalizedTitle === spacePresentationTitle.toLocaleLowerCase("pt-BR")) {
    return true;
  }
  return settings.offerings.some(
    offering => offering.toLocaleLowerCase("pt-BR") === normalizedTitle,
  );
}

export function isWorkshopDurationAllowed(
  title: string,
  startTime: string,
  endTime: string,
): boolean {
  if (!isClockTime(startTime) || !isClockTime(endTime)) return false;
  const [startHour, startMinute] = startTime.split(":").map(Number);
  const [endHour, endMinute] = endTime.split(":").map(Number);
  const duration = endHour * 60 + endMinute - startHour * 60 - startMinute;
  const isSpacePresentation = title.trim().toLocaleLowerCase("pt-BR") ===
    spacePresentationTitle.toLocaleLowerCase("pt-BR");
  return isSpacePresentation ?
    duration >= 60 && duration <= 120 :
    duration >= 120;
}

export function isWorkshopParticipantCountAllowed(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 40;
}

export function isWorkshopSlotAllowed(
  date: string,
  startTime: string,
  endTime: string,
  settings: WorkshopSettings,
): boolean {
  if (
    !isCalendarDate(date) ||
    !isClockTime(startTime) ||
    !isClockTime(endTime) ||
    startTime >= endTime ||
    settings.blockedDates.some(block => block.date === date)
  ) {
    return false;
  }
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  if (weekday === 0) return false;
  const hours = weekday === 6 ? settings.saturday : settings.weekdays;
  return (
    isClockTime(hours.start) &&
    isClockTime(hours.end) &&
    hours.start < hours.end &&
    startTime >= hours.start &&
    endTime <= hours.end
  );
}

export function workshopTimesOverlap(
  startTime: string,
  endTime: string,
  otherStart: string,
  otherEnd: string,
): boolean {
  return startTime < otherEnd && endTime > otherStart;
}

function calendarDayDifference(start: string, end: string): number {
  return Math.round(
    (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) /
      86400000,
  );
}

export function normalizeOverduePolicy(
  value?: FirebaseFirestore.DocumentData,
): OverduePolicy {
  const raw = value || {};
  const inRange = (candidate: unknown, min: number, max: number, fallback: number) =>
    Number.isInteger(candidate) && Number(candidate) >= min && Number(candidate) <= max ?
      Number(candidate) :
      fallback;
  const warnAfterDays = inRange(
    raw.warnAfterDays,
    1,
    30,
    defaultOverduePolicy.warnAfterDays,
  );
  const baseSuspensionDays = inRange(
    raw.baseSuspensionDays,
    1,
    30,
    defaultOverduePolicy.baseSuspensionDays,
  );
  const maxSuspensionDays = inRange(
    raw.maxSuspensionDays,
    baseSuspensionDays,
    365,
    defaultOverduePolicy.maxSuspensionDays,
  );
  return {
    warnAfterDays,
    blockAfterDays: inRange(
      raw.blockAfterDays,
      warnAfterDays + 1,
      365,
      Math.max(warnAfterDays + 1, defaultOverduePolicy.blockAfterDays),
    ),
    baseSuspensionDays,
    extraDaysPerOverdueLoan: inRange(
      raw.extraDaysPerOverdueLoan,
      0,
      30,
      defaultOverduePolicy.extraDaysPerOverdueLoan,
    ),
    maxSuspensionDays,
    scope: ["products", "books", "both"].includes(raw.scope) ?
      raw.scope :
      defaultOverduePolicy.scope,
  };
}

function assertBorrowingAllowed(
  profile: FirebaseFirestore.DocumentData,
  field: "productsUntil" | "booksUntil",
): void {
  if (!isBorrowingAllowed(profile, field)) {
    if (!profile.accountStatus || profile.accountStatus === "active") {
      const until = profile.borrowingRestrictions?.[field] as Timestamp;
      throw new HttpsError(
        "permission-denied",
        `Novos empréstimos estão suspensos até ${formatTimestamp(until)}.`,
      );
    }
    throw new HttpsError(
      "permission-denied",
      "Sua conta está desativada. Fale com a equipe do ESTEAMULAB.",
    );
  }
}

export function isBorrowingAllowed(
  profile: FirebaseFirestore.DocumentData,
  field: "productsUntil" | "booksUntil",
  now = Date.now(),
): boolean {
  if (profile.accountStatus && profile.accountStatus !== "active") return false;
  const until = profile.borrowingRestrictions?.[field];
  return !(until && typeof until.toMillis === "function" && until.toMillis() > now);
}

function formatTimestamp(value: Timestamp): string {
  return value.toDate().toLocaleDateString("pt-BR", {
    timeZone: "America/Sao_Paulo",
  });
}

async function createOverdueWarningOnce(
  db: FirebaseFirestore.Firestore,
  userId: string,
  kind: "produto" | "livro",
  loanId: string,
  daysLate: number,
  dueDate: string,
): Promise<void> {
  const markerRef = db.collection("overdueWarningDeliveries")
    .doc(`${kind}_${loanId}`);
  const notificationRef = db.collection("userNotifications")
    .doc(`overdue_${kind}_${loanId}`);
  const userRef = db.collection("users").doc(userId);

  await db.runTransaction(async (transaction) => {
    const [markerSnapshot, userSnapshot] = await Promise.all([
      transaction.get(markerRef),
      transaction.get(userRef),
    ]);
    if (markerSnapshot.exists || !userSnapshot.exists) return;
    transaction.create(markerRef, {
      userId,
      loanId,
      kind,
      createdAt: FieldValue.serverTimestamp(),
    });
    transaction.create(notificationRef, {
      userId,
      type: "moderation",
      title: "Atraso na devolução",
      message: `O empréstimo de ${kind} venceu em ${dueDate} e está ${daysLate} dia(s) atrasado. Devolva o item para evitar suspensão de novos empréstimos.`,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });
  });
}

async function applyAutomaticBorrowingPenalty(
  db: FirebaseFirestore.Firestore,
  userId: string,
  overdue: {
    productLoanIds: string[];
    bookLoanIds: string[];
    eligibleLoanIds: string[];
  },
  policy: OverduePolicy,
): Promise<void> {
  const userRef = db.collection("users").doc(userId);
  const penaltyRef = db.collection("automaticOverduePenalties").doc(userId);
  await db.runTransaction(async (transaction) => {
    const [userSnapshot, penaltySnapshot] = await Promise.all([
      transaction.get(userRef),
      transaction.get(penaltyRef),
    ]);
    const user = userSnapshot.data();
    if (
      !userSnapshot.exists ||
      user?.role !== "user" ||
      (user.accountStatus && user.accountStatus !== "active")
    ) {
      return;
    }

    const priorLoanIds = Array.isArray(penaltySnapshot.data()?.loanIds) ?
      penaltySnapshot.data()?.loanIds as string[] :
      [];
    const newlyEligible = overdue.eligibleLoanIds
      .filter((loanId) => !priorLoanIds.includes(loanId))
      .sort();
    if (!newlyEligible.length) return;

    const durationDays = Math.min(
      policy.maxSuspensionDays,
      policy.baseSuspensionDays +
        Math.max(0, overdue.eligibleLoanIds.length - 1) *
          policy.extraDaysPerOverdueLoan,
    );
    let until = Timestamp.fromDate(
      new Date(Date.now() + durationDays * 86400000),
    );
    const restrictionFields = policy.scope === "both" ?
      ["productsUntil", "booksUntil"] as const :
      policy.scope === "books" ? ["booksUntil"] as const : ["productsUntil"] as const;
    const restrictions = {...(user.borrowingRestrictions || {})};
    for (const field of restrictionFields) {
      const current = restrictions[field];
      if (current instanceof Timestamp && current.toMillis() > until.toMillis()) {
        until = current;
      }
    }
    for (const field of restrictionFields) {
      restrictions[field] = until;
    }

    const penaltyCount = Number(penaltySnapshot.data()?.penaltyCount || 0) + 1;
    const notificationRef = db.collection("userNotifications")
      .doc(`auto_penalty_${userId}_${penaltyCount}`);
    const message = `Por ${overdue.eligibleLoanIds.length} empréstimo(s) com mais de ${policy.blockAfterDays} dias de atraso, novos empréstimos de ${
      policy.scope === "both" ? "produtos e livros" :
        policy.scope === "books" ? "livros" : "produtos"
    } estão suspensos por até ${durationDays} dia(s), até ${formatTimestamp(until)}.`;

    transaction.update(userRef, {borrowingRestrictions: restrictions});
    transaction.set(penaltyRef, {
      loanIds: [...priorLoanIds, ...newlyEligible],
      penaltyCount,
      updatedAt: FieldValue.serverTimestamp(),
    });
    transaction.create(notificationRef, {
      userId,
      type: "moderation",
      title: "Suspensão automática por atraso",
      message,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });
  });
}

function generateLoanCode(excluded = ""): string {
  let code = "";
  do {
    code = Array.from(
      {length: 6},
      () => codeAlphabet[randomInt(codeAlphabet.length)],
    ).join("");
  } while (code === excluded);
  return code;
}

export function generateCode(existing: Set<string>): string {
  let code: string;
  do {
    code = Array.from(randomBytes(6), (b) =>
      codeAlphabet[b % codeAlphabet.length],
    ).join("");
  } while (existing.has(code));
  return code;
}

//empréstimo com verificação de se não tá duplicado e geração segura de códigos

export const createLoan = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Entre para fazer um empréstimo.");
  }

  const {itemId, devolucao} = request.data ?? {};
  if (typeof itemId !== "string" || !itemId || itemId.length > 128) {
    throw new HttpsError("invalid-argument", "Produto inválido.");
  }
  if (
    typeof devolucao !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(devolucao)
  ) {
    throw new HttpsError("invalid-argument", "Data de devolução inválida.");
  }

  const db = getFirestore();
  const uid = request.auth.uid;

  // Valida se o produto existe
  const itemDoc = await db.collection("items").doc(itemId).get();
  if (!itemDoc.exists) {
    throw new HttpsError("not-found", "Produto não encontrado.");
  }

  // Valida se o usuário existe
  const userDoc = await db.collection("users").doc(uid).get();
  if (!userDoc.exists) {
    throw new HttpsError("not-found", "Perfil não encontrado.");
  }
  const userData = userDoc.data()!;

  // Valida o prazo máximo
  const settingsDoc = await db.collection("settings").doc("app").get();
  const maxDias = settingsDoc.data()?.maxDias ?? 30;
  const today = dateInSaoPaulo(0);
  if (devolucao <= today) {
    throw new HttpsError(
      "invalid-argument",
      "A data de devolução deve ser futura.",
    );
  }
  const maxDate = dateInSaoPaulo(maxDias);
  if (devolucao > maxDate) {
    throw new HttpsError(
      "invalid-argument",
      `Prazo máximo de ${maxDias} dias.`,
    );
  }

  // Verifica se já existe empréstimo ativo para este produto
  const activeLoan = await db
    .collection("loans")
    .where("itemId", "==", itemId)
    .where("status", "in", ["reservado", "emprestado"])
    .limit(1)
    .get();
  if (!activeLoan.empty) {
    throw new HttpsError(
      "already-exists",
      "Este produto já possui um empréstimo ativo.",
    );
  }

  // Coleta códigos existentes para evitar colisões
  const allLoans = await db.collection("loans")
    .select("codigo", "codigoEntrega")
    .get();
  const usedCodes = new Set<string>();
  for (const doc of allLoans.docs) {
    const d = doc.data();
    if (d.codigo) usedCodes.add(d.codigo);
    if (d.codigoEntrega) usedCodes.add(d.codigoEntrega);
  }

  const codigo = generateCode(usedCodes);
  usedCodes.add(codigo);
  const codigoEntrega = generateCode(usedCodes);

  const loanRef = db.collection("loans").doc();
  await loanRef.set({
    itemId,
    userId: uid,
    nome: userData.name || "",
    contato: userData.email || "",
    devolucao,
    codigo,
    codigoEntrega,
    status: "reservado",
    criado: today,
  });

  return {
    id: loanRef.id,
    codigo,
    codigoEntrega,
  };
});

interface Loan {
  criado?: string;
  contato?: string;
  nome?: string;
  userId?: string;
  itemId?: string;
  inicio?: string;
  devolucao?: string;
  retirado?: string;
  codigo?: string;
  codigoEntrega?: string;
  status?: string;
  emailReminderStatus?: string;
  emailReminderClaimedAt?: Timestamp;
  emailReminderClaimToken?: string;
}

function makeUserLoanNotification(
  document: string,
  kind: "produto" | "livro",
) {
  return onDocumentWritten(
    {document, retry: true},
    async (event) => {
      const previous = event.data?.before.exists ?
        event.data.before.data() as Record<string, unknown> :
        undefined;
      const current = event.data?.after.exists ?
        event.data.after.data() as Record<string, unknown> :
        undefined;
      if (!current || typeof current.userId !== "string") return;
      if (previous && previous.status === current.status) return;

      const statusMessages: Record<string, string> = {
        reservado: "Seu pedido de empréstimo foi registrado.",
        emprestado: "O empréstimo foi retirado e está em andamento.",
        devolvido: "A devolução do empréstimo foi registrada.",
        cancelado: "O empréstimo foi cancelado.",
      };
      const status = typeof current.status === "string" ? current.status : "";
      const activity = statusMessages[status];
      if (!activity) return;

      await createUserNotification(
        getFirestore(),
        current.userId,
        `loan_${kind}_${event.id}`,
        {
          type: "loan",
          title: `Atualização do empréstimo de ${kind}`,
          message: activity,
        },
      );
    },
  );
}

function makeLoanAdminNotification(
  document: string,
  kind: "produto" | "livro",
) {
  return onDocumentWritten(
    {
      document,
      retry: true,
      secrets: [smtpUser, smtpAppPassword],
    },
    async (event) => {
      const previous = event.data?.before.exists ?
        event.data.before.data() as Record<string, unknown> :
        undefined;
      const current = event.data?.after.exists ?
        event.data.after.data() as Record<string, unknown> :
        undefined;
      if (!current) return;
      if (!previous && kind === "livro" && current.origem === "planilha") return;
      if (previous && previous.status === current.status) return;

      const action = previous ?
        `status atualizado para ${notificationStatus(current.status)}` :
        "novo pedido de empréstimo";
      const itemId = kind === "livro" ? current.bookId : current.itemId;
      const collectionName = kind === "livro" ? "books" : "items";
      const itemSnapshot = typeof itemId === "string" ?
        await getFirestore().collection(collectionName).doc(itemId).get() :
        null;
      const itemName = kind === "livro" ?
        itemSnapshot?.data()?.titulo :
        itemSnapshot?.data()?.nome;
      const subject = `${kind === "livro" ? "Livro" : "Produto"}: ${action}`;
      const body = [
        `O empréstimo de ${kind} foi ${action}.`,
        `Item: ${typeof itemName === "string" ? itemName : "não encontrado"}.`,
        `Usuário: ${typeof current.nome === "string" ? current.nome : "não informado"}.`,
        `E-mail: ${typeof current.contato === "string" ? current.contato : "não informado"}.`,
        `Início: ${typeof current.inicio === "string" ? formatNotificationDate(current.inicio) : "não informado"}.`,
        `Devolução: ${typeof current.devolucao === "string" ? formatNotificationDate(current.devolucao) : "não informada"}.`,
      ].join("\n");

      await sendAdminNotification(getFirestore(), event.id, subject, body);
    },
  );
}

function notificationStatus(status: unknown): string {
  if (status === "reservado") return "reservado";
  if (status === "emprestado") return "retirado";
  if (status === "devolvido") return "devolvido";
  if (status === "cancelado") return "cancelado";
  return typeof status === "string" ? status : "desconhecido";
}

function formatNotificationDate(value: unknown): string {
  return isCalendarDate(value) ? value.split("-").reverse().join("/") : "não informada";
}

async function sendAdminNotification(
  db: FirebaseFirestore.Firestore,
  eventId: string,
  subject: string,
  text: string,
): Promise<void> {
  const deliveryRef = db.collection("adminEmailDeliveries").doc(eventId);
  const claimToken = randomUUID();
  const claimed = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(deliveryRef);
    const delivery = snapshot.data();
    if (delivery?.status === "sent") return false;
    const claimTime = (delivery?.claimedAt as Timestamp | undefined)?.toMillis() || 0;
    if (
      delivery?.status === "sending" &&
      Date.now() - claimTime < staleClaimMilliseconds
    ) {
      throw new Error("A notificação deste evento já está sendo enviada.");
    }

    transaction.set(deliveryRef, {
      status: "sending",
      claimToken,
      claimedAt: FieldValue.serverTimestamp(),
    });
    return true;
  });
  if (!claimed) return;

  try {
    const sender = smtpUser.value().trim();
    const appPassword = smtpAppPassword.value().replace(/\s/g, "");
    if (!emailPattern.test(sender) || !appPassword) {
      throw new Error("Configure SMTP_USER e SMTP_APP_PASSWORD nos segredos do Firebase.");
    }

    const adminSnapshot = await db.collection("users")
      .where("role", "==", "admin")
      .get();
    const recipients = [...new Set(adminSnapshot.docs
      .map(snapshot => snapshot.data().email)
      .filter((email): email is string =>
        typeof email === "string" && emailPattern.test(email.trim())
      )
      .map(email => email.trim()))];
    if (recipients.length === 0) {
      throw new Error("Nenhum perfil administrador tem um e-mail válido.");
    }

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {user: sender, pass: appPassword},
    });
    await transporter.sendMail({
      from: `"ESTEAMULAB" <${sender}>`,
      to: recipients.join(", "),
      subject,
      text,
    });

    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(deliveryRef);
      if (snapshot.data()?.claimToken !== claimToken) return;
      transaction.update(deliveryRef, {
        status: "sent",
        sentAt: FieldValue.serverTimestamp(),
        claimedAt: FieldValue.delete(),
        claimToken: FieldValue.delete(),
      });
    });
  } catch (error) {
    try {
      await db.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(deliveryRef);
        if (snapshot.data()?.claimToken !== claimToken) return;
        transaction.update(deliveryRef, {
          status: "failed",
          failedAt: FieldValue.serverTimestamp(),
          claimedAt: FieldValue.delete(),
          claimToken: FieldValue.delete(),
          errorCode: getErrorCode(error) || "notification-error",
        });
      });
    } catch (stateError) {
      logger.error("Não foi possível atualizar o estado do aviso por e-mail", {
        eventId,
        errorCode: getErrorCode(stateError),
      });
    }
    logger.error("Falha ao notificar os administradores por e-mail", {
      eventId,
      errorCode: getErrorCode(error),
      responseCode: getResponseCode(error),
    });
    throw error;
  }
}

  // Envia um lembrete sob demanda, apenas para administradores autenticados
export const sendLoanReminder = onCall(
  {secrets: [smtpUser, smtpAppPassword]},
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Entre para enviar um lembrete.");
    }

    const db = getFirestore();
    const adminProfile = await db
      .collection("users")
      .doc(request.auth.uid)
      .get();
    if (adminProfile.data()?.role !== "admin") {
      throw new HttpsError(
        "permission-denied",
        "Somente administradores podem enviar lembretes.",
      );
    }

    const loanId = request.data?.loanId;
    if (typeof loanId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(loanId)) {
      throw new HttpsError("invalid-argument", "Empréstimo inválido.");
    }

    try {
      const sent = await sendReminderOnce(db, loanId);
      return {success: true, alreadySent: !sent};
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      logger.error("Falha ao enviar lembrete manual", {
        loanId,
        errorCode: getErrorCode(error),
        responseCode: getResponseCode(error),
      });
      throw mapEmailError(error);
    }
  },
);

export const notifyUserMessages = onCall(
  {secrets: [smtpUser, smtpAppPassword]},
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Entre para atualizar seu perfil.");
    }

    const db = getFirestore();
    const profileSnapshot = await db.collection("users").doc(request.auth.uid).get();
    const profile = profileSnapshot.data();
    if (!profile || !["user", "admin"].includes(profile.role)) {
      throw new HttpsError(
        "permission-denied",
        "Somente contas do ESTEAMULAB podem solicitar este comunicado.",
      );
    }
    await createPlatformUpdateNotification(db, request.auth.uid);
    const updateEmailSent = await sendPlatformUpdateEmailOnce(
      db,
      request.auth.uid,
      profile,
    );
    const profileReminderSent = profile.role !== "user" || isUserProfileComplete(profile) ?
      false :
      await sendProfileCompletionEmailOnce(db, request.auth.uid, profile);
    return {updateEmailSent, profileReminderSent};
  },
);

export const announceUpdatesToNewUsers = onDocumentWritten(
  {
    document: "users/{userId}",
    retry: true,
    secrets: [smtpUser, smtpAppPassword],
  },
  async (event) => {
    if (event.data?.before.exists) return;
    const profile = event.data?.after.data();
    if (!profile || !["user", "admin"].includes(profile.role)) return;
    await createPlatformUpdateNotification(getFirestore(), event.params.userId);
    await sendPlatformUpdateEmailOnce(
      getFirestore(),
      event.params.userId,
      profile,
    );
  },
);


   // Envia lembretes de devolução diariamente às 09:00 (São Paulo), uma vez por empréstimo.
 
export const sendAutomaticLoanReminders = onSchedule(
  {
    schedule: "0 9 * * *",
    timeZone: "America/Sao_Paulo",
    secrets: [smtpUser, smtpAppPassword],
    retryCount: 3,
  },
  async () => {
    const db = getFirestore();
    const settings = await db.collection("settings").doc("app").get();
    const rawNoticeDays = settings.data()?.diasAviso ?? 1;
    const noticeDays = Number.isInteger(rawNoticeDays) ?
      Math.max(0, Math.min(rawNoticeDays, 365)) :
      1;
    const cutoffDate = dateInSaoPaulo(noticeDays);
    const loans = await db.collection("loans")
      .where("status", "==", "emprestado")
      .where("devolucao", "<=", cutoffDate)
      .get();
    const failures: string[] = [];

    for (const loanSnapshot of loans.docs) {
      try {
        await sendReminderOnce(db, loanSnapshot.id);
      } catch (error) {
        failures.push(loanSnapshot.id);
        logger.error("Falha ao enviar lembrete automático", {
          loanId: loanSnapshot.id,
          errorCode: getErrorCode(error),
          responseCode: getResponseCode(error),
        });
      }
    }

    if (failures.length) {
      throw new Error(
        `Falha ao enviar lembretes automáticos para ${failures.length} empréstimo(s).`,
      );
    }
  },
);

export const sendProfileCompletionReminders = onSchedule(
  {
    schedule: "15 9 * * *",
    timeZone: "America/Sao_Paulo",
    secrets: [smtpUser, smtpAppPassword],
    retryCount: 3,
  },
  async () => {
    const db = getFirestore();
    const users = await db.collection("users")
      .where("role", "in", ["user", "admin"])
      .get();
    const failures: string[] = [];

    for (const userSnapshot of users.docs) {
      const profile = userSnapshot.data();
      if (isUserProfileComplete(profile)) continue;
      try {
        await sendProfileCompletionEmailOnce(db, userSnapshot.id, profile);
      } catch (error) {
        failures.push(userSnapshot.id);
        logger.error("Falha ao enviar aviso para completar perfil", {
          userId: userSnapshot.id,
          errorCode: getErrorCode(error),
          responseCode: getResponseCode(error),
        });
      }
    }

    if (failures.length) {
      throw new Error(
        `Falha ao enviar avisos de perfil incompleto para ${failures.length} usuário(s).`,
      );
    }
  },
);

export const sendPlatformUpdateAnnouncements = onSchedule(
  {
    schedule: "30 9 * * *",
    timeZone: "America/Sao_Paulo",
    secrets: [smtpUser, smtpAppPassword],
    retryCount: 3,
  },
  async () => {
    const db = getFirestore();
    const users = await db.collection("users")
      .where("role", "in", ["user", "admin"])
      .get();
    const failures: string[] = [];

    for (const userSnapshot of users.docs) {
      try {
        await createPlatformUpdateNotification(db, userSnapshot.id);
        await sendPlatformUpdateEmailOnce(db, userSnapshot.id, userSnapshot.data());
      } catch (error) {
        failures.push(userSnapshot.id);
        logger.error("Falha ao enviar comunicado de atualização", {
          userId: userSnapshot.id,
          errorCode: getErrorCode(error),
          responseCode: getResponseCode(error),
        });
      }
    }

    if (failures.length) {
      throw new Error(
        `Falha ao enviar comunicados de atualização para ${failures.length} usuário(s).`,
      );
    }
  },
);

export const enforceOverdueBorrowingPolicy = onSchedule(
  {
    schedule: "0 8 * * *",
    timeZone: "America/Sao_Paulo",
    retryCount: 3,
  },
  async () => {
    const db = getFirestore();
    const [productLoans, bookLoans, policySnapshot] = await Promise.all([
      db.collection("loans").where("status", "==", "emprestado").get(),
      db.collection("bookLoans").where("status", "==", "emprestado").get(),
      db.collection("moderationSettings").doc("overduePolicy").get(),
    ]);
    const policy = normalizeOverduePolicy(policySnapshot.data());
    const today = dateInSaoPaulo(0);
    const overdueByUser = new Map<string, {
      productLoanIds: string[];
      bookLoanIds: string[];
      eligibleLoanIds: string[];
    }>();
    const failures: string[] = [];

    for (const [kind, snapshots] of [
      ["produto", productLoans.docs],
      ["livro", bookLoans.docs],
    ] as const) {
      for (const snapshot of snapshots) {
        const loan = snapshot.data();
        if (typeof loan.userId !== "string" || !isCalendarDate(loan.devolucao)) continue;
        const daysLate = calendarDayDifference(loan.devolucao, today);
        if (daysLate < policy.warnAfterDays) continue;

        try {
          await createOverdueWarningOnce(
            db,
            loan.userId,
            kind,
            snapshot.id,
            daysLate,
            loan.devolucao,
          );
        } catch (error) {
          failures.push(`${kind}:${snapshot.id}:warning`);
          logger.error("Falha ao criar advertência automática de atraso", {
            loanId: snapshot.id,
            errorCode: getErrorCode(error),
          });
        }

        if (daysLate < policy.blockAfterDays) continue;
        const current = overdueByUser.get(loan.userId) || {
          productLoanIds: [],
          bookLoanIds: [],
          eligibleLoanIds: [],
        };
        const prefixedId = `${kind}:${snapshot.id}`;
        current.eligibleLoanIds.push(prefixedId);
        if (kind === "produto") current.productLoanIds.push(snapshot.id);
        else current.bookLoanIds.push(snapshot.id);
        overdueByUser.set(loan.userId, current);
      }
    }

    for (const [userId, overdue] of overdueByUser) {
      try {
        await applyAutomaticBorrowingPenalty(db, userId, overdue, policy);
      } catch (error) {
        failures.push(`${userId}:penalty`);
        logger.error("Falha ao aplicar suspensão automática por atraso", {
          userId,
          errorCode: getErrorCode(error),
        });
      }
    }

    if (failures.length) {
      throw new Error(
        `Falha ao processar ${failures.length} advertência(s) ou suspensão(ões) automáticas.`,
      );
    }
  },
);

export function isUserProfileComplete(
  profile: FirebaseFirestore.DocumentData | undefined,
): boolean {
  const name = typeof profile?.name === "string" ? profile.name.trim() : "";
  const phone = typeof profile?.phone === "string" ?
    profile.phone.replace(/\D/g, "") :
    "";
  return name.split(/\s+/).filter(Boolean).length >= 2 &&
    phone.length >= 10 &&
    phone.length <= 15;
}

async function createPlatformUpdateNotification(
  db: FirebaseFirestore.Firestore,
  userId: string,
): Promise<boolean> {
  const markerRef = db.collection("platformUpdateNotificationDeliveries").doc(userId);
  const notificationRef = db.collection("userNotifications")
    .doc(`${userId}_platform-update-2026-12`);
  return db.runTransaction(async (transaction) => {
    const marker = await transaction.get(markerRef);
    if (marker.exists) return false;
    transaction.create(notificationRef, {
      userId,
      type: "announcement",
      title: "Novidades no ESTEAMULAB",
      message: [
        "Atualizamos o perfil, o login com Google e o agendamento de oficinas.",
        "Agora é possível adicionar foto ao perfil; o login Google usa sua foto automaticamente.",
        "Oficinas têm duração mínima de 2 horas, a apresentação do espaço dura de 1 a 2 horas e cada pedido aceita até 40 pessoas.",
        "As frases da tela de acesso agora podem ser navegadas pelas setas.",
      ].join(" "),
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });
    transaction.create(markerRef, {
      notificationId: notificationRef.id,
      createdAt: FieldValue.serverTimestamp(),
    });
    return true;
  });
}

async function createUserNotification(
  db: FirebaseFirestore.Firestore,
  userId: string,
  eventId: string,
  details: {type: string; title: string; message: string},
): Promise<boolean> {
  const notificationId = `${details.type}_${encodeURIComponent(eventId)}`;
  const notificationRef = db.collection("userNotifications").doc(notificationId);
  return db.runTransaction(async (transaction) => {
    const existing = await transaction.get(notificationRef);
    if (existing.exists) return false;
    transaction.create(notificationRef, {
      userId,
      ...details,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });
    return true;
  });
}

async function sendProfileCompletionEmailOnce(
  db: FirebaseFirestore.Firestore,
  userId: string,
  profile: FirebaseFirestore.DocumentData,
): Promise<boolean> {
  const displayName = typeof profile.name === "string" && profile.name.trim() ?
    profile.name.trim() :
    "tudo bem";
  const siteUrl = "https://emprestimo-2026.web.app/";
  return sendOneTimeUserEmail(
    db,
    userId,
    profile,
    "profileCompletionEmailDeliveries",
    "Complete seu cadastro no ESTEAMULAB",
    [
      `Olá, ${displayName}!`,
      "",
      "Para manter seu cadastro atualizado, informe seu nome completo e número de celular.",
      "Acesse o ESTEAMULAB e escolha “Meu perfil” no menu para completar esses dados.",
      "",
      `Acessar o ESTEAMULAB: ${siteUrl}`,
      "",
      "Atenciosamente,",
      "Equipe ESTEAMULAB",
    ].join("\n"),
    "aviso de perfil",
  );
}

async function sendPlatformUpdateEmailOnce(
  db: FirebaseFirestore.Firestore,
  userId: string,
  profile: FirebaseFirestore.DocumentData,
): Promise<boolean> {
  const displayName = typeof profile.name === "string" && profile.name.trim() ?
    profile.name.trim() :
    "tudo bem";
  const siteUrl = "https://emprestimo-2026.web.app/";
  return sendOneTimeUserEmail(
    db,
    userId,
    profile,
    "platformUpdateEmailDeliveries",
    "Novidades no ESTEAMULAB",
    [
      `Olá, ${displayName}!`,
      "",
      "O ESTEAMULAB recebeu novidades para facilitar seu acesso e o uso dos serviços:",
      "",
      "• Meu perfil: atualize nome e celular e adicione uma foto.",
      "• Login Google: agora solicita nome completo e número de celular; a foto Google aparece automaticamente.",
      "• Agendamento: oficinas têm duração mínima de 2 horas; a apresentação do espaço pode durar de 1 a 2 horas.",
      "• Oficinas: cada solicitação aceita até 40 participantes.",
      "• Tela de acesso: navegue pelas frases com as setas; elas também continuam passando automaticamente.",
      "",
      `Acesse o ESTEAMULAB: ${siteUrl}`,
      "Entre na sua conta para conferir as novidades.",
      "",
      "Atenciosamente,",
      "Equipe ESTEAMULAB",
    ].join("\n"),
    "comunicado de atualização",
  );
}

async function sendOneTimeUserEmail(
  db: FirebaseFirestore.Firestore,
  userId: string,
  profile: FirebaseFirestore.DocumentData,
  deliveryCollection: string,
  subject: string,
  text: string,
  notificationLabel: string,
): Promise<boolean> {
  const recipient = typeof profile.email === "string" ? profile.email.trim() : "";
  if (!emailPattern.test(recipient)) {
    logger.warn("E-mail de usuário inválido; notificação ignorada", {userId});
    return false;
  }

  const deliveryRef = db.collection(deliveryCollection).doc(userId);
  const claimToken = randomUUID();
  const claimed = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(deliveryRef);
    const delivery = snapshot.data();
    if (delivery?.status === "sent") return false;
    const claimTime = (delivery?.claimedAt as Timestamp | undefined)?.toMillis() || 0;
    if (
      delivery?.status === "sending" &&
      Date.now() - claimTime < staleClaimMilliseconds
    ) {
      return false;
    }

    transaction.set(deliveryRef, {
      status: "sending",
      claimToken,
      claimedAt: FieldValue.serverTimestamp(),
    });
    return true;
  });
  if (!claimed) return false;

  try {
    const sender = smtpUser.value().trim();
    const appPassword = smtpAppPassword.value().replace(/\s/g, "");
    if (!emailPattern.test(sender) || !appPassword) {
      throw new HttpsError(
        "failed-precondition",
        "Configure SMTP_USER e SMTP_APP_PASSWORD nos segredos do Firebase.",
      );
    }

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {user: sender, pass: appPassword},
    });
    await transporter.sendMail({
      from: `"ESTEAMULAB" <${sender}>`,
      to: recipient,
      subject,
      text,
    });

    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(deliveryRef);
      if (snapshot.data()?.claimToken !== claimToken) return;
      transaction.update(deliveryRef, {
        status: "sent",
        sentAt: FieldValue.serverTimestamp(),
        claimedAt: FieldValue.delete(),
        claimToken: FieldValue.delete(),
      });
    });
    return true;
  } catch (error) {
    try {
      await db.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(deliveryRef);
        if (snapshot.data()?.claimToken !== claimToken) return;
        transaction.update(deliveryRef, {
          status: "failed",
          failedAt: FieldValue.serverTimestamp(),
          claimedAt: FieldValue.delete(),
          claimToken: FieldValue.delete(),
          errorCode: getErrorCode(error) || "user-email-error",
        });
      });
    } catch (stateError) {
      logger.error("Não foi possível registrar falha em e-mail de usuário", {
        userId,
        errorCode: getErrorCode(stateError),
      });
    }
    logger.error(`Falha ao enviar ${notificationLabel}`, {
      userId,
      errorCode: getErrorCode(error),
      responseCode: getResponseCode(error),
    });
    if (error instanceof HttpsError) throw error;
    throw new HttpsError(
      "unavailable",
      "O e-mail não pôde ser enviado. Tente novamente mais tarde.",
    );
  }
}

/**
 * Reserva e envia um lembrete de empréstimo no máximo uma vez
 * @param {FirebaseFirestore.Firestore} db Instância do Firestore
 * @param {string} loanId ID do documento do empréstimo
 * @return {Promise<boolean>} Se esta chamada enviou o e-mail
 */
async function sendReminderOnce(
  db: FirebaseFirestore.Firestore,
  loanId: string,
): Promise<boolean> {
  const loanRef = db.collection("loans").doc(loanId);
  const claimToken = randomUUID();
  const claimed = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(loanRef);
    if (!snapshot.exists) {
      throw new HttpsError("not-found", "Empréstimo não encontrado.");
    }

    const loan = snapshot.data() as Loan;
    if (loan.status !== "emprestado") {
      throw new HttpsError(
        "failed-precondition",
        "O lembrete só pode ser enviado para empréstimos em andamento.",
      );
    }
    if (loan.emailReminderStatus === "sent") return null;

    const claimTime = loan.emailReminderClaimedAt?.toMillis() || 0;
    if (
      loan.emailReminderStatus === "sending" &&
      Date.now() - claimTime < staleClaimMilliseconds
    ) {
      return null;
    }

    transaction.update(loanRef, {
      emailReminderStatus: "sending",
      emailReminderClaimedAt: FieldValue.serverTimestamp(),
      emailReminderClaimToken: claimToken,
    });
    return loan;
  });
  if (!claimed) return false;

  try {
    await deliverReminder(db, claimed);
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(loanRef);
      const current = snapshot.data() as Loan | undefined;
      if (current?.emailReminderClaimToken !== claimToken) return;
      transaction.update(loanRef, {
        emailReminderStatus: "sent",
        emailReminderSentAt: FieldValue.serverTimestamp(),
        emailReminderClaimedAt: FieldValue.delete(),
        emailReminderClaimToken: FieldValue.delete(),
      });
    });
    return true;
  } catch (error) {
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(loanRef);
      const current = snapshot.data() as Loan | undefined;
      if (current?.emailReminderClaimToken !== claimToken) return;
      transaction.update(loanRef, {
        emailReminderStatus: FieldValue.delete(),
        emailReminderClaimedAt: FieldValue.delete(),
        emailReminderClaimToken: FieldValue.delete(),
      });
    });
    throw error;
  }
}

/**
 * Compõe e envia um lembrete de empréstimo via SMTP do Gmail
 * @param {FirebaseFirestore.Firestore} db Instância do Firestore
 * @param {Loan} loan Dados do empréstimo para compor a mensagem
 * @return {Promise<void>} Resolve após o SMTP aceitar a mensagem
 */
async function deliverReminder(
  db: FirebaseFirestore.Firestore,
  loan: Loan,
): Promise<void> {
  const recipient = typeof loan.contato === "string" ?
    loan.contato.trim() :
    "";
  if (!emailPattern.test(recipient)) {
    throw new HttpsError(
      "failed-precondition",
      "Este empréstimo não possui um endereço de e-mail válido.",
    );
  }

  const itemSnapshot = loan.itemId ?
    await db.collection("items").doc(loan.itemId).get() :
    null;
  const itemName = itemSnapshot?.data()?.nome || "produto";
  const dueDate = typeof loan.devolucao === "string" ?
    loan.devolucao.split("-").reverse().join("/") :
    "consulte seu empréstimo";
  const returnCode = loan.codigoEntrega || loan.codigo || "não informado";
  const message = [
    `Olá, ${loan.nome || "usuário"}!`,
    "",
    `Este é um lembrete do ESTEAMULAB: a devolução de "${itemName}"`,
    `está prevista para ${dueDate}.`,
    `Código de devolução: ${returnCode}.`,
    "",
    "Atenciosamente,",
    "Equipe ESTEAMULAB",
  ].join("\n");

  let sender: string;
  let appPassword: string;
  try {
    sender = smtpUser.value().trim();
    appPassword = smtpAppPassword.value().replace(/\s/g, "");
  } catch (error) {
    logger.error("Segredos SMTP indisponíveis", {
      errorCode: getErrorCode(error),
    });
    throw new HttpsError(
      "failed-precondition",
      "O envio de e-mail não está configurado. Cadastre SMTP_USER e " +
        "SMTP_APP_PASSWORD nos segredos do Firebase e publique a função.",
    );
  }

  if (!emailPattern.test(sender) || !appPassword) {
    throw new HttpsError(
      "failed-precondition",
      "A conta remetente ou a senha de app do Gmail está ausente ou inválida.",
    );
  }

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {user: sender, pass: appPassword},
  });
  await transporter.sendMail({
    from: `"ESTEAMULAB" <${sender}>`,
    to: recipient,
    subject: "Lembrete de devolução - ESTEAMULAB",
    text: message,
  });
}

/**
 * Retorna uma data ISO no fuso de São Paulo após o deslocamento em dias
 * @param {number} daysFromToday Número de dias a somar
 * @return {string} Data no format AAAA-MM-DD
 */
export function dateInSaoPaulo(daysFromToday: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((entry) => entry.type === type)?.value || "";
  const date = new Date(Date.UTC(
    Number(part("year")),
    Number(part("month")) - 1,
    Number(part("day")) + daysFromToday,
  ));
  return date.toISOString().slice(0, 10);
}

/**
 * Converte erros SMTP em erros callable seguros e acionáveis
 * @param {unknown} error Erro retornado pelo Nodemailer
 * @return {HttpsError} Erro adequado para o cliente callable
 */
function mapEmailError(error: unknown): HttpsError {
  const errorCode = getErrorCode(error);
  const responseCode = getResponseCode(error);
  logger.error("Falha ao enviar e-mail de lembrete", {errorCode, responseCode});

  if (errorCode === "EAUTH" || responseCode === 534 || responseCode === 535) {
    return new HttpsError(
      "failed-precondition",
      "O Gmail recusou a autenticação. Confira se SMTP_USER é a conta " +
        "remetente e se SMTP_APP_PASSWORD é uma senha de app válida dessa " +
        "mesma conta.",
    );
  }
  if (errorCode === "EENVELOPE" || responseCode === 550) {
    return new HttpsError(
      "failed-precondition",
      "O Gmail recusou o endereço de e-mail do destinatário.",
    );
  }
  return new HttpsError(
    "unavailable",
    `O Gmail não conseguiu enviar o e-mail (${errorCode || "SMTP"}). ` +
      "Verifique a conexão e tente novamente.",
  );
}

/**
 * Extrai o código de erro do Nodemailer sem expor credenciais
 * @param {unknown} error Erro SMTP a inspecionar
 * @return {string | undefined} Código do erro quando disponível
 */
function getErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return undefined;
  }
  return typeof error.code === "string" ?
    error.code :
    undefined;
}

/**
 * Extrai o código de resposta SMTP para tratamento de erro
 * @param {unknown} error Erro SMTP a inspecionar
 * @return {number | undefined} Código de resposta quando disponível
 */
function getResponseCode(error: unknown): number | undefined {
  if (
    typeof error !== "object" ||
    error === null ||
    !("responseCode" in error)
  ) {
    return undefined;
  }
  return typeof error.responseCode === "number" ?
    error.responseCode :
    undefined;
}
