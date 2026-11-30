import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const $ = (selector) => document.querySelector(selector);

const elements = {
  globalMessage: $("#globalMessage"),
  authPanel: $("#authPanel"),
  dashboard: $("#dashboard"),
  userBar: $("#userBar"),
  userLabel: $("#userLabel"),
  logoutButton: $("#logoutButton"),
  loginTab: $("#loginTab"),
  signupTab: $("#signupTab"),
  loginForm: $("#loginForm"),
  signupForm: $("#signupForm"),
  authMessage: $("#authMessage"),
  roleBadge: $("#roleBadge"),
  appointmentsHeading: $("#appointmentsHeading"),
  appointmentsDescription: $("#appointmentsDescription"),
  ownerHead: $("#ownerHead"),
  viewDate: $("#viewDate"),
  dayButton: $("#dayButton"),
  weekButton: $("#weekButton"),
  refreshButton: $("#refreshButton"),
  scheduleMessage: $("#scheduleMessage"),
  schedule: $("#schedule"),
  bookingForm: $("#bookingForm"),
  bookingHeading: $("#bookingHeading"),
  resourceSelect: $("#resourceSelect"),
  bookingTitle: $("#bookingTitle"),
  startAt: $("#startAt"),
  endAt: $("#endAt"),
  bookingMessage: $("#bookingMessage"),
  saveBookingButton: $("#saveBookingButton"),
  cancelEditButton: $("#cancelEditButton"),
  appointmentsMessage: $("#appointmentsMessage"),
  appointmentsBody: $("#appointmentsBody")
};

let supabase;
let currentUser = null;
let resources = [];
let appointments = [];
let profilesById = new Map();
let busyIntervals = [];
let isAdmin = false;
let viewMode = "day";
let editingBookingId = null;
let renderVersion = 0;

function setMessage(target, message = "", type = "") {
  target.textContent = message;
  target.className = target === elements.globalMessage
    ? `message${type ? ` ${type}` : ""}`
    : `inline-message${type ? ` ${type}` : ""}`;
  if (target === elements.globalMessage) target.hidden = !message;
}

function showGlobalError(message) {
  setMessage(elements.globalMessage, message, "error");
}

function createElement(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function localDateString(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseLocalDate(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);
  return new Date(year, month - 1, day, 0, 0, 0, 0);
}

function toDateTimeLocal(isoString) {
  const date = new Date(isoString);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatTime(isoString) {
  return new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(isoString));
}

function formatDate(date) {
  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric"
  }).format(date);
}

function formatAppointmentDate(isoString) {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  }).format(new Date(isoString));
}

function getResourceName(resourceId) {
  return resources.find((resource) => resource.id === resourceId)?.name || "Recurso indisponível";
}

function getResourceKindLabel(kind) {
  return kind === "room" ? "Sala" : "Horário";
}

