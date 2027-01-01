// The reads Lumenlake Hotel shares with other agent sites, through its action bridge.
//
// They run in a hidden frame on this site, so they use the hotel's data module only and
// never the page. Each has the SAME NAME as the page's own action: a caller's runtime gives
// the hotel's agents only the shared actions that are in agent-manifest.json's agentTools
// and in the agent's own tools. Booking is not shared: it stays on the hotel's own page.
import { HotelData } from "../js/hotel-data.js";

class BridgeActions {
  /** Rooms and prices are public, so any agent site may read them. */
  static EVERY_SITE = ["*"];

  static registerActions(actions) {
    actions.register({
      name: "get_hotel_state",
      description: "Read today's date, Lumenlake Hotel's room types in Lakeside with prices per night, check-in and check-out times and the cancellation rule. Changes nothing. Booking is done on the hotel's own site, at bookAt.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: BridgeActions.readState,
    });
    actions.register({
      name: "search_rooms",
      description: "Find free rooms at Lumenlake Hotel for a check-in date, a number of nights and guests, with the price per night and the total. Books nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["checkIn", "nights", "guests"],
        properties: {
          checkIn: { type: "string", format: "date", description: "Check-in date as YYYY-MM-DD." },
          nights: { type: "integer", minimum: 1, maximum: HotelData.MAX_NIGHTS, description: "Number of nights." },
          guests: { type: "integer", minimum: 1, maximum: 4, description: "Number of guests." },
        },
      },
      execute: (args) => ({ ...HotelData.searchRooms(args.checkIn, args.nights, args.guests), bookAt: BridgeActions.bookAt() }),
    });
  }

  static bookAt() {
    return new URL("../index.html", import.meta.url).href;
  }

  static readState() {
    return {
      ok: true,
      hotel: `${HotelData.NAME}, ${HotelData.TOWN} (fictional demo hotel)`,
      today: HotelData.today(),
      checkIn: HotelData.CHECK_IN,
      checkOut: HotelData.CHECK_OUT,
      rooms: HotelData.ROOMS.map((r) => ({ id: r.id, name: r.name, guests: r.guests, view: r.view, pricePerNight: HotelData.euros(r.priceCents) })),
      maxNights: HotelData.MAX_NIGHTS,
      maxDaysAhead: HotelData.MAX_DAYS_AHEAD,
      cancellationRule: HotelData.CANCELLATION_RULE,
      bookAt: BridgeActions.bookAt(),
    };
  }
}

export const registerActions = BridgeActions.registerActions;
