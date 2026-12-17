// RailCo page: state, operations and rendering.
//
// The page's own buttons and the assistant's site actions call the SAME methods on
// App.page, so both follow one set of rules. Operations refuse bad input by returning
// {ok: false, reason, field} and change nothing; they throw only on real bugs.
//
// Bookings live in page memory only. Refreshing the page clears them. Nothing is paid
// and no real train is booked: RailCo is a made-up company.
import { RailCoData } from "./railco-data.js";
import { verifyLock, withinLock } from "../vendor/revoka-core.js";
import { wallet } from "./revoka-wallet.js";

export class RailCoPage {
  /**
   * site: this site's origin, which every Lock's "aud" must match.
   * lockWallet: where Locks and their public key come from (the demo wallet).
   */
  constructor({ site = "https://railco.example", lockWallet = wallet } = {}) {
    this.site = site;
    this.wallet = lockWallet;
    /** Lock ids already used for a booking: a Lock books once (no replay). */
    this.usedLocks = new Set();
    /** Bookings made in this tab. */
    this.bookings = [];
    /** The last search the page shows, or null. */
    this.lastSearch = null;
    /** The last booking made, shown in the "Your ticket" panel. */
    this.lastBooking = null;
  }

  /** Seats still free on a train on a date. */
  seatsLeft(trainId, date) {
    const train = RailCoData.findTrain(trainId);
    if (!train) {
      return 0;
    }
    let taken = 0;
    for (const b of this.bookings) {
      if (b.trainId === trainId && b.date === date && b.status === "booked") {
        taken += b.passengers;
      }
    }
    return Math.max(0, train.seats - taken);
  }

  /**
   * Read what the page shows, as plain JSON copies. Leaves out other people's bookings:
   * a visitor sees only the booking made in this tab.
   */
  getState() {
    return {
      ok: true,
      company: "RailCo (fictional demo company)",
      today: RailCoData.today(),
      stations: RailCoData.STATIONS.slice(),
      trains: RailCoData.TRAINS.map((t) => ({ ...t, price: RailCoData.euros(t.priceCents) })),
      maxPassengers: RailCoData.MAX_PASSENGERS,
      maxDaysAhead: RailCoData.MAX_DAYS_AHEAD,
      cancellationRule: RailCoData.CANCELLATION_RULE,
      payment: "No payment online in this demo. Nothing is charged.",
      lastSearch: this.lastSearch ? structuredClone(this.lastSearch) : null,
      lastBooking: this.lastBooking ? structuredClone(this.lastBooking) : null,
    };
  }

  /** Find trains between two stations on a date, with seats left and the fare. */
  searchTrains(from, to, date) {
    if (!RailCoData.STATIONS.includes(from)) {
      return { ok: false, field: "from", reason: `RailCo has no station called "${from}". Stations: ${RailCoData.STATIONS.join(", ")}.` };
    }
    if (!RailCoData.STATIONS.includes(to)) {
      return { ok: false, field: "to", reason: `RailCo has no station called "${to}". Stations: ${RailCoData.STATIONS.join(", ")}.` };
    }
    if (from === to) {
      return { ok: false, field: "to", reason: "The departure and arrival stations are the same." };
    }
    const dateProblem = RailCoData.dateProblem(date);
    if (dateProblem) {
      return { ok: false, field: "date", reason: dateProblem };
    }
    const trains = RailCoData.TRAINS
      .filter((t) => t.from === from && t.to === to)
      .map((t) => ({
        trainId: t.id,
        depart: t.depart,
        arrive: t.arrive,
        pricePerPassenger: RailCoData.euros(t.priceCents),
        priceCents: t.priceCents,
        seatsLeft: this.seatsLeft(t.id, date),
      }));
    this.lastSearch = { from, to, date, trains };
    this.render();
    return { ok: true, from, to, date, trains, note: trains.length ? undefined : "No direct RailCo train runs between these stations." };
  }

