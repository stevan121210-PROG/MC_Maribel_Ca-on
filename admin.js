"use strict";

const notice = document.querySelector("#admin-notice");
const setupView = document.querySelector("#setup-view");
const loginView = document.querySelector("#login-view");
const dashboardView = document.querySelector("#dashboard-view");
const setupForm = document.querySelector("#setup-form");
const loginForm = document.querySelector("#login-form");
const eventForm = document.querySelector("#event-form");
const userForm = document.querySelector("#user-form");
const credentialsForm = document.querySelector("#credentials-form");
const logoutButton = document.querySelector("#logout-button");
const setupHelp = document.querySelector("#setup-help");

function showNotice(message, isError) {
  notice.textContent = message;
  notice.classList.toggle("is-error", Boolean(isError));
  notice.hidden = !message;
}

function showOnly(view) {
  setupView.hidden = view !== setupView;
  loginView.hidden = view !== loginView;
  dashboardView.hidden = view !== dashboardView;
}

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function api(path, options) {
  const settings = options || {};
  const response = await fetch(path, {
    method: settings.method || "GET",
    credentials: "same-origin",
    headers: settings.body ? { "Content-Type": "application/json" } : undefined,
    body: settings.body ? JSON.stringify(settings.body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401 && !path.endsWith("/login") && !path.endsWith("/bootstrap")) {
      showLogin();
    }
    throw new ApiError(response.status, data.error || "La solicitud no pudo completarse.");
  }
  return data;
}

function showSetup(setupAvailable) {
  showOnly(setupView);
  setupForm.querySelector('input[name="setupKey"]').disabled = !setupAvailable;
  setupForm.querySelector('input[name="username"]').disabled = !setupAvailable;
  setupForm.querySelector('input[name="password"]').disabled = !setupAvailable;
  setupForm.querySelector('button[type="submit"]').disabled = !setupAvailable;
  setupHelp.textContent = setupAvailable
    ? "Usa la clave ADMIN_SETUP_KEY definida al iniciar el servidor. Elige una contraseña de al menos 12 caracteres."
    : "El administrador debe configurar ADMIN_SETUP_KEY y ADMIN_SESSION_SECRET para habilitar la creación de la primera cuenta.";
}

function showLogin() {
  showOnly(loginView);
  loginForm.querySelector('input[name="username"]').focus();
}

function formatDate(value) {
  if (!value) {
    return "";
  }
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("es-CO", { year: "numeric", month: "short", day: "numeric" });
}

function makeEmptyMessage(text) {
  const message = document.createElement("p");
  message.className = "list-empty";
  message.textContent = text;
  return message;
}

function renderUsers(admins) {
  const list = document.querySelector("#users-list");
  list.replaceChildren();
  if (admins.length === 0) {
    list.append(makeEmptyMessage("Todavía no hay cuentas de administrador."));
    return;
  }

  admins.forEach((admin) => {
    const item = document.createElement("article");
    item.className = "managed-item";
    const copy = document.createElement("div");
    copy.className = "managed-item-copy";
    const username = document.createElement("strong");
    username.textContent = admin.username;
    const metadata = document.createElement("span");
    metadata.textContent = `Administrador · Creado ${formatDate(admin.createdAt.slice(0, 10))}`;
    copy.append(username, metadata);
    item.append(copy);
    list.append(item);
  });
}

function renderEvents(events) {
  const list = document.querySelector("#events-list");
  const count = document.querySelector("#event-count");
  const publishedCount = events.filter((event) => event.active).length;
  count.textContent = `${publishedCount} ${publishedCount === 1 ? "publicada" : "publicadas"}`;
  list.replaceChildren();
  if (events.length === 0) {
    list.append(makeEmptyMessage("Aún no hay promociones o novedades. Añade una publicación para que aparezca en la página de inicio."));
    return;
  }

  events.forEach((event) => {
    const item = document.createElement("article");
    item.className = "managed-item";
    const copy = document.createElement("div");
    copy.className = "managed-item-copy";
    const title = document.createElement("strong");
    title.textContent = event.title;
    const description = document.createElement("span");
    description.className = "managed-description";
    description.textContent = event.description;
    const metadata = document.createElement("div");
    metadata.className = "managed-item-meta";
    const kind = document.createElement("span");
    kind.className = "managed-tag";
    kind.textContent = event.kind === "promotion" ? "Promoción" : "Novedad";
    metadata.append(kind);
    if (event.date) {
      const date = document.createElement("span");
      date.className = "managed-tag";
      date.textContent = formatDate(event.date);
      metadata.append(date);
    }
    if (!event.active) {
      const draft = document.createElement("span");
      draft.className = "managed-tag is-draft";
      draft.textContent = "Oculta";
      metadata.append(draft);
    }
    copy.append(title, description, metadata);

    const deleteButton = document.createElement("button");
    deleteButton.className = "small-action";
    deleteButton.type = "button";
    deleteButton.textContent = "Eliminar";
    deleteButton.setAttribute("aria-label", `Eliminar ${event.title}`);
    deleteButton.addEventListener("click", async () => {
      if (!window.confirm(`¿Eliminar "${event.title}"?`)) {
        return;
      }
      deleteButton.disabled = true;
      try {
        await api(`/api/admin/events/${event.id}`, { method: "DELETE" });
        await refreshDashboard();
        showNotice("La publicación se eliminó.", false);
      } catch (error) {
        deleteButton.disabled = false;
        showNotice(error.message, true);
      }
    });

    item.append(copy, deleteButton);
    list.append(item);
  });
}

async function refreshDashboard() {
  const [session, users, events] = await Promise.all([
    api("/api/admin/session"),
    api("/api/admin/users"),
    api("/api/admin/events"),
  ]);
  document.querySelector("#session-user").textContent = `Conectado como ${session.user.username}`;
  renderUsers(users.admins);
  renderEvents(events.events);
}

setupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(setupForm);
  const submitButton = setupForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  showNotice("", false);
  try {
    await api("/api/admin/bootstrap", {
      method: "POST",
      body: {
        setupKey: formData.get("setupKey"),
        username: formData.get("username"),
        password: formData.get("password"),
      },
    });
    setupForm.reset();
    showOnly(dashboardView);
    await refreshDashboard();
    showNotice("Cuenta principal creada. Ya puedes administrar el sitio.", false);
  } catch (error) {
    showNotice(error.message, true);
  } finally {
    submitButton.disabled = false;
  }
});

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(loginForm);
  const submitButton = loginForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  showNotice("", false);
  try {
    await api("/api/admin/login", {
      method: "POST",
      body: {
        username: formData.get("username"),
        password: formData.get("password"),
      },
    });
    loginForm.reset();
    showOnly(dashboardView);
    await refreshDashboard();
    showNotice("Sesión iniciada.", false);
  } catch (error) {
    showNotice(error.message, true);
  } finally {
    submitButton.disabled = false;
  }
});

eventForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(eventForm);
  const submitButton = eventForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  showNotice("", false);
  try {
    await api("/api/admin/events", {
      method: "POST",
      body: {
        title: formData.get("title"),
        kind: formData.get("kind"),
        date: formData.get("date"),
        description: formData.get("description"),
        active: formData.get("active") === "on",
      },
    });
    eventForm.reset();
    eventForm.querySelector('input[name="active"]').checked = true;
    await refreshDashboard();
    showNotice("La publicación se guardó.", false);
  } catch (error) {
    showNotice(error.message, true);
  } finally {
    submitButton.disabled = false;
  }
});

userForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(userForm);
  const submitButton = userForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  showNotice("", false);
  try {
    await api("/api/admin/users", {
      method: "POST",
      body: {
        username: formData.get("username"),
        password: formData.get("password"),
      },
    });
    userForm.reset();
    await refreshDashboard();
    showNotice("La cuenta de administrador se creó.", false);
  } catch (error) {
    showNotice(error.message, true);
  } finally {
    submitButton.disabled = false;
  }
});

credentialsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(credentialsForm);
  const submitButton = credentialsForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  showNotice("", false);
  try {
    const result = await api("/api/admin/credentials", {
      method: "POST",
      body: {
        currentPassword: formData.get("currentPassword"),
        username: formData.get("username"),
        newPassword: formData.get("newPassword"),
      },
    });
    credentialsForm.reset();
    await refreshDashboard();
    showNotice(`Credenciales actualizadas para ${result.user.username}.`, false);
  } catch (error) {
    showNotice(error.message, true);
  } finally {
    submitButton.disabled = false;
  }
});

logoutButton.addEventListener("click", async () => {
  logoutButton.disabled = true;
  showNotice("", false);
  try {
    await api("/api/admin/logout", { method: "POST" });
    showLogin();
    showNotice("La sesión se cerró correctamente.", false);
  } catch (error) {
    showNotice(error.message, true);
  } finally {
    logoutButton.disabled = false;
  }
});

async function initializeAdmin() {
  try {
    const status = await api("/api/admin/bootstrap-status");
    if (status.needsBootstrap) {
      showSetup(status.setupAvailable);
      return;
    }
    try {
      await api("/api/admin/session");
      showOnly(dashboardView);
      await refreshDashboard();
    } catch (error) {
      if (error.status === 401) {
        showLogin();
        return;
      }
      throw error;
    }
  } catch (error) {
    showNotice(error.message, true);
  }
}

initializeAdmin();