function translateError(error, context = "") {
  const code = String(error?.code || "");
  const raw = String(error?.message || "").trim();
  const lower = raw.toLowerCase();

  if (code === "23P01" || /bookings_no_overlap|exclusion constraint/i.test(raw)) {
    return "Este recurso já possui um agendamento que se sobrepõe a esse período. Atualize a disponibilidade e escolha outro horário.";
  }
  if (code === "23514" || /bookings_valid_interval/i.test(raw)) {
    return "O horário de término precisa ser posterior ao horário de início.";
  }
  if (code === "42501") return "Você não tem permissão para realizar esta operação.";
  if (code === "PGRST202" || code === "42883") {
    return "A função de disponibilidade não foi encontrada. Execute o arquivo schema.sql no Supabase e tente novamente.";
  }
  if (error?.name === "TypeError" || /fetch|network|failed to fetch/i.test(raw)) {
    return "Não foi possível conectar ao servidor. Verifique sua internet e tente novamente.";
  }

  // Erros comuns de autenticação do Supabase Auth.
  if (/invalid login credentials|invalid_credentials/i.test(raw) || code === "invalid_credentials") {
    return "E-mail ou senha incorretos.";
  }
  if (/email not confirmed|email_not_confirmed/i.test(raw) || code === "email_not_confirmed") {
    return "Confirme seu e-mail pelo link enviado antes de entrar.";
  }
  if (/user already registered|user_already_exists|email_exists/i.test(raw) || code === "user_already_exists") {
    return "Este e-mail já possui uma conta. Se você já se cadastrou, selecione a aba Entrar.";
  }
  if (/password should be at least|weak_password/i.test(raw) || code === "weak_password") {
    return "A senha não atende ao mínimo exigido pelo Supabase. Use uma senha mais longa.";
  }
  if (/over_email_send_rate_limit|email rate limit exceeded|too many requests/i.test(raw) || code === "over_email_send_rate_limit") {
    return "O Supabase limitou temporariamente o envio de e-mails. Aguarde alguns minutos e tente novamente.";
  }
  if (/signup is disabled|signups not allowed|email_provider_disabled/i.test(raw) || code === "signup_disabled" || code === "email_provider_disabled") {
    return "O cadastro por e-mail está desativado nas configurações de Authentication do Supabase.";
  }
  if (/invalid api key|invalid_api_key/i.test(raw) || code === "invalid_api_key") {
    return "A chave pública do Supabase está incorreta. Confira SUPABASE_PUBLISHABLE_KEY nas variáveis da Vercel.";
  }
  if (/database error saving new user/i.test(raw)) {
    return "O Supabase não conseguiu gravar o novo usuário. Verifique se o SQL schema.sql foi executado por completo e se o trigger on_auth_user_created foi criado corretamente.";
  }
  if (/email_address_invalid|invalid email/i.test(raw) || code === "email_address_invalid") {
    return "O Supabase considerou esse endereço de e-mail inválido. Confira a digitação.";
  }

  console.error(context || "Erro", error);
  // Mostra o retorno técnico do Supabase em vez de esconder a causa atrás de
  // uma mensagem genérica. O texto é limitado para não ocupar a tela toda.
  if (raw) {
    const detail = raw.length > 180 ? `${raw.slice(0, 177)}...` : raw;
    return context
      ? `Não foi possível ${context}. Detalhe informado pelo Supabase: ${detail}${code ? ` (código: ${code})` : ""}`
      : `Erro informado pelo servidor: ${detail}${code ? ` (código: ${code})` : ""}`;
  }
  return context
    ? `Não foi possível ${context}. Abra o Console do navegador (F12) para ver o detalhe do erro.`
    : "Ocorreu um erro inesperado. Abra o Console do navegador (F12) para ver o detalhe.";
}

async function loadSupabaseConfig() {
  // Na Vercel, a função /api/config lê as variáveis de ambiente no servidor.
  try {
    const response = await fetch("/api/config", { cache: "no-store" });
    if (response.ok) {
      const config = await response.json();
      if (config.url && config.publicKey) return config;
      if (config.error) throw new Error(config.error);
    }
  } catch (error) {
    // O fallback é usado apenas no desenvolvimento local com config.local.js.
    if (location.hostname !== "localhost" && location.hostname !== "127.0.0.1") {
      throw error;
    }
  }

  try {
    const localConfig = await import("./config.local.js");
    const publicKey = localConfig.SUPABASE_PUBLISHABLE_KEY || localConfig.SUPABASE_ANON_KEY;
    if (localConfig.SUPABASE_URL && publicKey) {
      return {
        url: localConfig.SUPABASE_URL,
        publicKey
      };
    }
  } catch {
    // Mensagem específica apresentada abaixo quando nenhum arquivo de config existe.
  }

  throw new Error("Configuração do Supabase ausente. Na Vercel, cadastre SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY. Localmente, copie config.local.js.example para config.local.js e preencha os valores.");
}

function setAuthTab(tab) {
  const loginSelected = tab === "login";
  elements.loginTab.classList.toggle("active", loginSelected);
  elements.signupTab.classList.toggle("active", !loginSelected);
  elements.loginTab.setAttribute("aria-selected", String(loginSelected));
  elements.signupTab.setAttribute("aria-selected", String(!loginSelected));
  elements.loginForm.hidden = !loginSelected;
  elements.signupForm.hidden = loginSelected;
  setMessage(elements.authMessage);
  (loginSelected ? elements.loginEmail : elements.signupName).focus();
}

function setFormBusy(form, isBusy, buttonText) {
  const button = form.querySelector('button[type="submit"]');
  if (!button) return;
  if (isBusy) {
    button.dataset.originalText = button.textContent;
    button.textContent = buttonText;
    button.disabled = true;
  } else {
    button.textContent = button.dataset.originalText || button.textContent;
    button.disabled = false;
  }
}

