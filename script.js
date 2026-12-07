const menuToggle = document.querySelector(".menu-toggle");
const navigation = document.querySelector("#primary-navigation");
const currentYear = document.querySelector("#current-year");

if (currentYear) {
  currentYear.textContent = String(new Date().getFullYear());
}

if (menuToggle && navigation) {
  menuToggle.addEventListener("click", () => {
    const isOpen = menuToggle.getAttribute("aria-expanded") === "true";
    menuToggle.setAttribute("aria-expanded", String(!isOpen));
    menuToggle.setAttribute("aria-label", isOpen ? "Abrir menú" : "Cerrar menú");
    navigation.classList.toggle("is-open", !isOpen);
  });

  navigation.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => {
      menuToggle.setAttribute("aria-expanded", "false");
      menuToggle.setAttribute("aria-label", "Abrir menú");
      navigation.classList.remove("is-open");
    });
  });
}

const eventsGrid = document.querySelector("#events-grid");

function showEventsMessage(message) {
  const status = document.createElement("p");
  status.className = "event-state";
  status.textContent = message;
  eventsGrid.replaceChildren(status);
}

function createEventCard(event, index) {
  const card = document.createElement("article");
  card.className = "journal-card";

  const art = document.createElement("div");
  art.className = `journal-art ${event.kind === "promotion" ? "journal-art-promotion" : "journal-art-news"}`;
  art.setAttribute("aria-hidden", "true");

  const number = document.createElement("span");
  number.textContent = String(index + 1).padStart(2, "0");
  const ornament = document.createElement("i");
  ornament.textContent = event.kind === "promotion" ? "✦" : "✧";
  art.append(number, ornament);

  const category = document.createElement("p");
  category.className = "journal-category";
  category.textContent = event.kind === "promotion" ? "Promoción" : "Novedad";

  const title = document.createElement("h3");
  title.textContent = event.title;

  const description = document.createElement("p");
  description.className = "journal-description";
  description.textContent = event.description;

  card.append(art, category, title, description);
  if (event.date) {
    const date = document.createElement("p");
    date.className = "journal-date";
    const parsedDate = new Date(`${event.date}T00:00:00`);
    date.textContent = Number.isNaN(parsedDate.getTime())
      ? event.date
      : parsedDate.toLocaleDateString("es-CO", { year: "numeric", month: "long", day: "numeric" });
    card.append(date);
  }
  return card;
}

async function loadHomepageEvents() {
  if (!eventsGrid) {
    return;
  }

  if (location.protocol === "file:") {
    showEventsMessage("Inicia el servidor con node server.js para cargar las promociones y novedades.");
    return;
  }

  try {
    const response = await fetch("/api/events");
    if (!response.ok) {
      throw new Error("No se pudieron cargar las publicaciones.");
    }
    const data = await response.json();
    if (!data || !Array.isArray(data.events)) {
      throw new Error("La respuesta de publicaciones no es válida.");
    }
    if (data.events.length === 0) {
      showEventsMessage("Pronto compartiremos aquí nuevas promociones y novedades.");
      return;
    }
    eventsGrid.replaceChildren(...data.events.map(createEventCard));
  } catch (error) {
    console.error("No se pudieron cargar las publicaciones:", error);
    showEventsMessage("No se pudieron cargar las promociones y novedades. Inténtalo más tarde.");
  }
}

loadHomepageEvents();