  /**
   * Check a booking without making it. The confirmation dialog and bookTicket both call
   * this, so the visitor always sees the real price before anything happens.
   */
  checkBooking(args) {
    const { trainId, date, passengers, name } = args || {};
    const train = RailCoData.findTrain(trainId);
    if (!train) {
      return { ok: false, field: "trainId", reason: `There is no RailCo train ${trainId}.` };
    }
    const dateProblem = RailCoData.dateProblem(date);
    if (dateProblem) {
      return { ok: false, field: "date", reason: dateProblem };
    }
    if (!Number.isInteger(passengers) || passengers < 1) {
      return { ok: false, field: "passengers", reason: "Give the number of passengers, 1 or more." };
    }
    if (passengers > RailCoData.MAX_PASSENGERS) {
      return { ok: false, field: "passengers", reason: `One booking can hold at most ${RailCoData.MAX_PASSENGERS} passengers.` };
    }
    if (typeof name !== "string" || name.trim().length < 2) {
      return { ok: false, field: "name", reason: "Give the lead passenger's full name." };
    }
    if (RailCoData.today() === date && train.depart <= RailCoData.timeNow()) {
      return { ok: false, field: "trainId", reason: `Train ${train.id} has already left today at ${train.depart}.` };
    }
    const left = this.seatsLeft(train.id, date);
    if (left < passengers) {
      return { ok: false, field: "passengers", reason: `Only ${left} seats are left on ${train.id} on ${date}.` };
    }
    const totalCents = train.priceCents * passengers;
    return {
      ok: true,
      train: { id: train.id, from: train.from, to: train.to, depart: train.depart, arrive: train.arrive },
      date,
      passengers,
      name: name.trim(),
      totalCents,
      total: RailCoData.euros(totalCents),
    };
  }

  /**
   * Book a ticket. Irreversible: the runtime asks the visitor to confirm before this runs.
   * TODO (Revoka): require a valid Revoka Lock here and return a signed Revoka Bond.
   */
  bookTicket(args) {
    const check = this.checkBooking(args);
    if (!check.ok) {
      return check;
    }
    const booking = {
      code: RailCoPage.newCode(),
      status: "booked",
      trainId: check.train.id,
      from: check.train.from,
      to: check.train.to,
      date: check.date,
      depart: check.train.depart,
      arrive: check.train.arrive,
      passengers: check.passengers,
      name: check.name,
      total: check.total,
      totalCents: check.totalCents,
      bookedAt: new Date().toISOString(),
    };
    this.bookings.push(booking);
    this.lastBooking = booking;
    if (this.lastSearch) {
      for (const t of this.lastSearch.trains) {
        t.seatsLeft = this.seatsLeft(t.trainId, this.lastSearch.date);
      }
    }
    this.render();
    return { ok: true, booking: structuredClone(booking) };
  }

  static newCode() {
    const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = new Uint8Array(4);
    crypto.getRandomValues(bytes);
    let code = "RC-";
    for (const b of bytes) {
      code += letters[b % letters.length];
    }
    return code;
  }

  // ---------------------------------------------------------------- Revoka Lock

  /**
   * Ask the wallet for a Lock. The runtime has ALREADY shown the visitor the limits and
   * they confirmed, because request_booking_lock is marked irreversible.
   */
  async requestBookingLock(args) {
    const { from, to, date, maxPassengers, maxPriceEuros } = args || {};
    const search = this.searchTrains(from, to, date);
    if (!search.ok) {
      return search;
    }
    if (!Number.isInteger(maxPassengers) || maxPassengers < 1 || maxPassengers > RailCoData.MAX_PASSENGERS) {
      return { ok: false, field: "maxPassengers", reason: `Passengers must be 1 to ${RailCoData.MAX_PASSENGERS}.` };
    }
    if (typeof maxPriceEuros !== "number" || maxPriceEuros <= 0) {
      return { ok: false, field: "maxPriceEuros", reason: "Give the most the visitor will pay in total, in euros." };
    }
    const lock = await this.wallet.issueLock({
      site: this.site,
      action: "book",
      item: { from, to, date },
      maxPrice: maxPriceEuros,
      currency: "EUR",
      maxQuantity: maxPassengers,
    });
    this.lastLock = lock;
    this.render();
    return lock;
  }