async function handleLogin(event) {
  event.preventDefault();
  setMessage(elements.authMessage);
  if (!elements.loginForm.reportValidity()) return;

  const formData = new FormData(elements.loginForm);
  setFormBusy(elements.loginForm, true, "Entrando...");
  try {
    const { error } = await supabase.auth.signInWithPassword({
      email: String(formData.get("email")).trim(),
      password: String(formData.get("password"))
    });
    if (error) throw error;
    elements.loginForm.reset();
    setMessage(elements.authMessage, "Login realizado.", "success");
  } catch (error) {
    setMessage(elements.authMessage, translateError(error, "entrar na conta"), "error");
  } finally {
    setFormBusy(elements.loginForm, false);
  }
}

async function handleSignup(event) {
  event.preventDefault();
  setMessage(elements.authMessage);
  if (!elements.signupForm.reportValidity()) return;

  const name = elements.signupForm.elements.name.value.trim();
  const email = elements.signupForm.elements.email.value.trim();
  const password = elements.signupForm.elements.password.value;
  if (!name) {
    setMessage(elements.authMessage, "Informe seu nome.", "error");
    return;
  }

  setFormBusy(elements.signupForm, true, "Criando conta...");
  try {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { display_name: name } }
    });
    if (error) throw error;
    elements.signupForm.reset();

    if (data.session) {
      setMessage(elements.authMessage, "Conta criada com sucesso.", "success");
    } else {
      setMessage(elements.authMessage, "Conta criada. Verifique seu e-mail para confirmar o cadastro antes de entrar.", "success");
    }
  } catch (error) {
    setMessage(elements.authMessage, translateError(error, "criar a conta"), "error");
  } finally {
    setFormBusy(elements.signupForm, false);
  }
}

async function handleLogout() {
  elements.logoutButton.disabled = true;
  try {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  } catch (error) {
    showGlobalError(translateError(error, "encerrar a sessão"));
  } finally {
    elements.logoutButton.disabled = false;
  }
}

async function renderForSession() {
  const currentVersion = ++renderVersion;
  setMessage(elements.globalMessage);
  const signedIn = Boolean(currentUser);
  elements.authPanel.hidden = signedIn;
  elements.dashboard.hidden = !signedIn;
  elements.userBar.hidden = !signedIn;

  if (!signedIn) {
    elements.roleBadge.hidden = true;
    return;
  }

  elements.userLabel.textContent = currentUser.email || "Usuário conectado";
  await loadDashboard();
  if (currentVersion !== renderVersion) return;
}

async function loadDashboard() {
  setMessage(elements.scheduleMessage);
  setMessage(elements.appointmentsMessage);

  try {
    const [resourceResult, roleResult] = await Promise.all([
      supabase.from("resources").select("id, name, kind").eq("is_active", true).order("name"),
      supabase.from("user_roles").select("role").eq("user_id", currentUser.id).maybeSingle()
    ]);
    if (resourceResult.error) throw resourceResult.error;
    if (roleResult.error) throw roleResult.error;

    resources = resourceResult.data || [];
    isAdmin = roleResult.data?.role === "admin";
    elements.roleBadge.hidden = !isAdmin;
    elements.appointmentsHeading.textContent = isAdmin ? "Todos os agendamentos" : "Meus agendamentos";
    elements.appointmentsDescription.textContent = isAdmin
      ? "Visão administrativa: consulte e gerencie as reservas de todos os usuários."
      : "Consulte, edite ou cancele suas reservas.";

    populateResourceSelect();
    await loadAppointments();
    await loadSchedule();
  } catch (error) {
    showGlobalError(translateError(error, "carregar os dados do sistema"));
  }
}

function populateResourceSelect() {
  const previousValue = elements.resourceSelect.value;
  elements.resourceSelect.replaceChildren();

  const placeholder = createElement("option", "", resources.length ? "Selecione um recurso" : "Nenhum recurso cadastrado");
  placeholder.value = "";
  elements.resourceSelect.append(placeholder);

  for (const resource of resources) {
    const option = createElement("option", "", `${resource.name} · ${getResourceKindLabel(resource.kind)}`);
    option.value = resource.id;
    elements.resourceSelect.append(option);
  }

  if (resources.some((resource) => resource.id === previousValue)) {
    elements.resourceSelect.value = previousValue;
  }
  elements.resourceSelect.disabled = resources.length === 0;
}

