// Actions other agent sites may call through the bridge: read-only, so a partner
// (such as RailCo) can tell a traveller about rooms but never book or cancel here.
import { HotelData } from "../js/hotel-data.js";

class BridgeActions {
  static EVERY_SITE = ["*"];

  static registerActions(actions) {
    actions.register({
      name: "get_hotel_rooms",
      description: "Read Lumenlake Hotel's room types in Lakeside with prices per night, check-in and check-out times and the cancellation rule. Changes nothing. Booking is done on the hotel's own site.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: BridgeActions.readRooms,
    });
  }

  static readRooms() {
    return {
      ok: true,
      hotel: `${HotelData.NAME}, ${HotelData.TOWN} (fictional demo hotel)`,
      today: HotelData.today(),
      checkIn: HotelData.CHECK_IN,
      checkOut: HotelData.CHECK_OUT,
      rooms: HotelData.ROOMS.map((r) => ({ id: r.id, name: r.name, guests: r.guests, view: r.view, pricePerNight: HotelData.euros(r.priceCents) })),
      cancellationRule: HotelData.CANCELLATION_RULE,
      bookAt: new URL("../index.html", import.meta.url).href,
    };
  }
}

export const registerActions = BridgeActions.registerActions;
