// Lumenlake Hotel's rooms, prices and rules. Lumenlake is a made-up hotel in Lakeside
// (a RailCo station) for the Revoka demo.
//
// Data and pure functions only: the page (app.js), the agent's site actions and the
// bridge for other sites all use it, so every path follows the same rules.

export class HotelData {
  static NAME = "Lumenlake Hotel";
  static TOWN = "Lakeside";

  /** Check-in and check-out times, local time. */
  static CHECK_IN = "15:00";
  static CHECK_OUT = "11:00";

  /** Most nights in one booking, and how far ahead a stay can start. */
  static MAX_NIGHTS = 14;
  static MAX_DAYS_AHEAD = 60;

  /** Room types. Prices are per room per night, in euro cents. */
  static ROOMS = [
    { id: "STD", name: "Standard double", guests: 2, priceCents: 8900, count: 6, view: "Garden view, queen bed" },
    { id: "LAKE", name: "Lake view double", guests: 2, priceCents: 11900, count: 4, view: "Balcony over the lake" },
    { id: "FAM", name: "Family room", guests: 4, priceCents: 14900, count: 3, view: "Two rooms, sleeps four" },
  ];

  static CANCELLATION_RULE = "Free cancellation until 48 hours before check-in (15:00). After that, the first night is kept.";

  static roomIds() {
    return HotelData.ROOMS.map((r) => r.id);
  }

  static findRoom(id) {
    return HotelData.ROOMS.find((r) => r.id === id) || null;
  }

  /** Today's date as YYYY-MM-DD in the visitor's time zone. */
  static today(now = new Date()) {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  /** The date n days after a YYYY-MM-DD date. */
  static addDays(date, n) {
    const d = new Date(`${date}T12:00:00`);
    d.setDate(d.getDate() + n);
    return HotelData.today(d);
  }

  /** Every night of a stay, as the dates of each night. */
  static nightsOf(checkIn, nights) {
    return Array.from({ length: nights }, (_, i) => HotelData.addDays(checkIn, i));
  }

  /** Check a check-in date. Returns null when it is fine, else the reason. */
  static dateProblem(date, now = new Date()) {
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return "Give the check-in date as YYYY-MM-DD.";
    }
    const parsed = new Date(`${date}T00:00:00`);
    if (Number.isNaN(parsed.getTime()) || HotelData.today(parsed) !== date) {
      return `${date} is not a real date.`;
    }
    const today = HotelData.today(now);
    if (date < today) {
      return `${date} is in the past. Today is ${today}.`;
    }
    const last = new Date(now);
    last.setDate(last.getDate() + HotelData.MAX_DAYS_AHEAD);
    if (date > HotelData.today(last)) {
      return `Stays can start at most ${HotelData.MAX_DAYS_AHEAD} days ahead, so until ${HotelData.today(last)}.`;
    }
    return null;
  }

  /** Check a check-in date and a number of nights. Returns null when fine, else the refusal. */
  static stayProblem(checkIn, nights) {
    const dateProblem = HotelData.dateProblem(checkIn);
    if (dateProblem) {
      return { ok: false, field: "checkIn", reason: dateProblem };
    }
    if (!Number.isInteger(nights) || nights < 1 || nights > HotelData.MAX_NIGHTS) {
      return { ok: false, field: "nights", reason: `Give the number of nights, 1 to ${HotelData.MAX_NIGHTS}.` };
    }
    return null;
  }

  /**
   * Free rooms for a stay, with the total for the whole stay. roomsLeft(roomId) gives the
   * free rooms: the page subtracts this tab's bookings, and other sites get a fresh hotel.
   */
  static searchRooms(checkIn, nights, guests = 1, roomsLeft = (id) => HotelData.findRoom(id).count) {
    const problem = HotelData.stayProblem(checkIn, nights);
    if (problem) {
      return problem;
    }
    if (!Number.isInteger(guests) || guests < 1 || guests > 4) {
      return { ok: false, field: "guests", reason: "Give the number of guests, 1 to 4." };
    }
    const rooms = HotelData.ROOMS
      .filter((r) => r.guests >= guests)
      .map((r) => ({
        roomId: r.id,
        name: r.name,
        view: r.view,
        guests: r.guests,
        pricePerNight: HotelData.euros(r.priceCents),
        total: HotelData.euros(r.priceCents * nights),
        totalCents: r.priceCents * nights,
        roomsLeft: roomsLeft(r.id),
      }));
    return { ok: true, checkIn, nights, checkOut: HotelData.addDays(checkIn, nights), guests, rooms };
  }

  /** Format euro cents for people, such as "€89.00". */
  static euros(cents) {
    return `€${(cents / 100).toFixed(2)}`;
  }
}