async function loadAppointments() {
  let query = supabase
    .from("bookings")
    .select("id, resource_id, user_id, title, start_at, end_at, status, created_at")
    .order("start_at", { ascending: false });

  if (!isAdmin) query = query.eq("user_id", currentUser.id);
  const { data, error } = await query;
  if (error) throw error;
  appointments = data || [];

  profilesById = new Map();
  if (isAdmin) {
    const { data: profileRows, error: profileError } = await supabase
      .from("profiles")
      .select("id, display_name");
    if (profileError) throw profileError;
    for (const profile of profileRows || []) profilesById.set(profile.id, profile.display_name);
  }
  renderAppointments();
}

function renderAppointments() {
  elements.appointmentsBody.replaceChildren();
  elements.ownerHead.hidden = !isAdmin;

  if (appointments.length === 0) {
    const row = document.createElement("tr");
    const cell = createElement("td", "empty-cell", "Nenhum agendamento encontrado.");
    cell.colSpan = isAdmin ? 6 : 5;
    row.append(cell);
    elements.appointmentsBody.append(row);
    return;
  }

  for (const booking of appointments) {
    const row = document.createElement("tr");
    row.append(createElement("td", "", getResourceName(booking.resource_id)));
    row.append(createElement("td", "", booking.title));

    if (isAdmin) {
      row.append(createElement("td", "", profilesById.get(booking.user_id) || "Usuário"));
    }

    row.append(createElement("td", "", `${formatAppointmentDate(booking.start_at)} · ${formatTime(booking.start_at)}–${formatTime(booking.end_at)}`));

    const statusCell = document.createElement("td");
    const status = createElement(
      "span",
      `status-pill ${booking.status === "confirmed" ? "status-confirmed" : "status-cancelled"}`,
      booking.status === "confirmed" ? "Confirmado" : "Cancelado"
    );
    statusCell.append(status);
    row.append(statusCell);

    const actionsCell = document.createElement("td");
    if (booking.status === "confirmed") {
      const actions = createElement("div", "action-group");
      const editButton = createElement("button", "action-button", "Editar");
      editButton.type = "button";
      editButton.addEventListener("click", () => beginEdit(booking));
      const cancelButton = createElement("button", "action-button danger", "Cancelar");
      cancelButton.type = "button";
      cancelButton.addEventListener("click", () => cancelBooking(booking));
      actions.append(editButton, cancelButton);
      actionsCell.append(actions);
    } else {
      actionsCell.textContent = "—";
    }
    row.append(actionsCell);
    elements.appointmentsBody.append(row);
  }
}

function getPeriod(dateString, mode) {
  const firstDay = parseLocalDate(dateString);
  if (mode === "week") {
    const mondayOffset = (firstDay.getDay() + 6) % 7;
    firstDay.setDate(firstDay.getDate() - mondayOffset);
  }

  const dayCount = mode === "week" ? 7 : 1;
  const days = [];
  for (let index = 0; index < dayCount; index += 1) {
    const day = new Date(firstDay);
    day.setDate(firstDay.getDate() + index);
    days.push(day);
  }

  const endExclusive = new Date(firstDay);
  endExclusive.setDate(firstDay.getDate() + dayCount);
  return {
    start: firstDay.toISOString(),
    end: endExclusive.toISOString(),
    days
  };
}

async function loadSchedule() {
  if (!resources.length) {
    elements.schedule.replaceChildren(createElement("p", "empty-note", "Cadastre recursos na tabela resources do Supabase para começar."));
    return;
  }

  const referenceDate = elements.viewDate.value || localDateString();
  const period = getPeriod(referenceDate, viewMode);
  elements.schedule.replaceChildren();
  setMessage(elements.scheduleMessage, "Consultando disponibilidade...");

  try {
    const { data, error } = await supabase.rpc("get_availability", {
      p_start: period.start,
      p_end: period.end,
      p_ignore_booking_id: null
    });
    if (error) throw error;
    busyIntervals = data || [];
    renderSchedule(period.days);
    setMessage(elements.scheduleMessage);
  } catch (error) {
    setMessage(elements.scheduleMessage, translateError(error, "consultar a disponibilidade"), "error");
    elements.schedule.replaceChildren(createElement("p", "empty-note", "Não foi possível carregar a disponibilidade."));
  }
}

function findVisibleAppointment(interval) {
  const intervalStart = new Date(interval.start_at).getTime();
  const intervalEnd = new Date(interval.end_at).getTime();
  return appointments.find((booking) =>
    booking.resource_id === interval.resource_id &&
    new Date(booking.start_at).getTime() === intervalStart &&
    new Date(booking.end_at).getTime() === intervalEnd
  );
}

