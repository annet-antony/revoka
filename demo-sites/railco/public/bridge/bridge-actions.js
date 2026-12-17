// Reads RailCo shares with other agent sites (for example Demo Hotel's assistant).
// They run in a hidden frame on this site, so they use RailCo's data module only and
// never the page. Booking is NOT shared: it stays on RailCo's own page, where the
// visitor confirms it.
import { RailCoData } from "../js/railco-data.js";

class BridgeActions {
  /** The timetable and fares are public, so any agent site may read them. */
  static EVERY_SITE = ["*"];

  static registerActions(actions) {
    actions.register(BridgeActions.readTimetableAction());
  }

  static readTimetableAction() {
    return {
      name: "get_railco_timetable",
      description: "Read RailCo's stations, daily timetable with fares per passenger, booking limits and cancellation rule. Changes nothing. Booking is done on RailCo's own site.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: BridgeActions.readTimetable,
    };
  }

  static readTimetable() {
    return {
      ok: true,
      company: "RailCo (fictional demo company)",
      today: RailCoData.today(),
      stations: RailCoData.STATIONS.slice(),
      trains: RailCoData.TRAINS.map((t) => ({ ...t, price: RailCoData.euros(t.priceCents) })),
      maxPassengers: RailCoData.MAX_PASSENGERS,
      cancellationRule: RailCoData.CANCELLATION_RULE,
      bookAt: new URL("../index.html", import.meta.url).href,
    };
  }
}

export const registerActions = BridgeActions.registerActions;
