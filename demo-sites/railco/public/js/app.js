// RailCo page: state, operations and rendering.
//
// The page's own buttons and the assistant's site actions call the SAME methods on
// App.page, so both follow one set of rules. Operations refuse bad input by returning
// {ok: false, reason, field} and change nothing; they throw only on real bugs.
//
// Bookings live in page memory only. Refreshing the page clears them. Nothing is paid
// and no real train is booked: RailCo is a made-up company.
import { RailCoData } from "./railco-data.js";

export class RailCoPage {
  constructor() {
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

  // ---------------------------------------------------------------- rendering

  /** Draw the results and ticket panels. Does nothing outside a browser (Node tests). */
  render() {
    if (typeof document === "undefined") {
      return;
    }
    PageView.renderResults(this.lastSearch);
    PageView.renderTicket(this.lastBooking);
  }
}

RailCoData.timeNow = function timeNow(now = new Date()) {
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
};

/** The page's own form handlers. Kept apart from the operations above. */
class PageView {
  static start() {
    const form = document.querySelector("#search-form");
    const from = form.elements.from;
    const to = form.elements.to;
    for (const station of RailCoData.STATIONS) {
      from.append(new Option(station, station));
      to.append(new Option(station, station));
    }
    to.value = "Lakeside";
    form.elements.date.value = RailCoData.today();
    form.elements.date.min = RailCoData.today();
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const result = App.page.searchTrains(from.value, to.value, form.elements.date.value);
      PageView.showError("#search-error", result);
    });
    document.querySelector("#results").addEventListener("submit", PageView.onBook);
    document.querySelector("#cancellation-rule").textContent = RailCoData.CANCELLATION_RULE;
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
      PageView.showError(`#err-${args.trainId}`, App.page.bookTicket(args));
    }
  }

  static showError(selector, result) {
    const box = document.querySelector(selector);
    if (box) {
      box.textContent = result && result.ok === false ? result.reason : "";
    }
  }

  static renderResults(search) {
    const box = document.querySelector("#results");
    box.replaceChildren();
    if (!search) {
      return;
    }
    const heading = document.createElement("h3");
    heading.textContent = `${search.from} → ${search.to}, ${search.date}`;
    box.append(heading);
    if (!search.trains.length) {
      const p = document.createElement("p");
      p.textContent = "No direct RailCo train runs between these stations.";
      box.append(p);
      return;
    }
    for (const t of search.trains) {
      const card = document.createElement("form");
      card.className = "train";
      card.dataset.train = t.trainId;
      const info = document.createElement("p");
      const strong = document.createElement("strong");
      strong.textContent = `${t.depart} → ${t.arrive}`;
      info.append(strong, ` · ${t.trainId} · ${t.pricePerPassenger} per passenger · ${t.seatsLeft} seats left`);
      const pax = PageView.field("Passengers", "number", "passengers");
      pax.querySelector("input").min = 1;
      pax.querySelector("input").max = RailCoData.MAX_PASSENGERS;
      pax.querySelector("input").value = 1;
      const name = PageView.field("Lead passenger", "text", "name");
      const button = document.createElement("button");
      button.textContent = `Book ${t.trainId}`;
      const err = document.createElement("p");
      err.className = "error";
      err.id = `err-${t.trainId}`;
      err.setAttribute("role", "alert");
      card.append(info, pax, name, button, err);
      box.append(card);
    }
  }

  static field(label, type, name) {
    const wrap = document.createElement("label");
    wrap.textContent = `${label} `;
    const input = document.createElement("input");
    input.type = type;
    input.name = name;
    input.required = true;
    wrap.append(input);
    return wrap;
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
    };
    for (const [k, v] of Object.entries(rows)) {
      const dt = document.createElement("dt");
      dt.textContent = k;
      const dd = document.createElement("dd");
      dd.textContent = v;
      list.append(dt, dd);
    }
    box.append(list);
  }
}

/** The one page object. site-actions.js and site.js import it from this same URL. */
export class App {
  static page = new RailCoPage();
}

if (typeof document !== "undefined") {
  PageView.start();
  App.page.render();
}