function renderSchedule(days) {
  elements.schedule.replaceChildren();

  for (const day of days) {
    const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
    const dayEnd = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
    const dayCard = createElement("article", "day-card");
    dayCard.append(createElement("h3", "", formatDate(day)));

    for (const resource of resources) {
      const row = createElement("div", "resource-row");
      const name = createElement("div", "resource-name");
      name.append(
        createElement("span", "", resource.name),
        createElement("span", "resource-kind", getResourceKindLabel(resource.kind))
      );
      row.append(name);

      const entries = busyIntervals.filter((interval) => {
        if (interval.resource_id !== resource.id) return false;
        const startsAt = new Date(interval.start_at).getTime();
        const endsAt = new Date(interval.end_at).getTime();
        return startsAt < dayEnd && endsAt > dayStart;
      });

      if (!entries.length) {
        row.append(createElement("span", "free-note", "Sem reservas registradas neste período."));
      } else {
        const list = createElement("div", "occupancy-list");
        for (const interval of entries) {
          const startMs = Math.max(new Date(interval.start_at).getTime(), dayStart);
          const endMs = Math.min(new Date(interval.end_at).getTime(), dayEnd);
          const visibleBooking = findVisibleAppointment(interval);
          const occupancy = createElement(
            "span",
            `occupancy${visibleBooking ? " mine" : ""}`,
            `${formatTime(new Date(startMs).toISOString())}–${formatTime(new Date(endMs).toISOString())} · ${visibleBooking ? visibleBooking.title : "Ocupado"}`
          );
          list.append(occupancy);
        }
        row.append(list);
      }
      dayCard.append(row);
    }
    elements.schedule.append(dayCard);
  }
}

function validateBookingForm() {
  const resourceId = elements.resourceSelect.value;
  const title = elements.bookingTitle.value.trim();
  const startValue = elements.startAt.value;
  const endValue = elements.endAt.value;

  if (!resourceId) return { error: "Selecione um recurso." };
  if (!title) return { error: "Informe o título ou a finalidade do agendamento." };
  if (title.length > 120) return { error: "O título deve ter no máximo 120 caracteres." };
  if (!startValue || !endValue) return { error: "Informe o início e o término." };

  const startDate = new Date(startValue);
  const endDate = new Date(endValue);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    return { error: "Informe datas e horários válidos." };
  }
  if (endDate.getTime() <= startDate.getTime()) {
    return { error: "O término deve ser posterior ao início." };
  }

  return {
    value: {
      resourceId,
      title,
      startDate,
      endDate,
      startISO: startDate.toISOString(),
      endISO: endDate.toISOString()
    }
  };
}

async function handleBookingSubmit(event) {
  event.preventDefault();
  setMessage(elements.bookingMessage);
  if (!elements.bookingForm.reportValidity()) return;

  const validation = validateBookingForm();
  if (validation.error) {
    setMessage(elements.bookingMessage, validation.error, "error");
    return;
  }

  const booking = validation.value;
  elements.saveBookingButton.disabled = true;
  elements.saveBookingButton.textContent = "Verificando...";

  try {
    // Checagem amigável no cliente. A exclusion constraint do PostgreSQL
    // continua sendo a garantia final contra duas requisições simultâneas.
    const { data: occupied, error: availabilityError } = await supabase.rpc("get_availability", {
      p_start: booking.startISO,
      p_end: booking.endISO,
      p_ignore_booking_id: editingBookingId
    });
    if (availabilityError) throw availabilityError;

    const hasConflict = (occupied || []).some((interval) =>
      interval.resource_id === booking.resourceId &&
      booking.startDate.getTime() < new Date(interval.end_at).getTime() &&
      booking.endDate.getTime() > new Date(interval.start_at).getTime()
    );

    if (hasConflict) {
      setMessage(elements.bookingMessage, "Este recurso já está ocupado em parte do período escolhido. Selecione outro horário.", "error");
      return;
    }

    const payload = {
      resource_id: booking.resourceId,
      title: booking.title,
      start_at: booking.startISO,
      end_at: booking.endISO,
      status: "confirmed"
    };

    const wasEditing = Boolean(editingBookingId);
    let result;
    if (editingBookingId) {
      result = await supabase
        .from("bookings")
        .update(payload)
        .eq("id", editingBookingId)
        .select("id")
        .single();
    } else {
      result = await supabase
        .from("bookings")
        .insert({ ...payload, user_id: currentUser.id })
        .select("id")
        .single();
    }
    if (result.error) throw result.error;

    resetBookingForm();
    setMessage(elements.bookingMessage, wasEditing ? "Agendamento atualizado." : "Agendamento criado com sucesso.", "success");
    await loadAppointments();
    await loadSchedule();
  } catch (error) {
    setMessage(elements.bookingMessage, translateError(error, editingBookingId ? "atualizar o agendamento" : "criar o agendamento"), "error");
  } finally {
    elements.saveBookingButton.disabled = false;
    elements.saveBookingButton.textContent = editingBookingId ? "Salvar alterações" : "Salvar agendamento";
  }
}