  /**
   * Read-only check of an agent booking against its Lock, without the signature (the
   * dialog needs an answer at once). agentBookTicket repeats every check with the
   * signature before it books.
   */
  checkLockFit(args) {
    const entry = this.wallet.getLock(args?.lockId);
    if (!entry) {
      return { ok: false, field: "lockId", reason: "No Revoka Lock with that id. Ask the visitor to confirm the booking limits first (website_request_booking_lock)." };
    }
    if (this.usedLocks.has(args.lockId)) {
      return { ok: false, field: "lockId", reason: "This Revoka Lock was already used for a booking. Ask the visitor to confirm new limits." };
    }
    const check = this.checkBooking(args);
    if (!check.ok) {
      return check;
    }
    return this.fitsLock(entry.payload, check);
  }

  /** Does a checked booking fit inside a Lock's item and limits? */
  fitsLock(payload, check) {
    if (payload.exp * 1000 <= Date.now()) {
      return { ok: false, field: "lockId", reason: "The Revoka Lock has expired. Ask the visitor to confirm the limits again." };
    }
    const item = payload.item || {};
    if (item.from !== check.train.from || item.to !== check.train.to || item.date !== check.date) {
      return { ok: false, field: "trainId", reason: `The Revoka Lock allows ${item.from} → ${item.to} on ${item.date} only.` };
    }
    const fit = withinLock(payload, { type: "book", price: check.totalCents / 100, currency: "EUR", quantity: check.passengers });
    if (!fit.ok) {
      return { ok: false, field: "lockId", reason: `Blocked by Revoka Lock: ${fit.reason}` };
    }
    return { ...check, lock: { id: payload.jti, limits: payload.limits, expires: new Date(payload.exp * 1000).toISOString() } };
  }

  /**
   * Book for the AGENT. Needs a valid Revoka Lock: signature, this site, not expired,
   * confirmed by the user, not used before, and the booking inside its limits.
   */
  async agentBookTicket(args) {
    const entry = this.wallet.getLock(args?.lockId);
    if (!entry) {
      return { ok: false, field: "lockId", reason: "No Revoka Lock with that id. Nothing was booked." };
    }
    let payload;
    try {
      // A copy of the used set: the Lock counts as used only once the booking succeeds.
      payload = await verifyLock(entry.token, (kid) => this.wallet.publicKeyFor(kid), {
        expectedSite: this.site,
        seenJti: new Set(this.usedLocks),
      });
    } catch (error) {
      return { ok: false, field: "lockId", reason: `Revoka Lock refused: ${error.message} Nothing was booked.` };
    }
    const check = this.checkBooking(args);
    if (!check.ok) {
      return check;
    }
    const fit = this.fitsLock(payload, check);
    if (!fit.ok) {
      return { ...fit, reason: `${fit.reason} Nothing was booked.` };
    }
    const result = this.bookTicket(args);
    if (result.ok) {
      this.usedLocks.add(payload.jti);
      result.booking.lockId = payload.jti;
      this.lastBooking.lockId = payload.jti;
      this.render();
    }
    return result;
  }

  // ---------------------------------------------------------------- rendering

  /** Draw the results and ticket panels. Does nothing outside a browser (Node tests). */
  render() {
    if (typeof document === "undefined") {
      return;
    }
    PageView.renderResults(this.lastSearch);
    PageView.renderTicket(this.lastBooking);
    PageView.renderLock(this.lastLock);
  }
}

RailCoData.timeNow = function timeNow(now = new Date()) {
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
};

/** The page's own form handlers and drawing. Kept apart from the operations above. */
class PageView {
  /** Route cards: made-up journeys, each opens a search. */
  static ROUTES = [
    { from: "Northport", to: "Lakeside", img: "img/route-lake.svg" },
    { from: "Northport", to: "Kestrel Bay", img: "img/route-bay.svg" },
    { from: "Lakeside", to: "Ashford Vale", img: "img/route-vale.svg" },
  ];

