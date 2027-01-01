// RailCo's timetable and fare rules. RailCo is a made-up train company for the Revoka demo.
//
// This module holds data and pure functions only: it never reads or changes the page.
// The page (app.js), the agent's site actions and the bridge for other sites all use it,
// so every path follows the same rules.

export class RailCoData {
  /** Most passengers on one booking. */
  static MAX_PASSENGERS = 4;

  /** How far ahead a ticket can be booked, in days. */
  static MAX_DAYS_AHEAD = 60;

  /** Stations served. */
  static STATIONS = ["Northport", "Lakeside", "Ashford Vale", "Kestrel Bay"];

  /** Daily trains. Every train runs every day. Prices are per passenger, in euro cents. */
  static TRAINS = [
    { id: "RC101", from: "Northport", to: "Lakeside", depart: "07:10", arrive: "08:25", priceCents: 3200, seats: 40 },
    { id: "RC103", from: "Northport", to: "Lakeside", depart: "12:40", arrive: "13:55", priceCents: 2800, seats: 40 },
    { id: "RC105", from: "Northport", to: "Lakeside", depart: "18:15", arrive: "19:30", priceCents: 3600, seats: 40 },
    { id: "RC102", from: "Lakeside", to: "Northport", depart: "09:05", arrive: "10:20", priceCents: 3200, seats: 40 },
    { id: "RC104", from: "Lakeside", to: "Northport", depart: "17:30", arrive: "18:45", priceCents: 3600, seats: 40 },
    { id: "RC201", from: "Northport", to: "Kestrel Bay", depart: "08:00", arrive: "10:10", priceCents: 4500, seats: 30 },
    { id: "RC202", from: "Kestrel Bay", to: "Northport", depart: "16:20", arrive: "18:30", priceCents: 4500, seats: 30 },
    { id: "RC301", from: "Lakeside", to: "Ashford Vale", depart: "10:30", arrive: "11:05", priceCents: 1200, seats: 20 },
    { id: "RC302", from: "Ashford Vale", to: "Lakeside", depart: "15:45", arrive: "16:20", priceCents: 1200, seats: 20 },
  ];

  /** Cancellation rule shown to visitors and used by the undo flow later. */
  static CANCELLATION_RULE = "Free cancellation until 24 hours before departure. After that, 50% of the fare is kept.";

  static trainIds() {
    return RailCoData.TRAINS.map((t) => t.id);
  }

  static findTrain(id) {
    return RailCoData.TRAINS.find((t) => t.id === id) || null;
  }

  /** Today's date as YYYY-MM-DD in the visitor's time zone. */
  static today(now = new Date()) {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  /**
   * Check a travel date. Returns null when it is fine, else the reason.
   */
  static dateProblem(date, now = new Date()) {
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return "Give the travel date as YYYY-MM-DD.";
    }
    const parsed = new Date(`${date}T00:00:00`);
    if (Number.isNaN(parsed.getTime()) || RailCoData.today(parsed) !== date) {
      return `${date} is not a real date.`;
    }
    const today = RailCoData.today(now);
    if (date < today) {
      return `${date} is in the past. Today is ${today}.`;
    }
    const last = new Date(now);
    last.setDate(last.getDate() + RailCoData.MAX_DAYS_AHEAD);
    if (date > RailCoData.today(last)) {
      return `Tickets can be booked at most ${RailCoData.MAX_DAYS_AHEAD} days ahead, so until ${RailCoData.today(last)}.`;
    }
    return null;
  }

  /**
   * Trains between two stations on one date. seatsLeft(trainId) gives the free seats: the
   * page subtracts this tab's bookings, and other sites get a fresh timetable.
   */
  static searchTrains(from, to, date, seatsLeft = (id) => RailCoData.findTrain(id).seats) {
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
        seatsLeft: seatsLeft(t.id),
      }));
    return { ok: true, from, to, date, trains, note: trains.length ? undefined : "No direct RailCo train runs between these stations." };
  }

  /** Format euro cents for people, such as "€32.00". */
  static euros(cents) {
    return `€${(cents / 100).toFixed(2)}`;
  }
}