function beginEdit(booking) {
  editingBookingId = booking.id;
  elements.bookingHeading.textContent = "Editar agendamento";
  elements.resourceSelect.value = booking.resource_id;
  elements.bookingTitle.value = booking.title;
  elements.startAt.value = toDateTimeLocal(booking.start_at);
  elements.endAt.value = toDateTimeLocal(booking.end_at);
  elements.saveBookingButton.textContent = "Salvar alterações";
  elements.cancelEditButton.hidden = false;
  setMessage(elements.bookingMessage, "Editando reserva. A reserva atual será desconsiderada na verificação de conflito.");
  elements.bookingForm.scrollIntoView({ behavior: "smooth", block: "center" });
  elements.bookingTitle.focus();
}

function resetBookingForm() {
  editingBookingId = null;
  elements.bookingForm.reset();
  elements.bookingHeading.textContent = "Novo agendamento";
  elements.saveBookingButton.textContent = "Salvar agendamento";
  elements.cancelEditButton.hidden = true;
  setMessage(elements.bookingMessage);
}

async function cancelBooking(booking) {
  const resourceName = getResourceName(booking.resource_id);
  const accepted = window.confirm(`Cancelar "${booking.title}" em ${resourceName}?`);
  if (!accepted) return;

  setMessage(elements.appointmentsMessage, "Cancelando agendamento...");
  try {
    const { error } = await supabase
      .from("bookings")
      .update({ status: "cancelled" })
      .eq("id", booking.id);
    if (error) throw error;

    if (editingBookingId === booking.id) resetBookingForm();
    setMessage(elements.appointmentsMessage, "Agendamento cancelado. O período está novamente disponível.", "success");
    await loadAppointments();
    await loadSchedule();
  } catch (error) {
    setMessage(elements.appointmentsMessage, translateError(error, "cancelar o agendamento"), "error");
  }
}

function setViewMode(mode) {
  viewMode = mode;
  const daySelected = mode === "day";
  elements.dayButton.classList.toggle("active", daySelected);
  elements.weekButton.classList.toggle("active", !daySelected);
  elements.dayButton.setAttribute("aria-pressed", String(daySelected));
  elements.weekButton.setAttribute("aria-pressed", String(!daySelected));
  void loadSchedule();
}

function attachEvents() {
  elements.loginTab.addEventListener("click", () => setAuthTab("login"));
  elements.signupTab.addEventListener("click", () => setAuthTab("signup"));
  elements.loginForm.addEventListener("submit", handleLogin);
  elements.signupForm.addEventListener("submit", handleSignup);
  elements.logoutButton.addEventListener("click", handleLogout);
  elements.bookingForm.addEventListener("submit", handleBookingSubmit);
  elements.cancelEditButton.addEventListener("click", resetBookingForm);
  elements.dayButton.addEventListener("click", () => setViewMode("day"));
  elements.weekButton.addEventListener("click", () => setViewMode("week"));
  elements.viewDate.addEventListener("change", () => void loadSchedule());
  elements.refreshButton.addEventListener("click", () => void loadDashboard());
}

async function init() {
  attachEvents();
  elements.viewDate.value = localDateString();

  try {
    const config = await loadSupabaseConfig();
    supabase = createClient(config.url, config.publicKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    });

    supabase.auth.onAuthStateChange((_event, session) => {
      currentUser = session?.user || null;
      // Não executar chamadas Supabase diretamente dentro do callback de auth.
      queueMicrotask(() => void renderForSession());
    });

    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    currentUser = data.session?.user || null;
    await renderForSession();
  } catch (error) {
    showGlobalError(error.message || "Não foi possível iniciar a aplicação.");
    elements.authPanel.hidden = false;
  }
}

void init();