  static start() {
    const form = document.querySelector("#search-form");
    const { from, to, date, passengers } = form.elements;
    for (const station of RailCoData.STATIONS) {
      from.append(new Option(station, station));
      to.append(new Option(station, station));
    }
    for (let n = 1; n <= RailCoData.MAX_PASSENGERS; n++) {
      passengers.append(new Option(`${n} adult${n > 1 ? "s" : ""}`, String(n)));
    }
    to.value = "Lakeside";
    date.value = RailCoData.today();
    date.min = RailCoData.today();
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      PageView.search();
    });
    document.querySelector("#swap").addEventListener("click", () => {
      [from.value, to.value] = [to.value, from.value];
    });
    document.querySelector("#results").addEventListener("submit", PageView.onBook);
    document.querySelector("#cancellation-rule").textContent = RailCoData.CANCELLATION_RULE;
    document.querySelector("#station-list").textContent = RailCoData.STATIONS.join(", ");
    PageView.renderRoutes();
  }

  static search() {
    const form = document.querySelector("#search-form");
    const result = App.page.searchTrains(form.elements.from.value, form.elements.to.value, form.elements.date.value);
    PageView.showError("#search-error", result);
    if (result.ok) {
      document.querySelector("#results-panel").scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  static passengers() {
    return Number(document.querySelector("#search-form").elements.passengers.value) || 1;
  }

  static onBook(event) {
    event.preventDefault();
    const form = event.target;
    const search = App.page.lastSearch;
    const args = {
      trainId: form.dataset.train,
      date: search.date,
      passengers: Number(form.elements.passengers.value),
      name: form.elements.name.value,
    };
    const check = App.page.checkBooking(args);
    if (!check.ok) {
      PageView.showError(`#err-${args.trainId}`, check);
      return;
    }
    // The page's own button asks too: every booking needs the visitor's confirmation.
    const sure = window.confirm(`Book ${check.train.id} ${check.train.from} → ${check.train.to} on ${check.date} at ${check.train.depart} for ${check.passengers} passenger(s), ${check.total}?`);
    if (sure) {
      const result = App.page.bookTicket(args);
      PageView.showError(`#err-${args.trainId}`, result);
      if (result.ok) {
        document.querySelector("#ticket-heading").scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }
  }

  static showError(selector, result) {
    const box = document.querySelector(selector);
    if (box) {
      box.textContent = result && result.ok === false ? result.reason : "";
    }
  }

  static el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text !== undefined) {
      node.textContent = text;
    }
    return node;
  }

  static renderRoutes() {
    const grid = document.querySelector("#route-grid");
    grid.replaceChildren();
    for (const route of PageView.ROUTES) {
      const trains = RailCoData.TRAINS.filter((t) => t.from === route.from && t.to === route.to);
      const cheapest = Math.min(...trains.map((t) => t.priceCents));
      const first = trains[0];
      const card = PageView.el("button", "route-card");
      card.type = "button";
      card.setAttribute("aria-label", `Search ${route.from} to ${route.to}`);
      const photo = PageView.el("div", "route-photo");
      const img = PageView.el("img");
      img.src = route.img;
      img.alt = "";
      const badge = PageView.el("span", "route-badge");
      const mark = PageView.el("img");
      mark.src = "img/railco-mark.svg";
      mark.alt = "";
      badge.append(mark);
      photo.append(img, badge);
      const body = PageView.el("div", "route-body");
      const text = PageView.el("div");
      text.append(
        PageView.el("p", "route-name", `${route.from} to ${route.to}`),
        PageView.el("p", "route-from", `from ${RailCoData.euros(cheapest)}`),
      );
      body.append(text, PageView.el("span", "route-time", PageView.duration(first)));
      card.append(photo, body);
      card.addEventListener("click", () => {
        const form = document.querySelector("#search-form");
        form.elements.from.value = route.from;
        form.elements.to.value = route.to;
        PageView.search();
      });
      grid.append(card);
    }
  }

  static duration(train) {
    const [dh, dm] = train.depart.split(":").map(Number);
    const [ah, am] = train.arrive.split(":").map(Number);
    const mins = ah * 60 + am - (dh * 60 + dm);
    return mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`;
  }

  static renderResults(search) {
    const panel = document.querySelector("#results-panel");
    const box = document.querySelector("#results");
    box.replaceChildren();
    panel.hidden = !search;
    if (!search) {
      return;
    }
    box.append(PageView.el("p", "results-head", `${search.from} → ${search.to} · ${search.date}`));
    if (!search.trains.length) {
      box.append(PageView.el("p", "", "No direct RailCo train runs between these stations."));
      return;
    }
    for (const t of search.trains) {
      const card = PageView.el("form", "train");
      card.dataset.train = t.trainId;
      const info = PageView.el("div");
      info.append(
        PageView.el("div", "train-time", `${t.depart} → ${t.arrive}`),
        PageView.el("div", "train-meta", `${t.trainId} · ${t.seatsLeft} seats left`),
        PageView.el("div", "train-price", `${t.pricePerPassenger} per passenger`),
      );
      const inputs = PageView.el("div", "row2");
      const pax = PageView.field("Passengers", "number", "passengers");
      const paxInput = pax.querySelector("input");
      paxInput.min = 1;
      paxInput.max = RailCoData.MAX_PASSENGERS;
      paxInput.value = PageView.passengers();
      inputs.append(pax, PageView.field("Lead passenger", "text", "name"));
      const button = PageView.el("button", "", `Book ${t.trainId}`);
      const err = PageView.el("p", "error");
      err.id = `err-${t.trainId}`;
      err.setAttribute("role", "alert");
      card.append(info, inputs, button, err);
      box.append(card);
    }
  }

  static field(label, type, name) {
    const wrap = PageView.el("label", "field", label);
    const input = document.createElement("input");
    input.type = type;
    input.name = name;
    input.required = true;
    wrap.append(input);
    return wrap;
  }

  static renderLock(lock) {
    const box = document.querySelector("#lock");
    if (!box) {
      return;
    }
    box.replaceChildren();
    if (!lock) {
      box.textContent = "No Revoka Lock yet. When you ask the assistant to book, it first asks you to confirm your limits.";
      return;
    }
    const list = document.createElement("dl");
    const used = App.page.usedLocks.has(lock.lockId);
    const rows = {
      "Allows": `book ${lock.item.from} → ${lock.item.to} on ${lock.item.date}`,
      "Up to": `${lock.limits.maxQuantity} passenger(s), €${lock.limits.maxPrice.toFixed(2)} in total`,
      "Valid until": new Date(lock.expiresAt).toLocaleTimeString(),
      "Status": used ? "Used for a booking" : "Ready, signed by you",
      "Lock id": lock.lockId,
    };
    for (const [k, v] of Object.entries(rows)) {
      list.append(PageView.el("dt", "", k), PageView.el("dd", "", v));
    }
    box.append(list);
  }

  static renderTicket(booking) {
    const box = document.querySelector("#ticket");
    box.replaceChildren();
    if (!booking) {
      box.textContent = "No ticket yet.";
      return;
    }
    const list = document.createElement("dl");
    const rows = {
      "Booking code": booking.code,
      "Train": `${booking.trainId} ${booking.from} → ${booking.to}`,
      "Date and time": `${booking.date}, ${booking.depart} → ${booking.arrive}`,
      "Passengers": `${booking.passengers} (lead: ${booking.name})`,
      "Total": booking.total,
      "Protected by": booking.lockId ? `Revoka Lock ${booking.lockId.slice(0, 8)}…` : "Booked by you on this page",
    };
    for (const [k, v] of Object.entries(rows)) {
      list.append(PageView.el("dt", "", k), PageView.el("dd", "", v));
    }
    box.append(list);
  }
}

/** The one page object. site-actions.js and site.js import it from this same URL. */
export class App {
  static page = new RailCoPage({
    site: typeof location !== "undefined" ? location.origin : "https://railco.example",
  });
}

if (typeof document !== "undefined") {
  PageView.start();
  App.page.render();
}
